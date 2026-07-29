import { readFile } from "node:fs/promises";
import { resolveTacticalArea, type TacticalArea } from "../packages/replay-core/src/tactical-area.ts";
import type { MapMetadata, Vec3 } from "../packages/replay-types/src/index.ts";

interface PolygonSource {
  map: string;
  coordinate_system: { type: string; width: number; height: number };
  callouts: Array<{
    id: string;
    name: string;
    cn: string;
    polygon: [number, number][];
    z_range?: { min?: number; max?: number };
    priority?: number;
  }>;
}

interface ReplayRound {
  frames: Array<{ players: Array<{ alive: boolean; world: Vec3 }> }>;
}

const [bundlePath, polygonPath, metadataPath] = process.argv.slice(2);
if (!bundlePath || !polygonPath || !metadataPath) {
  throw new Error("usage: audit-tactical-areas <bundle-dir> <polygon.json> <map-metadata.json>");
}

const [manifest, source, metadata] = await Promise.all([
  readJson<{ mapId: string; rounds: Array<{ file: string }> }>(`${bundlePath}/manifest.json`),
  readJson<PolygonSource>(polygonPath),
  readJson<MapMetadata>(metadataPath),
]);
if (manifest.mapId !== source.map || source.coordinate_system.type !== "radar") {
  throw new Error(`map/coordinate mismatch: bundle=${manifest.mapId}, polygon=${source.map}/${source.coordinate_system.type}`);
}

const areas: TacticalArea[] = source.callouts
  .filter((area) => area.polygon.length >= 3)
  .map((area) => ({
    id: area.id,
    name: area.name,
    cn: area.cn,
    polygon: area.polygon.map(([x, y]) => ({
      x: x * metadata.scale + metadata.posX,
      y: metadata.posY - y * metadata.scale,
    })),
    minZ: area.z_range?.min,
    maxZ: area.z_range?.max,
    priority: area.priority ?? 0,
  }));

let stateCount = 0;
let matched = 0;
let unmatched = 0;
let ambiguous = 0;
let xyWithoutZ = 0;
const overlapPairs = new Map<string, number>();
for (const roundEntry of manifest.rounds) {
  const round = await readJson<ReplayRound>(`${bundlePath}/${roundEntry.file}`);
  for (const frame of round.frames) {
    for (const player of frame.players) {
      if (!player.alive) continue;
      stateCount += 1;
      const resolution = resolveTacticalArea(player.world, areas);
      if (resolution.status === "matched") matched += 1;
      if (resolution.status === "unmatched") unmatched += 1;
      if (resolution.status === "ambiguous") ambiguous += 1;
      if (resolution.status === "unmatched" && resolution.xyCandidateAreas.length > 0) xyWithoutZ += 1;
      if (resolution.candidateAreas.length > 1) {
        const key = resolution.candidateAreas.map((area) => area.id).sort().join(" + ");
        overlapPairs.set(key, (overlapPairs.get(key) ?? 0) + 1);
      }
    }
  }
}

const result = {
  mapId: manifest.mapId,
  polygonAreaCount: areas.length,
  aliveStateCount: stateCount,
  matched,
  unmatched,
  ambiguous,
  xyMatchedButZRejected: xyWithoutZ,
  coveragePercent: Number(((matched / stateCount) * 100).toFixed(2)),
  overlaps: [...overlapPairs.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([areas, states]) => ({ areas, states })),
};
console.log(JSON.stringify(result, null, 2));

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}
