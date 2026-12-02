import assert from "node:assert/strict";
import test from "node:test";
import fixture from "./fixtures/parsed-match.json" with { type: "json" };
import type { MatchData } from "../src/domain/model.ts";
import { foundationalTools } from "../src/agent/tools.ts";
import { runAgent, ToolRegistry, type AgentModel, type ModelResponse } from "../src/agent/runtime.ts";

const context = { match: fixture as MatchData };
const call = (id: string, name = "get_round_context", args = '{"roundNumber":1}') =>
  ({ id, name, arguments: args });
function scripted(responses: ModelResponse[]): AgentModel {
  return { async complete() { const next = responses.shift(); if (!next) throw new Error("Script exhausted"); return next; } };
}
const registry = () => new ToolRegistry(foundationalTools);

test("multi-tool loop returns correlated results to model without raw match", async () => {
  let turn = 0;
  const result = await runAgent({
    question: "第 1 回合首杀发生在何时？", context, registry: registry(),
    model: { async complete(request) {
      assert.ok(!JSON.stringify(request).includes('"states":'));
      if (turn++ === 0) return { content: "", toolCalls: [call("a"), call("b", "get_event_timeline")] };
      const outputs = request.messages.filter(m => m.role === "tool");
      assert.deepEqual(outputs.map(m => m.toolCallId), ["a", "b"]);
      assert.equal(JSON.parse(outputs[0].content).result.firstEliminationTick, 3220);
      return { content: "第 1 回合，tick 3220 首杀。依据 round:1:first-elimination。", toolCalls: [] };
    } },
  });
  assert.equal(result.stopReason, "completed");
  assert.equal(result.modelCalls, 2);
  assert.equal(result.toolCalls, 2);
});

test("unknown tool, malformed JSON and invalid schema can be corrected next turn", async () => {
  const result = await runAgent({
    question: "test", context, registry: registry(),
    model: scripted([
      { content: "", toolCalls: [call("a", "missing"), call("b", "get_round_context", "{"), call("c", "get_round_context", '{"roundNumber":0}')] },
      { content: "", toolCalls: [call("d")] },
      { content: "done", toolCalls: [] },
    ]),
  });
  assert.equal(result.stopReason, "completed");
  const outputs = result.messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content));
  assert.deepEqual(outputs.slice(0, 3).map(o => o.error.code), ["UNKNOWN_TOOL", "INVALID_ARGUMENTS", "INVALID_ARGUMENTS"]);
  assert.equal(outputs[3].status, "success");
});

test("budget exhaustion resolves every call in a batch without extra execution", async () => {
  const result = await runAgent({
    question: "test", context, registry: registry(), maxToolCalls: 1,
    model: scripted([{ content: "", toolCalls: [call("a"), call("b")] }]),
  });
  assert.equal(result.stopReason, "budget_exhausted");
  assert.equal(result.toolCalls, 1);
  assert.equal(result.messages.filter(m => m.role === "tool").length, 2);
});

test("repeated calls are cached and model-call budget bounds loops", async () => {
  let executions = 0;
  const tool = foundationalTools[0];
  const result = await runAgent({
    question: "test", context, maxModelCalls: 2,
    registry: new ToolRegistry([{ ...tool, async invoke(input, ctx) { executions++; return tool.invoke(input, ctx); } }]),
    model: scripted([{ content: "", toolCalls: [call("a")] }, { content: "", toolCalls: [call("b")] }]),
  });
  assert.equal(result.stopReason, "budget_exhausted");
  assert.equal(executions, 1);
});

test("duplicate call IDs and provider failure terminate explicitly", async () => {
  for (const [model, expected] of [
    [scripted([{ content: "", toolCalls: [call("a"), call("a")] }]), "invalid_response"],
    [scripted([]), "model_error"],
  ] as const) {
    const result = await runAgent({ question: "test", context, registry: registry(), model });
    assert.equal(result.stopReason, expected);
  }
  assert.throws(() => new ToolRegistry([foundationalTools[0], foundationalTools[0]]), /Duplicate/);
});
