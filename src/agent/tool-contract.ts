import type { MatchData } from "../domain/model.ts";

export type ToolStatus = "success" | "insufficient_data" | "unavailable" | "error";

export interface ToolEvidenceReference {
  id: string;
  roundNumber: number;
  tick?: number;
  demoTimeMs?: number;
  playerIds?: string[];
  area?: string;
  description: string;
}

export interface ToolEvidence<TResult = unknown> {
  tool: string;
  status: ToolStatus;
  result?: TResult;
  evidence: ToolEvidenceReference[];
  confidence?: number;
  limitations: string[];
  dataVersion: string;
  toolVersion: string;
  error?: {
    code: "INVALID_ARGUMENTS" | "EXECUTION_ERROR";
    message: string;
  };
}

export interface AgentToolContext {
  match: MatchData;
}

export type JsonSchema = {
  type: "object";
  properties: Record<string, JsonSchemaProperty>;
  required?: string[];
  additionalProperties: boolean;
};

export type JsonSchemaProperty =
  | { type: "integer" | "number"; description?: string; minimum?: number; maximum?: number }
  | { type: "string"; description?: string; enum?: readonly string[] }
  | { type: "boolean"; description?: string }
  | { type: "array"; description?: string; items: JsonSchemaProperty; minItems?: number; maxItems?: number };

export interface ModelFunctionToolDefinition {
  type: "function";
  name: string;
  description: string;
  parameters: JsonSchema;
  strict: true;
}

export interface ToolExecution<TResult> {
  status?: Exclude<ToolStatus, "error">;
  result?: TResult;
  evidence?: ToolEvidenceReference[];
  confidence?: number;
  limitations?: string[];
}

export interface AgentTool<TInput, TResult> {
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly inputSchema: JsonSchema;
  readonly modelDefinition: ModelFunctionToolDefinition;
  execute(input: TInput, context: AgentToolContext): Promise<TResult>;
  invoke(input: unknown, context: AgentToolContext): Promise<ToolEvidence<TResult>>;
}

export function matchDataVersion(match: MatchData): string {
  const parser = match.parserVersion ?? "parser-version-unavailable";
  return `${match.schemaVersion}:${parser}:${match.id}`;
}
