import {
  matchDataVersion,
  type AgentTool,
  type AgentToolContext,
  type JsonSchema,
  type JsonSchemaProperty,
  type ToolEvidence,
  type ToolExecution,
} from "./tool-contract.ts";

export interface ToolFactoryDefinition<TInput, TResult> {
  name: string;
  description: string;
  version: string;
  inputSchema: JsonSchema;
  handler(input: TInput, context: AgentToolContext): Promise<ToolExecution<TResult>> | ToolExecution<TResult>;
}

export class ToolInputValidationError extends Error {
  readonly code = "INVALID_ARGUMENTS" as const;

  constructor(message: string) {
    super(message);
    this.name = "ToolInputValidationError";
  }
}

export function createTool<TInput, TResult>(definition: ToolFactoryDefinition<TInput, TResult>): AgentTool<TInput, TResult> {
  const modelDefinition = Object.freeze({
    type: "function" as const,
    name: definition.name,
    description: definition.description,
    parameters: definition.inputSchema,
    strict: true as const,
  });

  async function run(input: unknown, context: AgentToolContext): Promise<ToolExecution<TResult>> {
    assertSchema(input, definition.inputSchema, "arguments");
    return definition.handler(input as TInput, context);
  }

  return Object.freeze({
    name: definition.name,
    description: definition.description,
    version: definition.version,
    inputSchema: definition.inputSchema,
    modelDefinition,
    async execute(input: TInput, context: AgentToolContext): Promise<TResult> {
      const execution = await run(input, context);
      if (execution.status && execution.status !== "success") {
        throw new Error(`${definition.name} returned ${execution.status}.`);
      }
      return execution.result as TResult;
    },
    async invoke(input: unknown, context: AgentToolContext): Promise<ToolEvidence<TResult>> {
      const base = {
        tool: definition.name,
        evidence: [],
        limitations: [],
        dataVersion: matchDataVersion(context.match),
        toolVersion: definition.version,
      };
      try {
        const execution = await run(input, context);
        return {
          ...base,
          status: execution.status ?? "success",
          result: execution.result,
          evidence: execution.evidence ?? [],
          confidence: execution.confidence,
          limitations: execution.limitations ?? [],
        };
      } catch (error) {
        const invalid = error instanceof ToolInputValidationError;
        return {
          ...base,
          status: "error",
          error: {
            code: invalid ? "INVALID_ARGUMENTS" : "EXECUTION_ERROR",
            message: error instanceof Error ? error.message : "Unknown tool execution error.",
          },
        };
      }
    },
  });
}

function assertSchema(value: unknown, schema: JsonSchema, path: string): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new ToolInputValidationError(`${path} must be an object.`);
  const required = new Set(schema.required ?? []);
  for (const key of required) {
    if (!(key in value)) throw new ToolInputValidationError(`${path}.${key} is required.`);
  }
  if (!schema.additionalProperties) {
    for (const key of Object.keys(value)) {
      if (!(key in schema.properties)) throw new ToolInputValidationError(`${path}.${key} is not allowed.`);
    }
  }
  for (const [key, property] of Object.entries(schema.properties)) {
    if (key in value) assertProperty(value[key], property, `${path}.${key}`);
  }
}

function assertProperty(value: unknown, schema: JsonSchemaProperty, path: string): void {
  if (schema.type === "array") {
    if (!Array.isArray(value)) throw new ToolInputValidationError(`${path} must be an array.`);
    if (schema.minItems !== undefined && value.length < schema.minItems) throw new ToolInputValidationError(`${path} must contain at least ${schema.minItems} items.`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) throw new ToolInputValidationError(`${path} must contain at most ${schema.maxItems} items.`);
    value.forEach((item, index) => assertProperty(item, schema.items, `${path}[${index}]`));
    return;
  }
  if (schema.type === "integer") {
    if (!Number.isInteger(value)) throw new ToolInputValidationError(`${path} must be an integer.`);
  } else if (schema.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new ToolInputValidationError(`${path} must be a finite number.`);
  } else if (typeof value !== schema.type) {
    throw new ToolInputValidationError(`${path} must be a ${schema.type}.`);
  }
  if ((schema.type === "integer" || schema.type === "number") && typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) throw new ToolInputValidationError(`${path} must be >= ${schema.minimum}.`);
    if (schema.maximum !== undefined && value > schema.maximum) throw new ToolInputValidationError(`${path} must be <= ${schema.maximum}.`);
  }
  if (schema.type === "string" && schema.enum && !schema.enum.includes(value as string)) {
    throw new ToolInputValidationError(`${path} must be one of: ${schema.enum.join(", ")}.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
