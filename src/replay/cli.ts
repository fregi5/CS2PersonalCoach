import { resolve } from "node:path";
import { buildReplayBundle, type BuildOptions } from "./builder.ts";

function usage(): never {
  throw new Error("usage: npm run build:replay -- --input <match.json> --output <directory> --map-data <map.json> [--radar-image <radar.png>] [--pretty]");
}

function parseArgs(args: string[]): BuildOptions {
  const values = new Map<string, string>(); let pretty = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]; if (arg === "--pretty") { pretty = true; continue; }
    if (!arg.startsWith("--") || index + 1 >= args.length) usage(); values.set(arg, args[++index]);
  }
  const input = values.get("--input"), output = values.get("--output"), mapData = values.get("--map-data");
  if (!input || !output || !mapData) usage();
  return { input: resolve(input), output: resolve(output), mapData: resolve(mapData), radarImage: values.get("--radar-image") ? resolve(values.get("--radar-image")!) : undefined, pretty };
}

try {
  const options = parseArgs(process.argv.slice(2)); const result = await buildReplayBundle(options);
  console.log(JSON.stringify({ output: options.output, rounds: (result.manifest.rounds as unknown[]).length, sizeReport: result.sizeReport }));
} catch (error) { console.error(`error: ${(error as Error).message}`); process.exitCode = 1; }
