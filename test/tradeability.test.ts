import assert from "node:assert/strict";
import test from "node:test";
import { analyzeFirstDeathTradeability, assessFirstDeathDistance } from "../src/analysis/tradeability.ts";
import type { RoundData } from "../src/domain/model.ts";

function roundWithTeammateAt(x: number): RoundData {
  return {
    number: 1,
    tickRate: 64,
    startTick: 0,
    startDemoFrame: 0,
    startDemoTimeMs: 0,
    freezeEndTick: 100,
    freezeEndDemoFrame: 100,
    freezeEndDemoTimeMs: 1_562,
    resultTick: 1_900,
    resultDemoFrame: 1_900,
    resultDemoTimeMs: 29_687,
    officialEndTick: 2_000,
    officialEndDemoFrame: 2_000,
    officialEndDemoTimeMs: 31_250,
    endTick: 2_000,
    status: "official",
    complete: true,
    winnerTeamId: "ct",
    players: [
      { id: "entry", name: "Entry", teamId: "t" },
      { id: "trader", name: "Trader", teamId: "t" },
      { id: "defender", name: "Defender", teamId: "ct" },
    ],
    states: [
      { tick: 640, demoFrame: 640, demoTimeMs: 10_000, playerId: "entry", position: { x: 0, y: 0 }, health: 0, alive: false },
      { tick: 640, demoFrame: 640, demoTimeMs: 10_000, playerId: "trader", position: { x, y: 0 }, health: 100, alive: true },
    ],
    events: [{
      type: "elimination",
      tick: 640,
      demoFrame: 640,
      demoTimeMs: 10_000,
      attackerId: "defender",
      victimId: "entry",
      position: { x: 0, y: 0 },
    }],
    engineSpottedTransitions: [],
  };
}

test("reports an untradeable first death with evidence", () => {
  const findings = analyzeFirstDeathTradeability(roundWithTeammateAt(1_200));

  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, "FIRST_DEATH_NOT_TRADEABLE");
  assert.equal(findings[0].evidence[0].value, 1_200);
});

test("does not report a first death inside trade range", () => {
  const findings = analyzeFirstDeathTradeability(roundWithTeammateAt(600));

  assert.deepEqual(findings, []);
});

test("distance assessment distinguishes threshold boundary and keeps sampled evidence", () => {
  for (const [x, expected] of [[900, "within_distance_threshold"], [901, "outside_distance_threshold"]] as const) {
    const result = assessFirstDeathDistance(roundWithTeammateAt(x));
    assert.equal(result.assessment, expected);
    assert.equal(result.teammates[0].distanceXY, x);
    assert.equal(result.teammates[0].stateAgeTicks, 0);
    assert.equal(result.shootingOpportunity, "unknown");
  }
});

test("missing, stale, future and invalid samples never become a clean negative assessment", () => {
  for (const mode of ["missing", "stale", "future", "invalid"] as const) {
    const round = roundWithTeammateAt(1200);
    if (mode === "missing") round.states.pop();
    if (mode === "stale") round.states[1].tick = 600;
    if (mode === "future") round.states[1].demoFrame = 641;
    if (mode === "invalid") round.states[1].position.x = NaN;
    const result = assessFirstDeathDistance(round);
    assert.equal(result.assessment, "insufficient_data");
    assert.ok(result.missingDistanceEvidence.length);
    assert.equal(result.teammates[0].distanceXY, undefined);
  }
});

test("no event, unknown roster and no alive teammate remain distinct", () => {
  const round = roundWithTeammateAt(600);
  round.states[1].alive = false;
  assert.ok(assessFirstDeathDistance(round).missingDistanceEvidence.includes("no_alive_teammate_observed_in_samples"));
  round.players = [];
  assert.ok(assessFirstDeathDistance(round).missingDistanceEvidence.includes("victim_team_unavailable"));
  round.events = [];
  assert.equal(assessFirstDeathDistance(round).assessment, "no_death_recorded");
});

test("an observed nearby teammate does not hide another missing teammate", () => {
  const round = roundWithTeammateAt(600);
  round.players.push({ id: "missing", name: "Missing", teamId: "t" });
  const result = assessFirstDeathDistance(round);
  assert.equal(result.assessment, "insufficient_data");
  assert.equal(result.teammates[0].distanceXY, 600);
});
