import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import type { MatchData, RoundData } from "../src/domain/model.ts";
import { buildReplayBundle, buildRound } from "../src/replay/builder.ts";
import { radarToWorld, worldToRadar } from "../src/replay/map.ts";
import type { MapMetadata, ReplayPlayer } from "../src/replay/model.ts";

const map: MapMetadata = { mapId: "de_test", posX: -100, posY: 500, scale: 2, rotate: 0, zoom: 1,
  radarWidth: 400, radarHeight: 300, lowerLevelMaxUnits: 0, source: "test", attribution: "synthetic unit-test coordinates" };

function round(number: number, status: RoundData["status"]): RoundData {
  return { number, tickRate: 64, startTick: 100, startDemoFrame: 10, startDemoTimeMs: 1_000,
    freezeEndTick: 110, freezeEndDemoFrame: 20, freezeEndDemoTimeMs: 1_100,
    resultTick: status === "partial" ? 0 : 200, resultDemoFrame: status === "partial" ? 0 : 120, resultDemoTimeMs: status === "partial" ? 0 : 2_000,
    officialEndTick: status === "official" ? 220 : 0, officialEndDemoFrame: status === "official" ? 140 : 0,
    officialEndDemoTimeMs: status === "official" ? 2_200 : 0, endTick: status === "official" ? 220 : 200,
    status, complete: status === "official", winnerTeamId: status === "partial" ? "" : "3", players: [
      { id: "z-player", name: "Zulu", teamId: "3" }, { id: "a-player", name: "Alpha", teamId: "2" }],
    states: [
      { tick: 120, demoFrame: 30, demoTimeMs: 1_200, playerId: "z-player", position: { x: 100, y: 300, z: 10 }, yaw: 90, pitch: 2, health: 100, armor: 50, alive: true, flashedMs: 0, scoped: true },
      { tick: 120, demoFrame: 30, demoTimeMs: 1_200, playerId: "a-player", position: { x: -50, y: 400, z: -10 }, health: 90, alive: true },
    ], events: [
      { type: "damage", tick: 121, demoFrame: 31, demoTimeMs: 1_210, attackerId: "world", victimId: "z-player", amount: 10 },
      { type: "elimination", tick: 122, demoFrame: 32, demoTimeMs: 1_220, attackerId: "a-player", victimId: "z-player", position: { x: 100, y: 300, z: 10 }, weapon: "AK-47" },
    ], engineSpottedTransitions: [
      { tick: 123, demoFrame: 33, demoTimeMs: 1_230, eventId: `engine-spotted:match:r${number}:t123:pz-player`, roundNumber: number, spottedPlayerId: "z-player", previousSpotterIds: [], currentSpotterIds: ["a-player"], addedSpotterIds: ["a-player"], removedSpotterIds: [], rawCallbackCount: 1, source: "player_spotters_changed", evidenceKind: "engine_spotted_radar", confidence: 1, unavailableContext: ["field_of_view"], playerSnapshots:[{playerId:"a-player",position:{x:1,y:2,z:3},eyePosition:{x:1,y:2,z:67},yaw:15,pitch:-3,alive:true,crouching:false},{playerId:"z-player",position:{x:100,y:300,z:10},eyePosition:{x:100,y:300,z:74},yaw:180,pitch:0,alive:true,crouching:true}] },
      { tick: 124, demoFrame: 34, demoTimeMs: 1_240, eventId: `engine-spotted:match:r${number}:t124:pz-player`, roundNumber: number, spottedPlayerId: "z-player", previousSpotterIds: ["a-player"], currentSpotterIds: [], addedSpotterIds: [], removedSpotterIds: ["a-player"], rawCallbackCount: 2, source: "player_spotters_changed", evidenceKind: "engine_spotted_radar", confidence: 1, unavailableContext: ["field_of_view"] },
    ], soundEmissions: [{
      eventId: `sound:r${number}:t125:footstep:0`, tick: 125, demoFrame: 35, demoTimeMs: 1_250, roundNumber: number,
      emitterPlayerId: "z-player", emitterTeamId: "3", position: { x: 100, y: 300, z: 10 },
      soundType: "footstep", source: "footstep_event", sourceEventIds: [],
      radiusSource: "unavailable", timingPrecision: "event_tick",
    }] };
}

function match(mapId = "de_test"): MatchData {
  const rounds = [round(1, "official"), round(2, "result_only"), round(3, "partial")];
  return { schemaVersion: "tactical-fps-canonical/1.0", id: "match", sourceDemoSha256: "a".repeat(64), game: "cs2", mapId,
    mapIdSource: mapId === "unknown" ? "unknown" : "argument", sampleIntervalMs: 200, rounds, parseQuality: {
      parsedRoundCount: 3, completeRoundCount: 1, incompleteRoundCount: 2, officialRoundCount: 1, resultOnlyRoundCount: 1,
      partialRoundCount: 1, warmupRoundCountIgnored: 0, duplicateRoundNumbers: [], outOfRangeEventCount: 0,
      parserWarningCount: 0, finalTotalRoundsPlayed: 2, roundEndCount: 2, roundEndOfficialCount: 1,
      linkedProjectileEventCount: 0, unlinkedProjectileEventCount: 0, infernoEntityEventCount: 0,
      supplementalFireEventCount: 0, deduplicatedFireEventCount: 0, engineSpottedTransitionCount: 6,
      engineSpottedSyntheticCount: 3, engineSpottedReadFailureCount: 0, eyePositionStateCount: 0,
      eyePositionUnavailableCount: 6, anomalies: [] }, capabilities: {
        engineSpotted: { playerSpottersChangedObserved: true, transitionsAvailable: true, multiSpotterObserved: false, emptySetTransitionsObserved: true, rawCallbackCount: 6, transitionCount: 6, source: "player_spotters_changed", semantics: "engine_spotted_radar" },
      } };
}

async function fixtureBundle() {
  const root = await mkdtemp(join(tmpdir(), "replay-focused-test-"));
  const input = join(root, "match.json"), mapFile = join(root, "map.json"), output = join(root, "output");
  await writeFile(input, JSON.stringify(match())); await writeFile(mapFile, JSON.stringify(map));
  const result = await buildReplayBundle({ input, output, mapData: mapFile });
  return { root, input, mapFile, output, result };
}

test("worldToRadar converts X, reverses Y, scales, and reports level/bounds", () => {
  assert.deepEqual(worldToRadar({ x: 100, y: 300, z: 1 }, map), { x: 100, y: 100, level: "upper", outOfBounds: false });
  assert.equal(worldToRadar({ x: -50, y: 400, z: -1 }, map).level, "lower");
  assert.equal(worldToRadar({ x: 1000, y: 300, z: 1 }, map).outOfBounds, true);
});

test("worldToRadar rejects invalid scale and unsupported rotation", () => {
  for (const scale of [0, -1, Number.NaN]) assert.throws(() => worldToRadar({ x: 0, y: 0, z: 0 }, { ...map, scale }), /scale/);
  assert.throws(() => worldToRadar({ x: 0, y: 0, z: 0 }, { ...map, rotate: 90 }), /unsupported map rotation/);
});

test("worldToRadar reverses the world Y axis", () => {
  assert.ok(worldToRadar({ x: 0, y: 400, z: 1 }, map).y < worldToRadar({ x: 0, y: 300, z: 1 }, map).y);
});

test("radarToWorld reverses worldToRadar X/Y without inventing Z", () => {
  const world = { x: 125, y: 275 };
  const radar = worldToRadar(world, map);
  assert.deepEqual(radarToWorld(radar, map), world);
});

test("worldToRadar selects upper and lower levels", () => {
  assert.equal(worldToRadar({ x: 0, y: 0, z: 1 }, map).level, "upper");
  assert.equal(worldToRadar({ x: 0, y: 0, z: 0 }, map).level, "lower");
});

test("player slots, frame grouping, event clocks, null/world identities, and status are preserved", () => {
  const players: ReplayPlayer[] = [{ slot: 0, id: "a-player", name: "Alpha", teamId: "2" }, { slot: 1, id: "z-player", name: "Zulu", teamId: "3" }];
  for (const status of ["official", "result_only", "partial"] as const) {
    const output = buildRound(round(1, status), players, map);
    assert.equal(output.status, status); assert.equal(output.frames.length, 1); assert.equal(output.frames[0].players.length, 2);
    assert.deepEqual(output.frames[0].players.map(player => player.slot), [0, 1]);
    assert.deepEqual([output.events[0].tick, output.events[0].demoFrame, output.events[0].demoTimeMs], [121, 31, 1210]);
    assert.equal(output.events[0].attackerId, "world"); assert.equal(output.events[0].victimSlot, 1);
  }
});

test("player ID slot assignment is stable and sorted", async () => {
  const { output } = await fixtureBundle();
  const players = JSON.parse(await readFile(join(output, "players.json"), "utf8")).players;
  assert.deepEqual(players.map((player: ReplayPlayer) => [player.id, player.slot]), [["a-player", 0], ["z-player", 1]]);
});

test("player states are grouped by tick, demo frame, and time", () => {
  const players: ReplayPlayer[] = [{ slot: 0, id: "a-player", name: "Alpha", teamId: "2" }, { slot: 1, id: "z-player", name: "Zulu", teamId: "3" }];
  const output = buildRound(round(1, "official"), players, map);
  assert.deepEqual({ frames: output.frames.length, tick: output.frames[0].tick, demoFrame: output.frames[0].demoFrame, timeMs: output.frames[0].timeMs },
    { frames: 1, tick: 120, demoFrame: 30, timeMs: 1200 });
});

test("rounds are split into one file each", async () => {
  const { output } = await fixtureBundle();
  for (const number of [1, 2, 3]) assert.equal(JSON.parse(await readFile(join(output, `rounds/round-00${number}.json`), "utf8")).roundNumber, number);
});

test("browser replay bundle never contains source glTF or BIN assets", async () => {
  const { output } = await fixtureBundle();
  const files = await readdir(output, { recursive: true });
  assert.equal(files.some(file => /\.(?:gltf|glb|bin)$/i.test(file)), false);
});

test("event tick, demoFrame, and demoTimeMs are unchanged", () => {
  const players: ReplayPlayer[] = [{ slot: 0, id: "a-player", name: "Alpha", teamId: "2" }, { slot: 1, id: "z-player", name: "Zulu", teamId: "3" }];
  const event = buildRound(round(1, "official"), players, map).events[0];
  assert.deepEqual([event.tick, event.demoFrame, event.demoTimeMs], [121, 31, 1210]);
});

test("event positions retain world coordinates and gain radar coordinates", () => {
  const players: ReplayPlayer[] = [{ slot: 0, id: "a-player", name: "Alpha", teamId: "2" }, { slot: 1, id: "z-player", name: "Zulu", teamId: "3" }];
  const event = buildRound(round(1, "official"), players, map).events[1];
  assert.deepEqual(event.world, { x: 100, y: 300, z: 10 });
  assert.deepEqual(event.radar, { x: 100, y: 100, level: "upper", outOfBounds: false });
});

test("world or null damage is not mapped to a normal player", () => {
  const players: ReplayPlayer[] = [{ slot: 0, id: "a-player", name: "Alpha", teamId: "2" }, { slot: 1, id: "z-player", name: "Zulu", teamId: "3" }];
  const event = buildRound(round(1, "official"), players, map).events[0];
  assert.equal(event.attackerId, "world"); assert.equal(event.attackerSlot, undefined);
});

test("official, result_only, and partial statuses remain distinct", async () => {
  const { result } = await fixtureBundle();
  assert.deepEqual((result.manifest.rounds as Array<{ status: string }>).map(round => round.status), ["official", "result_only", "partial"]);
});

test("bundle splits rounds, is deterministic, preserves counts, and writes parseable gzip", async () => {
  const root = await mkdtemp(join(tmpdir(), "replay-bundle-test-")); const input = join(root, "match.json"), mapFile = join(root, "map.json");
  await writeFile(input, JSON.stringify(match())); await writeFile(mapFile, JSON.stringify(map));
  const first = join(root, "first"), second = join(root, "second");
  const a = await buildReplayBundle({ input, output: first, mapData: mapFile });
  const b = await buildReplayBundle({ input, output: second, mapData: mapFile });
  assert.deepEqual(a, b); assert.equal((a.manifest.rounds as unknown[]).length, 3);
  assert.equal(JSON.parse(await readFile(join(first, "rounds/round-001.json"), "utf8")).events.length, 2);
  const unzipped = gunzipSync(await readFile(join(first, "rounds/round-001.json.gz"))).toString("utf8");
  assert.deepEqual(JSON.parse(unzipped), JSON.parse(await readFile(join(first, "rounds/round-001.json"), "utf8")));
  assert.deepEqual(await readFile(join(first, "players.json")), await readFile(join(second, "players.json")));
});

test("bundle aggregate round, state, and event counts match canonical input", async () => {
  const { result } = await fixtureBundle(); const rounds = result.manifest.rounds as Array<{ stateCount: number; eventCount: number }>;
  assert.equal(rounds.length, 3); assert.equal(rounds.reduce((sum, round) => sum + round.stateCount, 0), 6);
  assert.equal(rounds.reduce((sum, round) => sum + round.eventCount, 0), 6);
});

test("canonical engineSpotted transitions are retained in raw-perception sidecars", async () => {
  const { output, result } = await fixtureBundle();
  const sidecar = JSON.parse(await readFile(join(output, "raw-perception/round-001.json"), "utf8"));
  assert.equal(sidecar.capabilities.engineSpotted, "available"); assert.equal(sidecar.capabilities.lineOfSight, "unavailable");
  assert.equal(sidecar.spottedTransitions.length, 2); assert.deepEqual(sidecar.spottedTransitions[0], {
    tick: 123, demoFrame: 33, demoTimeMs: 1230, spotted: true, source: "player_spotters_changed", sourceEventId: "engine-spotted:match:r1:t123:pz-player", observerSlot: 0, targetSlot: 1,
    observerWorld:{x:1,y:2,z:3},observerEyePosition:{x:1,y:2,z:67},observerYaw:15,observerPitch:-3,observerCrouching:false,
    targetWorld:{x:100,y:300,z:10},targetEyePosition:{x:100,y:300,z:74},targetCrouching:true,
  });
  const entry = (result.manifest.rounds as Array<{ rawPerceptionFile: string; engineSpottedTransitionCount: number }>)[0];
  assert.equal(entry.rawPerceptionFile, "raw-perception/round-001.json"); assert.equal(entry.engineSpottedTransitionCount, 2);
});

test("auditory sidecars are parseable and exclude emitter identity and exact source position", async () => {
  const { output, result } = await fixtureBundle();
  const text = await readFile(join(output, "auditory/round-001.json"), "utf8");
  const sidecar = JSON.parse(text);
  assert.equal(sidecar.roundNumber, 1);
  assert.ok(sidecar.evidence.length > 0);
  assert.doesNotMatch(text, /emitterPlayerId|worldTruthEmitter|worldTruthEmitterPosition/);
  const entry = (result.manifest.rounds as Array<{ auditoryFile: string; auditoryEvidenceCount: number }>)[0];
  assert.equal(entry.auditoryFile, "auditory/round-001.json");
  assert.equal(entry.auditoryEvidenceCount, sidecar.evidence.length);
});

test("unknown mapId fails bundle construction", async () => {
  const root = await mkdtemp(join(tmpdir(), "replay-unknown-map-test-")), input = join(root, "match.json"), mapFile = join(root, "map.json");
  await writeFile(input, JSON.stringify(match("unknown"))); await writeFile(mapFile, JSON.stringify(map));
  await assert.rejects(buildReplayBundle({ input, output: join(root, "out"), mapData: mapFile }), /mapId is unknown/);
});
