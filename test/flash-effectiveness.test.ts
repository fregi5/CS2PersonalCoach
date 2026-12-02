import assert from "node:assert/strict";
import test from "node:test";
import { analyzeFlashEffectiveness, buildRoundSceneFeatureV1 } from "../src/analysis/flash-effectiveness.ts";
import { analyzeRoundTool, rankRoundFindingSet, rankRoundFindings } from "../src/agent/tools.ts";
import type { Finding, FlashEvent, RoundData, RoundEvent, UtilityEvent } from "../src/domain/model.ts";

const players = [
  { id: "thrower", name: "Thrower", teamId: "A" },
  { id: "ally", name: "Ally", teamId: "A" },
  { id: "enemy", name: "Enemy", teamId: "B" },
  { id: "enemy2", name: "Enemy 2", teamId: "B" },
];

function pop(tick = 1_000, projectile: string | null = "grenade:r01:e1:t900", position = { x: 10, y: 20, z: 30 }): UtilityEvent {
  const projectileId = projectile ?? undefined;
  return { type: "utility", tick, demoFrame: tick, demoTimeMs: tick * 15, throwerId: "thrower", utilityKind: "Flashbang", phase: "flash_exploded", position, projectileId, correlationStatus: projectileId ? "linked" : "unlinked", eventSource: "game_event" };
}

function flashed(victimId: string, durationMs: number, tick = 1_000, projectile: string | null = "grenade:r01:e1:t900", attacker: string | null = "thrower"): FlashEvent {
  const projectileId = projectile ?? undefined, attackerId = attacker ?? undefined;
  return { type: "flash", tick, demoFrame: tick, demoTimeMs: tick * 15, attackerId, victimId, durationMs, projectileId, correlationStatus: projectileId ? "linked" : "unlinked" };
}

function baseRound(events: RoundEvent[], overrides: Partial<RoundData> = {}): RoundData {
  return {
    number: 1, tickRate: 64,
    startTick: 0, startDemoFrame: 0, startDemoTimeMs: 0,
    freezeEndTick: 100, freezeEndDemoFrame: 100, freezeEndDemoTimeMs: 1_562,
    resultTick: 2_000, resultDemoFrame: 2_000, resultDemoTimeMs: 31_250,
    officialEndTick: 2_100, officialEndDemoFrame: 2_100, officialEndDemoTimeMs: 32_812,
    endTick: 2_100, status: "official", complete: true, winnerTeamId: "A",
    players, states: [
      { tick: 995, demoFrame: 995, demoTimeMs: 14_925, playerId: "thrower", position: { x: 0, y: 0 }, health: 100, alive: true },
      { tick: 995, demoFrame: 995, demoTimeMs: 14_925, playerId: "ally", position: { x: 0, y: 0 }, health: 100, alive: true },
      { tick: 995, demoFrame: 995, demoTimeMs: 14_925, playerId: "enemy", position: { x: 100, y: 0 }, health: 100, alive: true },
      { tick: 995, demoFrame: 995, demoTimeMs: 14_925, playerId: "enemy2", position: { x: 120, y: 0 }, health: 100, alive: true },
    ], events, engineSpottedTransitions: [], ...overrides,
  };
}

const damage = (attackerId: string, victimId: string, tick: number): RoundEvent => ({ type: "damage", tick, demoFrame: tick, demoTimeMs: tick * 15, attackerId, victimId, amount: 30 });
const kill = (attackerId: string, victimId: string, tick: number): RoundEvent => ({ type: "elimination", tick, demoFrame: tick, demoTimeMs: tick * 15, attackerId, victimId, position: { x: 0, y: 0 } });

test("enemy affected and converted to a kill is effective", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 3_000), damage("ally", "enemy", 1_100), kill("ally", "enemy", 1_120)]));
  assert.equal(evaluation?.primary, "effective");
  assert.ok(evaluation?.tags.includes("convertedToKill"));
  assert.ok((evaluation?.exploitationScore ?? 0) > 0);
});

test("teamflash recovered before reliable contact is harmless", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("ally", 300), damage("enemy", "ally", 1_100)]));
  assert.equal(evaluation?.primary, "harmless_teamflash");
  assert.ok(evaluation?.tags.includes("recoveredBeforeContact"));
});

test("teamflash overlapping damage is harmful without causal wording", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("ally", 3_000), damage("enemy", "ally", 1_100), kill("enemy", "ally", 1_120)]));
  assert.equal(evaluation?.primary, "harmful");
  assert.equal(evaluation?.victimImpacts[0]?.affectedAtContact, true);
  assert.ok(!JSON.stringify(evaluation).includes("caused"));
});

test("friendly action after enemy flash end is mistimed", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 600), damage("ally", "enemy", 1_100)]));
  assert.equal(evaluation?.primary, "mistimed");
  assert.ok(evaluation?.tags.includes("contactAfterEffect"));
});

test("enemy affected without verified conversion is unconverted", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 2_000)]));
  assert.equal(evaluation?.primary, "unconverted");
  assert.ok(evaluation?.tags.includes("noVerifiedConversion"));
});

test("self flash remains explicit and does not become enemy impact", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("thrower", 800)]));
  assert.equal(evaluation?.victimImpacts[0]?.relation, "self");
  assert.ok(evaluation?.tags.includes("selfFlash"));
  assert.equal(evaluation?.enemyImpactScore, 0);
});

test("one projectile aggregates multiple victims", () => {
  const evaluations = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 3_000), flashed("enemy2", 1_500), flashed("ally", 200)]));
  assert.equal(evaluations.length, 1);
  assert.equal(evaluations[0]?.victimImpacts.length, 3);
});

test("missing projectile fallback is deterministic and lowers confidence", () => {
  const round = baseRound([pop(1_000, null), flashed("enemy", 2_000, 1_000, null)]);
  const first = analyzeFlashEffectiveness(round), second = analyzeFlashEffectiveness(round);
  assert.deepEqual(first, second);
  assert.match(first[0]!.flashId, /^flash:fallback:/);
  assert.ok(first[0]!.confidence < 1);
  assert.ok(first[0]!.limitations.some(item => item.includes("projectile ID")));
});

test("different flashes at the same tick are not merged", () => {
  const events: RoundEvent[] = [pop(1_000, null, { x: 10, y: 10, z: 0 }), pop(1_000, null, { x: 100, y: 100, z: 0 })];
  const evaluations = analyzeFlashEffectiveness(baseRound(events));
  assert.equal(evaluations.length, 2);
  assert.notEqual(evaluations[0]?.flashId, evaluations[1]?.flashId);
});

test("duration is preserved while missing maxAlpha does not prevent analysis", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 1_234)]));
  assert.equal(evaluation?.victimImpacts[0]?.durationMs, 1_234);
  assert.equal(evaluation?.victimImpacts[0]?.maxAlpha, undefined);
  assert.ok(evaluation?.limitations.some(item => item.includes("flashMaxAlpha")));
});

test("unknown thrower and team produce uncertain evidence instead of crashing", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([flashed("enemy", 2_000, 1_000, null, null)]));
  assert.equal(evaluation?.primary, "uncertain");
  assert.equal(evaluation?.victimImpacts[0]?.relation, "unknown");
});

test("old or absent sampled state reduces confidence through limitations", () => {
  const fresh = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 2_000)]))[0]!;
  const staleRound = baseRound([pop(), flashed("enemy", 2_000)], { states: [{ tick: 900, demoFrame: 900, demoTimeMs: 13_500, playerId: "enemy", position: { x: 0, y: 0 }, health: 100, alive: true }] });
  const stale = analyzeFlashEffectiveness(staleRound)[0]!;
  assert.ok(stale.victimImpacts[0]!.limitations.some(item => item.includes("old")));
  assert.ok(stale.confidence <= fresh.confidence);
});

test("engine spotted is medium engine evidence and never labeled LOS", () => {
  const round = baseRound([pop(), flashed("enemy", 2_000)], { engineSpottedTransitions: [{ tick: 1_020, demoFrame: 1_020, demoTimeMs: 15_300, eventId: "engine-spotted:test", roundNumber: 1, spottedPlayerId: "enemy", previousSpotterIds: [], currentSpotterIds: ["ally"], addedSpotterIds: ["ally"], removedSpotterIds: [], rawCallbackCount: 1, source: "player_spotters_changed", evidenceKind: "engine_spotted_radar", confidence: 1, unavailableContext: ["field_of_view"] }] });
  const [evaluation] = analyzeFlashEffectiveness(round);
  const spotted = evaluation?.evidence.find(item => item.evidenceType === "engine_spotted");
  assert.equal(spotted?.reliability, "medium");
  assert.ok(!JSON.stringify(evaluation).toLowerCase().includes("lineofsight"));
});

test("every evidence ID resolves to evidence included in the evaluation", () => {
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 3_000), damage("ally", "enemy", 1_100)]));
  const ids = new Set(evaluation?.evidence.map(item => item.id));
  for (const id of evaluation?.evidenceIds ?? []) assert.ok(ids.has(id), id);
  for (const impact of evaluation?.victimImpacts ?? []) for (const id of impact.evidenceIds) assert.ok(ids.has(id), id);
});

test("partial rounds are uncertain and result_only rounds retain a limitation", () => {
  const partial = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 3_000), damage("ally", "enemy", 1_100)], { status: "partial", complete: false }))[0]!;
  assert.equal(partial.primary, "uncertain");
  const resultOnly = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 3_000)], { status: "result_only", complete: false }))[0]!;
  assert.ok(resultOnly.limitations.some(item => item.includes("result_only")));
});

test("standalone weapon fire stays low reliability and lowers confidence", () => {
  const fire: RoundEvent = { type: "weapon_fire", tick: 1_050, demoFrame: 1_050, demoTimeMs: 15_750, playerId: "enemy", weapon: "AK-47" };
  const [evaluation] = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 2_000), fire]));
  assert.equal(evaluation?.evidence.find(item => item.evidenceType === "weapon_fire")?.reliability, "low");
  assert.ok(evaluation?.limitations.some(item => item.includes("standalone weapon fire")));
});

test("round scene feature separates raw impact aggregates and analyzer labels", () => {
  const evaluations = analyzeFlashEffectiveness(baseRound([pop(), flashed("enemy", 3_000), flashed("ally", 500), damage("ally", "enemy", 1_100)]));
  const feature = buildRoundSceneFeatureV1(evaluations);
  assert.equal(feature.featureVersion, "round-scene-v1");
  assert.equal(feature.analyzerVersion, "flash-effectiveness-v1");
  assert.equal(feature.enemyFlashImpactMs, 3_000);
  assert.equal(feature.teammateFlashImpactMs, 500);
  assert.equal(feature.effectiveFlashCount, 1);
});

test("round finding ranking returns at most one primary and two secondary items", () => {
  const finding = (code: string, severity: Finding["severity"]): Finding => ({ code, severity, title: code, summary: code, evidence: [] });
  const ranked = rankRoundFindings([finding("LOW", "low"), finding("HIGH_B", "high"), finding("MED", "medium"), finding("HIGH_A", "high")]);
  assert.deepEqual(ranked.map(item => item.code), ["HIGH_A", "HIGH_B", "MED"]);
  assert.equal(ranked.length, 3);
  const set = rankRoundFindingSet(ranked);
  assert.equal(set.primary?.code, "HIGH_A");
  assert.equal(set.secondary.length, 2);
});

test("analyze_round returns tradeability, flash evaluations, and scene features", async () => {
  const round = baseRound([pop(), flashed("enemy", 3_000), damage("ally", "enemy", 1_100)]);
  const match = { schemaVersion: "tactical-fps-canonical/1.0" as const, id: "match", sourceDemoSha256: "hash", game: "cs2" as const, mapId: "de_mirage", mapIdSource: "argument" as const, rounds: [round], parseQuality: {} as never, capabilities: { engineSpotted: { status: "available" as const, precision: "per-frame" as const, source: "demoinfocs:IsSpottedBy" as const } } };
  const result = await analyzeRoundTool.execute({ roundNumber: 1 }, { match });
  assert.equal(result.flashEvaluations[0]?.primary, "effective");
  assert.equal(result.roundSceneFeature.flashCount, 1);
  assert.ok("secondary" in result.findingRanking);
});
