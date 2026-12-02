import type { AuditoryReplayRound, PlayersDocument, RawPerceptionRound, ReplayFrame, ReplayManifest, ReplayPlayerState, ReplayRound } from "./index.ts";

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}
function string(value: unknown, label: string): string { if (typeof value !== "string") throw new Error(`${label} must be a string`); return value; }
function number(value: unknown, label: string): number { if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be a finite number`); return value; }
function array(value: unknown, label: string): unknown[] { if (!Array.isArray(value)) throw new Error(`${label} must be an array`); return value; }

export function parseManifest(value: unknown): ReplayManifest {
  const data = object(value, "manifest");
  if (data.format !== "tactical-fps-replay") throw new Error(`unsupported replay format ${JSON.stringify(data.format)}`);
  if (data.version !== "1.0") throw new Error(`unsupported replay bundle version ${JSON.stringify(data.version)}`);
  string(data.playersFile, "manifest.playersFile"); string(data.mapMetadataFile, "manifest.mapMetadataFile");
  string(data.matchId, "manifest.matchId"); string(data.mapId, "manifest.mapId");
  const rounds = array(data.rounds, "manifest.rounds");
  rounds.forEach((raw, index) => { const round = object(raw, `manifest.rounds[${index}]`); number(round.roundNumber, "roundNumber"); string(round.file, "round.file"); string(round.status, "round.status"); });
  return data as unknown as ReplayManifest;
}

export function parsePlayers(value: unknown): PlayersDocument {
  const data = object(value, "players document"); const players = array(data.players, "players"); const slots = new Set<number>();
  players.forEach((raw, index) => { const player = object(raw, `players[${index}]`); const slot = number(player.slot, "player.slot");
    if (slots.has(slot)) throw new Error(`duplicate player slot ${slot}`); slots.add(slot); string(player.id, "player.id"); string(player.name, "player.name"); });
  return data as unknown as PlayersDocument;
}

function parseState(value: unknown, label: string): ReplayPlayerState {
  const state = object(value, label); number(state.slot, `${label}.slot`); object(state.world, `${label}.world`); object(state.radar, `${label}.radar`);
  number(state.health, `${label}.health`); if (typeof state.alive !== "boolean") throw new Error(`${label}.alive must be boolean`);
  return state as unknown as ReplayPlayerState;
}

function parseFrame(value: unknown, label: string): ReplayFrame {
  const frame = object(value, label); number(frame.tick, `${label}.tick`); number(frame.demoFrame, `${label}.demoFrame`);
  array(frame.players, `${label}.players`).forEach((player, index) => parseState(player, `${label}.players[${index}]`));
  return frame as unknown as ReplayFrame;
}

export function parseRound(value: unknown): ReplayRound {
  const data = object(value, "round"); number(data.roundNumber, "round.roundNumber"); number(data.startTick, "round.startTick"); number(data.endTick, "round.endTick");
  string(data.status, "round.status"); array(data.frames, "round.frames").forEach((frame, index) => parseFrame(frame, `round.frames[${index}]`));
  array(data.events, "round.events").forEach((raw, index) => { const event = object(raw, `round.events[${index}]`); string(event.type, "event.type"); number(event.tick, "event.tick"); number(event.demoFrame, "event.demoFrame"); });
  return data as unknown as ReplayRound;
}

export function parseRawPerceptionRound(value: unknown): RawPerceptionRound {
  const data = object(value, "raw perception round");
  number(data.roundNumber, "rawPerception.roundNumber");
  object(data.capabilities, "rawPerception.capabilities");
  array(data.spottedTransitions, "rawPerception.spottedTransitions").forEach((raw, index) => {
    const transition = object(raw, `spottedTransitions[${index}]`);
    number(transition.tick, "spottedTransition.tick"); number(transition.demoFrame, "spottedTransition.demoFrame");
    if (typeof transition.spotted !== "boolean") throw new Error("spottedTransition.spotted must be boolean");
    if (transition.source !== "engineSpotted" && transition.source !== "player_spotters_changed") throw new Error("spottedTransition.source must describe engine spotted data");
  });
  return data as unknown as RawPerceptionRound;
}
export function parseAuditoryReplayRound(value: unknown): AuditoryReplayRound {
  const data = object(value, "auditory replay round"); number(data.roundNumber, "auditory.roundNumber");
  if (data.modelVersion !== "auditory-information-v0") throw new Error("unsupported auditory model version");
  array(data.evidence, "auditory.evidence"); array(data.limitations, "auditory.limitations");
  return data as unknown as AuditoryReplayRound;
}
