import assert from "node:assert/strict";
import test from "node:test";
import { buildRoundIndex, PlaybackEngine, resolveTacticalArea, type TacticalArea } from "../packages/replay-core/src/index.ts";
import type { RawPerceptionRound, ReplayPlayer, ReplayRound } from "../packages/replay-types/src/index.ts";
import { buildInformationEvidence, buildPlayerInformationState, buildTeamInformationState, PlayerInformationSceneBuilder, reachableAreas, type TacticalGraph } from "../src/information/index.ts";

const players: ReplayPlayer[] = [
  { slot: 0, id: "observer", name: "Observer", teamId: "team-a", side: "T" },
  { slot: 1, id: "ally", name: "Ally", teamId: "team-a", side: "T" },
  { slot: 2, id: "enemy", name: "Enemy", teamId: "team-b", side: "CT" },
  { slot: 3, id: "enemy-2", name: "Enemy 2", teamId: "team-b", side: "CT" },
];
function player(slot: number, x: number, z = 0, alive = true) {
  return { slot, world: { x, y: 0, z }, radar: { x, y: 0, level: "upper" as const, outOfBounds: false }, health: alive ? 100 : 0, alive };
}
function round(number = 1): ReplayRound {
  return {
    roundNumber: number, status: "official", startTick: 0, endTick: 400, startTimeMs: 0, endTimeMs: 6250,
    participants: players.map(value => ({ slot: value.slot, teamId: value.teamId, side: value.side })),
    frames: [
      { tick: 0, demoFrame: 0, timeMs: 0, players: [player(0, 0), player(1, 10), player(2, 100), player(3, 200)] },
      { tick: 100, demoFrame: 100, timeMs: 1562, players: [player(0, 0), player(1, 10), player(2, 150), player(3, 250)] },
      { tick: 200, demoFrame: 200, timeMs: 3125, players: [player(0, 0), player(1, 10), player(2, 900), player(3, 300)] },
    ],
    events: [],
  };
}
function perception(roundNumber = 1): RawPerceptionRound {
  return {
    roundNumber,
    capabilities: { engineSpotted: "available", lineOfSight: "unavailable", fieldOfView: "unavailable", smokeOcclusion: "unavailable" },
    spottedTransitions: [
      { tick: 50, demoFrame: 50, demoTimeMs: 781, observerSlot: 0, targetSlot: 2, targetWorld: { x: 100, y: 0, z: 0 }, spotted: true, source: "engineSpotted" },
      { tick: 60, demoFrame: 60, demoTimeMs: 937, observerSlot: 0, targetSlot: 2, spotted: false, source: "engineSpotted" },
      { tick: 150, demoFrame: 150, demoTimeMs: 2343, observerSlot: 1, targetSlot: 2, targetWorld: { x: 150, y: 0, z: 0 }, spotted: true, source: "engineSpotted" },
    ],
  };
}
const graph: TacticalGraph = {
  mapId: "de_mirage", areaIds: ["mid", "connector", "drop-bottom", "boost-only"], source: "test", status: "configured",
  connections: [
    { fromAreaId: "mid", toAreaId: "connector", type: "walk", bidirectional: true, typicalTravelTimeMs: 1_000 },
    { fromAreaId: "connector", toAreaId: "drop-bottom", type: "drop", bidirectional: false, typicalTravelTimeMs: 500 },
    { fromAreaId: "mid", toAreaId: "boost-only", type: "boost", bidirectional: true },
  ],
};
const resolveArea = (position: { x: number }) => position.x < 125 ? "mid" : "connector";

test("information evidence is stable, traceable, and retains parser clocks without future facts", () => {
  const first = buildInformationEvidence({ round: round(), perception: perception(), players, resolveArea });
  const second = buildInformationEvidence({ round: round(), perception: perception(), players, resolveArea });
  assert.deepEqual(first, second);
  assert.equal(first[0]?.source, "spotted"); assert.equal(first[0]?.scope, "directly_observed");
  assert.match(first[0]?.sourceEventIds[0] ?? "", /^raw-spotted-/);
  const state = buildPlayerInformationState({ tick: 49, round: round(), observerPlayerId: "observer", players, evidence: first, graph, tickRate: 64 });
  assert.equal(state.knownEnemies.length, 0);
});

test("direct knowledge and possible teammate sharing remain distinct", () => {
  const evidence = buildInformationEvidence({ round: round(), perception: perception(), players, resolveArea });
  const direct = buildPlayerInformationState({ tick: 100, round: round(), observerPlayerId: "observer", players, evidence, graph, tickRate: 64 });
  const shared = buildPlayerInformationState({ tick: 100, round: round(), observerPlayerId: "ally", players, evidence, graph, tickRate: 64 });
  assert.equal(direct.knownEnemies[0]?.scope, "directly_observed");
  assert.equal(shared.knownEnemies[0]?.scope, "possibly_shared_with_team");
  assert.ok(shared.knownEnemies[0]?.unavailableContext.some(value => value.includes("voice communication")));
  const team = buildTeamInformationState({ tick: 100, round: round(), teamId: "team-a", players, evidence, graph, tickRate: 64 });
  assert.equal(team.directlyKnownByAtLeastOnePlayer.length, 1);
  assert.ok(team.unavailableContext[0]?.includes("not an unconditional union"));
});

test("new evidence wins, age is correct, and observer switches do not retain direct scope", () => {
  const evidence = buildInformationEvidence({ round: round(), perception: perception(), players, resolveArea });
  const observer = buildPlayerInformationState({ tick: 180, round: round(), observerPlayerId: "observer", players, evidence, graph, tickRate: 64 });
  const ally = buildPlayerInformationState({ tick: 180, round: round(), observerPlayerId: "ally", players, evidence, graph, tickRate: 64 });
  assert.equal(observer.knownEnemies[0]?.lastKnownTick, 150);
  assert.equal(observer.knownEnemies[0]?.informationAgeTicks, 30);
  assert.equal(observer.knownEnemies[0]?.scope, "possibly_shared_with_team");
  assert.equal(ally.knownEnemies[0]?.scope, "directly_observed");
});

test("rounds are isolated and dead enemies stop propagating", () => {
  const evidence = buildInformationEvidence({ round: round(), perception: perception(), players, resolveArea });
  assert.equal(buildPlayerInformationState({ tick: 200, round: round(2), observerPlayerId: "observer", players, evidence, graph, tickRate: 64 }).knownEnemies.length, 0);
  const killed = round(); killed.events.push({ type: "elimination", tick: 170, demoFrame: 170, victimSlot: 2, attackerSlot: 0 });
  const state = buildPlayerInformationState({ tick: 180, round: killed, observerPlayerId: "observer", players, evidence, graph, tickRate: 64 });
  assert.ok(!state.knownEnemies.some(enemy => enemy.enemyPlayerId === "enemy"));
  assert.ok(!state.unknownEnemyIds.includes("enemy"));
});

test("reachable areas expand deterministically and one-way drops do not reverse", () => {
  assert.deepEqual(reachableAreas("mid", 0, graph).areaIds, ["mid"]);
  assert.deepEqual(reachableAreas("mid", 1_000, graph).areaIds, ["connector", "mid"]);
  assert.deepEqual(reachableAreas("mid", 1_500, graph).areaIds, ["connector", "drop-bottom", "mid"]);
  assert.deepEqual(reachableAreas("drop-bottom", 10_000, graph).areaIds, ["drop-bottom"]);
  assert.equal(reachableAreas("mid", 10_000, graph).excludedBoostConnection, true);
});

test("XY overlap resolves by Z and missing polygon degrades without crashing", () => {
  const polygon = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  const areas: TacticalArea[] = [
    { id: "lower", name: "lower", cn: "lower", polygon, minZ: -100, maxZ: -1, priority: 1 },
    { id: "upper", name: "upper", cn: "upper", polygon, minZ: 0, maxZ: 100, priority: 1 },
  ];
  assert.equal(resolveTacticalArea({ x: 5, y: 5, z: -20 }, areas).selectedArea?.id, "lower");
  const evidence = buildInformationEvidence({ round: round(), perception: perception(), players, resolveArea: () => undefined });
  const state = buildPlayerInformationState({ tick: 100, round: round(), observerPlayerId: "observer", players, evidence, graph, tickRate: 64 });
  assert.deepEqual(state.knownEnemies[0]?.possibleAreaIds, []);
  assert.ok(state.knownEnemies[0]?.unavailableContext.some(value => value.includes("did not resolve")));
});

test("Player Information scene never uses enemy world truth and last-known position stays fixed", () => {
  const replay = round(), evidence = buildInformationEvidence({ round: replay, perception: perception(), players, resolveArea });
  const engine = new PlaybackEngine({ tickRate: 64 }); engine.loadRound(replay); engine.seekToTick(200);
  const information = buildPlayerInformationState({ tick: 200, round: replay, observerPlayerId: "observer", players, evidence, graph, tickRate: 64 });
  const scene = new PlayerInformationSceneBuilder().build({ snapshot: engine.snapshot(), index: buildRoundIndex(replay), routeMode: "all", observerSlot: 0, friendlySlots: [0, 1], information });
  assert.deepEqual(scene.players.map(value => value.slot).sort(), [0, 1]);
  assert.ok(scene.routes.every(route => route.slot === 0 || route.slot === 1));
  assert.equal(scene.informationMarkers?.[0]?.world?.x, 150);
  assert.notEqual(scene.informationMarkers?.[0]?.world?.x, 900);
  assert.equal(scene.effects.length, 0); assert.equal(scene.highlights.length, 0);
});
