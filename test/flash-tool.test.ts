import assert from "node:assert/strict";
import test from "node:test";
import fixture from "./fixtures/parsed-match.json" with { type: "json" };
import type { MatchData, RoundEvent } from "../src/domain/model.ts";
import { analyzeFlashSupportTool, getAnalysisCapabilitiesTool } from "../src/agent/tools.ts";

function setup() {
  const match = structuredClone(fixture) as MatchData;
  const round = match.rounds[0];
  round.players = [{ id: "t", name: "Thrower", teamId: "A" }, { id: "v", name: "Victim", teamId: "B" }];
  const clock = (tick: number) => ({ tick, demoFrame: tick, demoTimeMs: tick * 15 });
  const events = (tick: number, projectileId: string): RoundEvent[] => [
    { ...clock(tick), type: "utility", eventSource: "game_event", throwerId: "t", utilityKind: "Flashbang", phase: "flash_exploded", projectileId, correlationStatus: "linked", position: { x: 0, y: 0, z: 0 } },
    { ...clock(tick), type: "flash", attackerId: "t", victimId: "v", durationMs: 2000, projectileId, correlationStatus: "linked" },
    { ...clock(tick + 10), type: "damage", attackerId: "t", victimId: "v", amount: 20 },
  ];
  round.events = [...events(1500, "one"), ...events(2500, "two")];
  round.engineSpottedTransitions = [];
  return { match };
}

test("flash pagination preserves source indices and all citation references", async () => {
  const context = setup();
  const all = await analyzeFlashSupportTool.invoke({ roundNumber: 1 }, context);
  const first = await analyzeFlashSupportTool.invoke({ roundNumber: 1, limit: 1 }, context);
  const second = await analyzeFlashSupportTool.invoke({ roundNumber: 1, offset: first.result!.nextOffset, limit: 1 }, context);
  assert.equal(all.status, "success");
  assert.equal(first.result!.hasMore, true);
  assert.equal(second.result!.hasMore, false);
  assert.deepEqual([...first.result!.evaluations, ...second.result!.evaluations], all.result!.evaluations);
  const ids = new Set(all.evidence.map(e => e.id));
  assert.equal(ids.size, all.evidence.length);
  for (const evaluation of all.result!.evaluations) {
    for (const id of [...evaluation.evidenceIds, ...evaluation.victimImpacts.flatMap(v => v.evidenceIds)]) assert.ok(ids.has(id), id);
    for (const e of evaluation.evidence) assert.deepEqual(e.source, context.match.rounds[0].events[e.sourceIndex]);
    assert.equal(evaluation.heuristicAssessment.semantics, "uncalibrated_rule_scores_not_probabilities_or_causal_verdicts");
  }
  assert.equal(all.confidence, undefined);
});

test("pop window does not truncate later contact; player filter is explicit", async () => {
  const context = setup();
  const result = await analyzeFlashSupportTool.invoke({ roundNumber: 1, fromTick: 1500, toTick: 1500, playerId: "v" }, context);
  assert.equal(result.result!.matchedFlashCount, 1);
  assert.ok(result.evidence.some(e => e.tick === 1510));
  const absent = await analyzeFlashSupportTool.invoke({ roundNumber: 1, playerId: "unrecorded" }, context);
  assert.equal(absent.status, "insufficient_data");
  assert.equal(absent.result!.observation, "no_matching_flash_recorded");
  assert.ok(absent.limitations.some(s => s.includes("absent records do not prove absent support")));
});

test("missing victims, unknown teams and partial rounds do not produce complete assessments", async () => {
  for (const variant of ["victims", "teams", "partial"]) {
    const context = setup(), round = context.match.rounds[0];
    if (variant === "victims") round.events = round.events.filter(e => e.type !== "flash");
    if (variant === "teams") round.players = [];
    if (variant === "partial") round.status = "partial";
    const result = await analyzeFlashSupportTool.invoke({ roundNumber: 1 }, context);
    assert.equal(result.status, "insufficient_data", variant);
  }
});

test("invalid windows and pagination are validation errors, missing round is unavailable", async () => {
  for (const args of [{ fromTick: 2000, toTick: 1500 }, { limit: 21 }, { offset: -1 }]) {
    const result = await analyzeFlashSupportTool.invoke({ roundNumber: 1, ...args }, setup());
    assert.equal(result.error?.code, "INVALID_ARGUMENTS");
  }
  assert.equal((await analyzeFlashSupportTool.invoke({ roundNumber: 999 }, setup())).status, "unavailable");
});

test("older canonical data without radar collection retains flash facts and explicit missing evidence", async () => {
  const context = setup();
  Reflect.deleteProperty(context.match.rounds[0], "engineSpottedTransitions");
  const result = await analyzeFlashSupportTool.invoke({ roundNumber: 1 }, context);
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.result!.radarRecordsAvailable, false);
  assert.equal(result.result!.matchedFlashCount, 2);
  assert.ok(result.limitations.some(s => s.includes("not zero contacts")));
});

test("runtime capability query never treats distance or unconnected geometry as shooting proof", async () => {
  const result = await getAnalysisCapabilitiesTool.invoke({}, setup());
  assert.equal(result.status, "success");
  assert.equal(result.result!.geometry.productionAvailable, false);
  assert.equal(result.result!.geometry.assetConnectedToAgent, false);
  assert.equal(result.result!.distanceScreening.provesShootingOpportunity, false);
  assert.equal(result.result!.shootingOpportunity.status, "unavailable");
  assert.equal(result.evidence.length, 0);
});

test("radar evidence resolves in its own source collection; fallback retains correlation limits", async () => {
  const context = setup(), round = context.match.rounds[0];
  round.engineSpottedTransitions = [{ tick: 1505, demoFrame: 1505, demoTimeMs: 22575,
    eventId: "spotted", roundNumber: 1, spottedPlayerId: "v", previousSpotterIds: [],
    currentSpotterIds: ["t"], addedSpotterIds: ["t"], removedSpotterIds: [], rawCallbackCount: 1,
    source: "player_spotters_changed", evidenceKind: "engine_spotted_radar", confidence: 1, unavailableContext: ["field_of_view"] }];
  for (const event of round.events) if (event.type === "utility" || event.type === "flash") {
    delete event.projectileId;
    event.correlationStatus = "unlinked";
  }
  const result = await analyzeFlashSupportTool.invoke({ roundNumber: 1 }, context);
  const evaluation = result.result!.evaluations[0];
  const spotted = evaluation.evidence.find(e => e.sourceKind === "engine_spotted_transition")!;
  assert.ok(spotted);
  assert.deepEqual(spotted.source, round.engineSpottedTransitions[0]);
  assert.equal(spotted.reliability, "medium");
  assert.ok(evaluation.limitations.some(s => s.includes("projectile ID")));
  assert.ok(result.limitations.some(s => s.includes("not LOS")));
});

