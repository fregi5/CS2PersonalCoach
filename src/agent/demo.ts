import { readFile } from "node:fs/promises";
import type { MatchData } from "../domain/model.ts";
import { foundationalTools } from "./tools.ts";
import { runAgent, ToolRegistry, type AgentModel } from "./runtime.ts";

// Scripted model: verifies orchestration, not real LLM reasoning.
const match = JSON.parse(await readFile(new URL("../../test/fixtures/parsed-match.json", import.meta.url), "utf8")) as MatchData;
const model: AgentModel = {
  async complete({ messages }) {
    const observations = messages.filter(message => message.role === "tool");
    if (!observations.length) return {
      content: "",
      toolCalls: [
        { id: "context-1", name: "get_round_context", arguments: '{"roundNumber":1}' },
        { id: "timeline-1", name: "get_event_timeline", arguments: '{"roundNumber":1,"eventTypes":["elimination"]}' },
      ],
    };
    const context = JSON.parse(observations[0].content);
    return {
      content: `模拟模型演示：第 1 回合首杀 tick 为 ${context.result.firstEliminationTick}，证据 round:1:first-elimination。`,
      toolCalls: [],
    };
  },
};
const result = await runAgent({
  question: "第 1 回合首杀发生在何时？",
  context: { match },
  registry: new ToolRegistry(foundationalTools),
  model,
});
console.log(JSON.stringify({ mode: "scripted-demo", ...result }, null, 2));
