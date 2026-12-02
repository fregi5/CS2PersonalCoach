import type { AgentToolContext, ModelFunctionToolDefinition, ToolEvidence } from "./tool-contract.ts";

export interface ToolCall { id: string; name: string; arguments: string }
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; toolCalls: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };
export interface ModelResponse { content: string; toolCalls: ToolCall[] }
export interface AgentModel {
  complete(request: { messages: Message[]; tools: ModelFunctionToolDefinition[] }): Promise<ModelResponse>;
}
export interface RegisteredTool {
  name: string;
  modelDefinition: ModelFunctionToolDefinition;
  invoke(input: unknown, context: AgentToolContext): Promise<ToolEvidence>;
}

export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();
  constructor(tools: readonly RegisteredTool[]) {
    for (const tool of tools) {
      if (this.tools.has(tool.name)) throw new Error(`Duplicate tool: ${tool.name}`);
      this.tools.set(tool.name, tool);
    }
  }
  definitions(): ModelFunctionToolDefinition[] {
    return structuredClone([...this.tools.values()].map(tool => tool.modelDefinition));
  }
  async dispatch(call: ToolCall, context: AgentToolContext): Promise<unknown> {
    const tool = this.tools.get(call.name);
    if (!tool) return failure("UNKNOWN_TOOL", `Unknown tool: ${call.name}`);
    let input: unknown;
    try { input = JSON.parse(call.arguments); }
    catch { return failure("INVALID_ARGUMENTS", "Tool arguments must be valid JSON."); }
    try { return await tool.invoke(input, context); }
    catch { return failure("EXECUTION_ERROR", "Tool execution failed."); }
  }
}

function failure(code: string, message: string) {
  return { status: "error", error: { code, message } };
}

export interface AgentResult {
  stopReason: "completed" | "budget_exhausted" | "model_error" | "invalid_response";
  answer?: string;
  messages: Message[];
  modelCalls: number;
  toolCalls: number;
  error?: string;
}

const instructions = [
  "You analyze CS2 demos using only tool evidence for match facts.",
  "Query relevant tools before making match claims. Cite round, tick and evidence IDs.",
  "Engine spotted is not actual visibility. Distance alone does not prove tradeability.",
  "An empty finding list does not prove absence of problems. Respect limitations and missing data.",
  "Do not invent communications, intent or causal claims. State uncertainty when evidence is insufficient.",
].join("\n");

/** Model-neutral loop. The canonical match stays in the local tool context. */
export async function runAgent(options: {
  question: string;
  context: AgentToolContext;
  registry: ToolRegistry;
  model: AgentModel;
  maxModelCalls?: number;
  maxToolCalls?: number;
}): Promise<AgentResult> {
  const maxModelCalls = options.maxModelCalls ?? 8;
  const maxToolCalls = options.maxToolCalls ?? 12;
  for (const value of [maxModelCalls, maxToolCalls]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error("Budgets must be positive safe integers.");
  }
  const messages: Message[] = [
    { role: "system", content: instructions },
    { role: "user", content: options.question },
  ];
  let modelCalls = 0, toolCalls = 0;
  const ids = new Set<string>();
  const cache = new Map<string, string>();
  const finish = (stopReason: AgentResult["stopReason"], answer?: string, error?: string): AgentResult =>
    ({ stopReason, answer, messages, modelCalls, toolCalls, error });

  while (modelCalls < maxModelCalls) {
    let response: ModelResponse;
    try {
      modelCalls++;
      response = await options.model.complete({ messages: structuredClone(messages), tools: options.registry.definitions() });
    } catch {
      return finish("model_error", undefined, "Model request failed.");
    }
    if (!response || typeof response.content !== "string" || !Array.isArray(response.toolCalls)) {
      return finish("invalid_response");
    }
    const batchIds = new Set<string>();
    for (const call of response.toolCalls) {
      if (!call || typeof call.id !== "string" || !call.id || ids.has(call.id) || batchIds.has(call.id) ||
          typeof call.name !== "string" || !call.name || typeof call.arguments !== "string") {
        return finish("invalid_response");
      }
      batchIds.add(call.id);
    }
    messages.push({ role: "assistant", content: response.content, toolCalls: structuredClone(response.toolCalls) });
    if (response.toolCalls.length === 0) {
      return response.content.trim() ? finish("completed", response.content) : finish("invalid_response");
    }
    let exhausted = false;
    for (const call of response.toolCalls) {
      ids.add(call.id);
      let content: string;
      if (toolCalls >= maxToolCalls) {
        exhausted = true;
        content = JSON.stringify(failure("BUDGET_EXHAUSTED", "Tool call budget exhausted."));
      } else {
        toolCalls++;
        // Repeated calls reuse their result; every attempt still consumes budget.
        const key = call.name + ":" + canonicalArguments(call.arguments);
        content = cache.get(key) ?? JSON.stringify(await options.registry.dispatch(call, options.context));
        cache.set(key, content);
      }
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content });
    }
    if (exhausted) return finish("budget_exhausted");
  }
  return finish("budget_exhausted");
}

function canonicalArguments(raw: string): string {
  function sorted(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sorted);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]));
    }
    return value;
  }
  try { return JSON.stringify(sorted(JSON.parse(raw))); } catch { return raw; }
}
