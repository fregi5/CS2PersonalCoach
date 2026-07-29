import assert from "node:assert/strict";
import test from "node:test";
import { analyzeFirstDeathTradeability } from "../src/analysis/tradeability.ts";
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
