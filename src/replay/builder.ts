import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import type { EngineSpottedTransition, MatchData, PlayerRef, PlayerState, RoundData, RoundEvent } from "../domain/model.ts";
import { validateMapMetadata, worldToRadar } from "./map.ts";
import type { MapMetadata, ReplayEvent, ReplayFrame, ReplayPlayer, ReplayPlayerState, ReplayRound } from "./model.ts";
import type { RawEngineSpottedTransition, RawPerceptionRound } from "../../packages/replay-types/src/index.ts";
import { buildAuditoryInformationEvidence, buildSoundEmissionFacts, publicAuditoryEvidence } from "../sound/index.ts";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
export const CANONICAL_SCHEMA = "tactical-fps-canonical/1.0";

export interface BuildOptions { input: string; output: string; mapData: string; radarImage?: string; pretty?: boolean }
interface WrittenFile { path: string; jsonBytes: number; gzipBytes: number }

function serialize(value: unknown, pretty = false): string {
  return pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
}

function collectPlayers(match: MatchData): ReplayPlayer[] {
  const refs = new Map<string, PlayerRef>();
  for (const round of match.rounds) for (const player of round.players) {
    if (!player.id) continue;
    const existing = refs.get(player.id);
    if (!existing || `${player.name}\0${player.teamId}` < `${existing.name}\0${existing.teamId}`) refs.set(player.id, player);
  }
  return [...refs.values()].sort((a, b) => a.id.localeCompare(b.id)).map((player, slot) => ({ slot, ...player }));
}

function replayState(state: PlayerState, slot: number, metadata: MapMetadata): ReplayPlayerState {
  const world = { ...state.position };
  const { playerId: _playerId, position: _position, tick: _tick, demoFrame: _frame, demoTimeMs: _time, ...facts } = state;
  return { slot, world, radar: worldToRadar(world, metadata), ...facts };
}

function groupFrames(round: RoundData, slots: Map<string, number>, metadata: MapMetadata): ReplayFrame[] {
  const frames = new Map<string, ReplayFrame>();
  for (const state of round.states) {
    const slot = slots.get(state.playerId);
    if (slot === undefined) throw new Error(`round ${round.number}: state playerId ${JSON.stringify(state.playerId)} has no player slot`);
    const key = `${state.tick}:${state.demoFrame}:${state.demoTimeMs}`;
    let frame = frames.get(key);
    if (!frame) {
      frame = { tick: state.tick, demoFrame: state.demoFrame, timeMs: state.demoTimeMs, players: [] };
      frames.set(key, frame);
    }
    frame.players.push(replayState(state, slot, metadata));
  }
  return [...frames.values()].map(frame => ({ ...frame, players: frame.players.sort((a, b) => a.slot - b.slot) }))
    .sort((a, b) => a.tick - b.tick || a.demoFrame - b.demoFrame || (a.timeMs ?? 0) - (b.timeMs ?? 0));
}

const identityFields = [["playerId", "playerSlot"], ["attackerId", "attackerSlot"], ["victimId", "victimSlot"], ["assisterId", "assisterSlot"], ["throwerId", "throwerSlot"]] as const;

function replayEvent(event: RoundEvent, slots: Map<string, number>, metadata: MapMetadata): ReplayEvent {
  const output = { ...event } as Record<string, unknown>;
  const position = output.position;
  if (position && typeof position === "object" && typeof (position as { x?: unknown }).x === "number" && typeof (position as { y?: unknown }).y === "number") {
    output.world = { ...(position as { x: number; y: number; z?: number }) };
    output.radar = worldToRadar(output.world as { x: number; y: number }, metadata);
    delete output.position;
  }
  for (const [idField, slotField] of identityFields) {
    const id = output[idField];
    if (typeof id !== "string" || id === "") continue;
    const slot = slots.get(id);
    if (slot !== undefined) { output[slotField] = slot; delete output[idField]; }
  }
  return output as ReplayEvent;
}

function replaySpottedTransitions(transition: EngineSpottedTransition, slots: Map<string, number>): RawEngineSpottedTransition[] {
  const legacy = transition as unknown as { observerId?: string; targetId?: string; targetPosition?: { x:number;y:number;z:number }; spotted?: boolean; source?: string; synthetic?: boolean; reason?: string };
  if (!Array.isArray(transition.addedSpotterIds) && legacy.observerId && legacy.targetId && typeof legacy.spotted === "boolean") {
    const output:RawEngineSpottedTransition={tick:transition.tick,demoFrame:transition.demoFrame,demoTimeMs:transition.demoTimeMs,spotted:legacy.spotted,source:"engineSpotted",synthetic:legacy.synthetic,reason:legacy.reason};
    if(legacy.targetPosition)output.targetWorld={...legacy.targetPosition};const observerSlot=slots.get(legacy.observerId),targetSlot=slots.get(legacy.targetId);if(observerSlot===undefined)output.observerId=legacy.observerId;else output.observerSlot=observerSlot;if(targetSlot===undefined)output.targetId=legacy.targetId;else output.targetSlot=targetSlot;return [output];
  }
  const edge = (observerId: string, spotted: boolean): RawEngineSpottedTransition => {
  const output: RawEngineSpottedTransition = { tick: transition.tick, demoFrame: transition.demoFrame, demoTimeMs: transition.demoTimeMs, spotted, source: "player_spotters_changed", sourceEventId: transition.eventId };
  const targetId = transition.spottedPlayerId;
  const observerSnapshot=transition.playerSnapshots?.find(snapshot=>snapshot.playerId===observerId),targetSnapshot=transition.playerSnapshots?.find(snapshot=>snapshot.playerId===targetId);
  if(observerSnapshot){output.observerWorld={...observerSnapshot.position};if(observerSnapshot.eyePosition)output.observerEyePosition={...observerSnapshot.eyePosition};output.observerYaw=observerSnapshot.yaw;output.observerPitch=observerSnapshot.pitch;output.observerCrouching=observerSnapshot.crouching;}
  if(targetSnapshot){output.targetWorld={...targetSnapshot.position};if(targetSnapshot.eyePosition)output.targetEyePosition={...targetSnapshot.eyePosition};output.targetCrouching=targetSnapshot.crouching;}
  const observerSlot = slots.get(observerId), targetSlot = slots.get(targetId);
  if (observerSlot === undefined) output.observerId = observerId; else output.observerSlot = observerSlot;
  if (targetSlot === undefined) output.targetId = targetId; else output.targetSlot = targetSlot;
  return output;
  };
  return [...transition.addedSpotterIds.map(id => edge(id, true)), ...transition.removedSpotterIds.map(id => edge(id, false))];
}

export function buildRound(round: RoundData, players: ReplayPlayer[], metadata: MapMetadata): ReplayRound {
  const slots = new Map(players.map(player => [player.id, player.slot]));
  const participants = round.players.flatMap(player => {
    const slot = slots.get(player.id); return slot === undefined ? [] : [{ slot, teamId: player.teamId, side: player.side }];
  }).sort((a, b) => a.slot - b.slot);
  return { roundNumber: round.number, status: round.status, startTick: round.startTick, endTick: round.endTick,
    startTimeMs: round.startDemoTimeMs,
    endTimeMs: round.status === "official" ? round.officialEndDemoTimeMs : round.status === "result_only" ? round.resultDemoTimeMs : null,
    winnerTeamId: round.winnerTeamId || undefined, endReason: round.endReason,
    participants,
    frames: groupFrames(round, slots, metadata), events: round.events.map(event => replayEvent(event, slots, metadata)) };
}

async function writeJSON(root: string, relative: string, value: unknown, pretty: boolean): Promise<WrittenFile> {
  const path = join(root, relative); await mkdir(join(path, ".."), { recursive: true });
  const data = Buffer.from(serialize(value, pretty)); const compressed = await gzipAsync(data, { level: 9 });
  await writeFile(path, data); await writeFile(`${path}.gz`, compressed);
  const decoded = await gunzipAsync(compressed); JSON.parse(decoded.toString("utf8"));
  return { path: relative.replaceAll("\\", "/"), jsonBytes: data.byteLength, gzipBytes: compressed.byteLength };
}

function validateMatch(match: MatchData, metadata: MapMetadata): string[] {
  const warnings: string[] = [];
  if (match.schemaVersion !== CANONICAL_SCHEMA) throw new Error(`unsupported canonical schemaVersion ${JSON.stringify(match.schemaVersion)}; expected ${CANONICAL_SCHEMA}`);
  if (!match.mapId || match.mapId === "unknown") throw new Error("canonical match mapId is unknown; parse with the correct mapId before building a replay bundle");
  validateMapMetadata(metadata);
  if (match.mapId !== metadata.mapId) throw new Error(`map metadata ${metadata.mapId} does not match canonical mapId ${match.mapId}`);
  if (match.rounds.length === 0) warnings.push("canonical match contains no rounds");
  if (!match.sampleIntervalMs) warnings.push("sampleIntervalMs is unavailable");
  if (new Set(match.rounds.map(round => round.tickRate).filter(Boolean)).size !== 1) warnings.push("a reliable single tickRate is unavailable");
  if (!match.capabilities?.engineSpotted) warnings.push("canonical input has no engineSpotted capability declaration");
  return warnings;
}

export async function buildReplayBundle(options: BuildOptions): Promise<{ manifest: Record<string, unknown>; sizeReport: Record<string, unknown> }> {
  const inputText = await readFile(options.input, "utf8");
  let match: MatchData; let metadata: MapMetadata;
  try { match = JSON.parse(inputText) as MatchData; } catch (error) { throw new Error(`invalid canonical JSON: ${(error as Error).message}`); }
  try { metadata = JSON.parse(await readFile(options.mapData, "utf8")) as MapMetadata; } catch (error) { throw new Error(`invalid map metadata JSON: ${(error as Error).message}`); }
  const warnings = validateMatch(match, metadata);
  const engineSpottedCapability = match.capabilities?.engineSpotted;
  const engineSpottedStatus = engineSpottedCapability?.playerSpottersChangedObserved ? "available" : engineSpottedCapability?.status ?? "unavailable";
  const players = collectPlayers(match); const slots = new Set(players.map(player => player.slot)); const slotsByID = new Map(players.map(player => [player.id, player.slot]));
  await mkdir(join(options.output, "rounds"), { recursive: true }); await mkdir(join(options.output, "maps"), { recursive: true });
  await mkdir(join(options.output, "raw-perception"), { recursive: true });
  await mkdir(join(options.output, "auditory"), { recursive: true });
  const written: WrittenFile[] = [];
  written.push(await writeJSON(options.output, "players.json", { players }, !!options.pretty));
  written.push(await writeJSON(options.output, "maps/map-metadata.json", metadata, !!options.pretty));
  let radarImage: string | null = null;
  if (options.radarImage) { radarImage = `maps/${basename(options.radarImage)}`; await copyFile(options.radarImage, join(options.output, radarImage)); }
  const roundManifest: Record<string, unknown>[] = []; const roundSizes: Record<string, number>[] = [];
  let outputStates = 0, outputEvents = 0, stateOutOfBoundsPositionCount = 0, eventPositionCount = 0, eventOutOfBoundsPositionCount = 0;
  for (const round of match.rounds) {
    const replay = buildRound(round, players, metadata); const file = `rounds/round-${String(round.number).padStart(3, "0")}.json`;
    const size = await writeJSON(options.output, file, replay, !!options.pretty); written.push(size);
    const rawPerceptionFile = `raw-perception/round-${String(round.number).padStart(3, "0")}.json`;
    const rawPerception: RawPerceptionRound = {
      roundNumber: round.number,
      capabilities: { engineSpotted: engineSpottedStatus, lineOfSight: "unavailable", fieldOfView: "unavailable", smokeOcclusion: "unavailable" },
      spottedTransitions: (round.engineSpottedTransitions ?? []).flatMap(transition => replaySpottedTransitions(transition, slotsByID)),
    };
    const rawSize = await writeJSON(options.output, rawPerceptionFile, rawPerception, !!options.pretty); written.push(rawSize);
    const soundFacts = buildSoundEmissionFacts(round);
    const auditory = buildAuditoryInformationEvidence(replay, players, soundFacts);
    const auditoryFile = `auditory/round-${String(round.number).padStart(3, "0")}.json`;
    const publicAudio = {
      roundNumber: round.number, modelVersion: "auditory-information-v0",
      evidence: auditory.evidence.map(publicAuditoryEvidence),
      limitations: ["No acoustic geometry; XY radius only.", "Emitter identity and exact source position are intentionally excluded.", "Tactical-area resolution is unavailable during bundle build unless supplied by a future server analyzer."],
    };
    written.push(await writeJSON(options.output, auditoryFile, publicAudio, !!options.pretty));
    const expectedEdges = (round.engineSpottedTransitions ?? []).reduce((sum, transition) => sum + replaySpottedTransitions(transition, slotsByID).length, 0);
    if (rawPerception.spottedTransitions.length !== expectedEdges) throw new Error(`round ${round.number}: normalized engineSpotted edge expansion count changed`);
    const stateCount = replay.frames.reduce((sum, frame) => sum + frame.players.length, 0); outputStates += stateCount; outputEvents += replay.events.length;
    stateOutOfBoundsPositionCount += replay.frames.reduce((sum, frame) => sum + frame.players.filter(player => player.radar.outOfBounds).length, 0);
    eventPositionCount += replay.events.filter(event => event.radar !== undefined).length;
    eventOutOfBoundsPositionCount += replay.events.filter(event => event.radar?.outOfBounds).length;
    for (const frame of replay.frames) for (const player of frame.players) if (!slots.has(player.slot)) throw new Error(`round ${round.number}: unknown player slot ${player.slot}`);
    if (stateCount !== round.states.length || replay.events.length !== round.events.length) throw new Error(`round ${round.number}: state/event count changed during conversion`);
    for (let index = 0; index < round.events.length; index++) for (const field of ["tick", "demoFrame", "demoTimeMs"] as const)
      if (replay.events[index][field] !== round.events[index][field]) throw new Error(`round ${round.number}: event ${index} changed ${field}`);
    if (replay.startTick !== round.startTick || replay.endTick !== round.endTick || replay.status !== round.status) throw new Error(`round ${round.number}: boundary/status changed`);
    const endTime = round.status === "official" ? round.officialEndDemoTimeMs : round.status === "result_only" ? round.resultDemoTimeMs : null;
    roundManifest.push({ roundNumber: round.number, status: round.status, startTick: round.startTick, endTick: round.endTick,
      durationMs: endTime === null ? null : Math.max(0, endTime - round.startDemoTimeMs), file, frameCount: replay.frames.length,
      stateCount, eventCount: replay.events.length, sizeBytes: size.jsonBytes,
      winnerTeamId: round.winnerTeamId || undefined, endReason: round.endReason,
      rawPerceptionFile, engineSpottedTransitionCount: rawPerception.spottedTransitions.length, auditoryFile, auditoryEvidenceCount: publicAudio.evidence.length });
    roundSizes.push({ roundNumber: round.number, jsonBytes: size.jsonBytes, gzipBytes: size.gzipBytes });
  }
  const inputStates = match.rounds.reduce((sum, round) => sum + round.states.length, 0), inputEvents = match.rounds.reduce((sum, round) => sum + round.events.length, 0);
  if (roundManifest.length !== match.rounds.length || outputStates !== inputStates || outputEvents !== inputEvents) throw new Error("bundle aggregate counts do not match canonical input");
  const tickRates = [...new Set(match.rounds.map(round => round.tickRate).filter(rate => rate > 0))];
  const manifest = { format: "tactical-fps-replay", version: "1.0", sourceSchemaVersion: match.schemaVersion, matchId: match.id,
    game: match.game, mapId: match.mapId, tickRate: tickRates.length === 1 ? tickRates[0] : null, sampleIntervalMs: match.sampleIntervalMs ?? null,
    playersFile: "players.json", mapMetadataFile: "maps/map-metadata.json", radarImage, rounds: roundManifest, warnings,
    coordinateReport: { statePositionCount: outputStates, eventPositionCount, stateOutOfBoundsPositionCount, eventOutOfBoundsPositionCount },
    rawPerceptionVersion: "1.0", capabilities: { engineSpotted: engineSpottedCapability },
    perceptionFile: null, perceptionVersion: null, perceptionCapabilities: [] };
  const manifestSize = await writeJSON(options.output, "manifest.json", manifest, !!options.pretty); written.push(manifestSize);
  const sizeReport = { canonicalInputBytes: (await stat(options.input)).size, bundleJsonBytes: written.reduce((sum, file) => sum + file.jsonBytes, 0),
    bundleGzipBytes: written.reduce((sum, file) => sum + file.gzipBytes, 0), rounds: roundSizes };
  await writeJSON(options.output, "size-report.json", sizeReport, !!options.pretty);
  return { manifest, sizeReport };
}
