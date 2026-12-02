/** One JSON request on stdin, one versioned JSON response on stdout. */
import { readFile } from "node:fs/promises";
import { foundationalTools } from "./tools.ts";
import type { MatchData } from "../domain/model.ts";

try {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const request = JSON.parse(raw);
  if (request.version !== 1) throw new Error("Unsupported bridge protocol.");
  let result: unknown;
  if (request.operation === "definitions") {
    result = foundationalTools.map(tool => tool.modelDefinition);
  } else if (request.operation === "invoke") {
    const tool = foundationalTools.find(tool => tool.name === request.name);
    if (!tool) {
      result = { status: "error", error: { code: "UNKNOWN_TOOL", message: "Unknown tool." } };
    } else {
      const match = JSON.parse(await readFile(request.matchPath, "utf8")) as MatchData;
      if (match.schemaVersion !== "tactical-fps-canonical/1.0" || !Array.isArray(match.rounds)) {
        throw new Error("Invalid canonical match.");
      }
      result = await tool.invoke(request.arguments, { match });
    }
  } else throw new Error("Unknown operation.");
  console.log(JSON.stringify({ version: 1, result }));
} catch {
  console.log(JSON.stringify({ version: 1, error: { code: "BRIDGE_ERROR", message: "Invalid request or unavailable match data." } }));
  process.exitCode = 1;
}
