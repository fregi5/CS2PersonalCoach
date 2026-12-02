import assert from "node:assert/strict";
import test from "node:test";
import fixture from "./fixtures/parsed-match.json" with { type: "json" };
import {
  analyzeTradeabilityTool,
  createTool,
  foundationalTools,
  getEventTimelineTool,
  getRoundContextTool,
} from "../src/agent/tools.ts";
import type { MatchData } from "../src/domain/model.ts";

const match = fixture as MatchData;
const context = { match };

test("tool factory creates a strict model definition from the same schema", () => {
  assert.deepEqual(getRoundContextTool.modelDefinition, {
    type: "function",
    name: "get_round_context",
    description: getRoundContextTool.description,
    parameters: getRoundContextTool.inputSchema,
    strict: true,
  });
  assert.equal(foundationalTools.length, 6);
  assert.deepEqual(foundationalTools.map(tool => tool.name), ["get_round_context", "get_event_timeline", "analyze_tradeability", "get_death_context", "analyze_flash_support", "get_analysis_capabilities"]);
});

test("factory validates unknown input before the handler and returns a traceable error", async () => {
  let called = false;
  const tool = createTool<{ roundNumber: number }, { ok: true }>({
    name: "test_tool",
    description: "Test validation.",
    version: "test-v1",
    inputSchema: {
      type: "object",
      properties: { roundNumber: { type: "integer", minimum: 1 } },
      required: ["roundNumber"],
      additionalProperties: false,
    },
    handler() { called = true; return { result: { ok: true } }; },
  });

  const result = await tool.invoke({ roundNumber: 0, invented: true }, context);
  assert.equal(called, false);
  assert.equal(result.status, "error");
  assert.equal(result.error?.code, "INVALID_ARGUMENTS");
  assert.equal(result.toolVersion, "test-v1");
  assert.match(result.dataVersion, /^tactical-fps-canonical\/1\.0:/);
});

test("get_round_context reports canonical baseline with evidence", async () => {
  const result = await getRoundContextTool.invoke({ roundNumber: 1 }, context);
  assert.equal(result.status, "success");
  assert.equal(result.result?.roundNumber, 1);
  assert.equal(result.result?.status, "official");
  assert.equal(result.result?.eventCounts.utility, 1);
  assert.equal(result.result?.firstEliminationTick, 3220);
  assert.ok(result.evidence.some(item => item.id === "round:1:first-elimination"));
  assert.equal(result.confidence, 1);
});

test("missing round is unavailable rather than an execution error", async () => {
  const result = await getRoundContextTool.invoke({ roundNumber: 999 }, context);
  assert.equal(result.status, "unavailable");
  assert.equal(result.error, undefined);
  assert.match(result.limitations[0] ?? "", /was not found/);
});

test("get_event_timeline applies tick and event type filters without changing clocks", async () => {
  const result = await getEventTimelineTool.invoke({ roundNumber: 1, fromTick: 3200, toTick: 3400, eventTypes: ["elimination"] }, context);
  assert.equal(result.status, "success");
  assert.equal(result.result?.matchedEventCount, 1);
  assert.equal(result.result?.events[0]?.type, "elimination");
  assert.equal(result.result?.events[0]?.tick, 3220);
  assert.equal(result.evidence[0]?.tick, 3220);
});

test("semantic input errors are wrapped as execution errors", async () => {
  const result = await getEventTimelineTool.invoke({ roundNumber: 1, fromTick: 4000, toTick: 3000 }, context);
  assert.equal(result.status, "error");
  assert.equal(result.error?.code, "EXECUTION_ERROR");
  assert.match(result.error?.message ?? "", /fromTick/);
});

test("analyze_tradeability distinguishes missing states from a negative finding", async () => {
  const result = await analyzeTradeabilityTool.invoke({ roundNumber: 1 }, context);
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.result?.assessment, "insufficient_data");
  assert.ok(result.result?.missingDistanceEvidence.length);
  assert.equal(result.confidence, undefined);
  assert.ok(result.limitations.some(item => item.includes("LOS")));
});

test("tradeability v3 observation references resolve and do not imply shooting completeness", async () => {
  const data = structuredClone(match);
  const round = data.rounds[0];
  const death = round.events.find(e => e.type === "elimination")!;
  const state = round.states[0];
  state.tick = death.tick - 7;
  state.demoFrame = death.demoFrame - 6;
  state.demoTimeMs = death.demoTimeMs - 109;
  state.alive = true;
  round.states.push({ ...state, playerId: round.players[1].id, position: { x: state.position.x + 100, y: state.position.y } });
  const output = await analyzeTradeabilityTool.invoke({ roundNumber: 1 }, { match: data });
  assert.equal(output.status, "success");
  assert.deepEqual(output.result?.missingDistanceEvidence, []);
  assert.ok(output.result?.unassessedShootingConditions.includes("line_of_sight"));
  const ids = new Set(output.evidence.map(e => e.id));
  for (const observation of [output.result!.victimState!, ...output.result!.teammates]) {
    assert.equal(observation.stateAgeDemoTimeMs, 109);
    assert.equal(observation.stateAgeTicks, 7);
    assert.ok(ids.has(observation.evidenceId!));
    for (const id of observation.distanceEvidenceIds ?? []) assert.ok(ids.has(id));
  }
  assert.equal(output.result!.teammates[0].distanceEvidenceIds?.length, 2);
});
