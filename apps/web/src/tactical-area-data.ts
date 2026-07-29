import type { TacticalArea } from "../../../packages/replay-core/src/index.ts";
import type { MapMetadata } from "../../../packages/replay-types/src/index.ts";
import type { TacticalGraph } from "../../../src/information/model.ts";
import rawCallouts from "../../../maps/mirage/de_mirage_callouts_v0.2.json";
import rawMetadata from "../../../maps/mirage/de_mirage.json";
import rawConnections from "../../../maps/mirage/de_mirage_connections_v0.json";

interface RawCallout {
  id: string;
  name: string;
  cn?: string;
  parent?: string | null;
  polygon: number[][];
  z_range?: { min?: number; max?: number };
  priority?: number;
}

interface RawCalloutDocument {
  map: string;
  version: string;
  coordinate_system: { type: string; width: number; height: number };
  callouts: RawCallout[];
}

export interface TacticalAreaDataset {
  mapId: string;
  version: string;
  sourcePath: string;
  sourceCoordinateSystem: "radar";
  mapMetadata: MapMetadata;
  areas: TacticalArea[];
  tacticalGraph: TacticalGraph;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be a finite number`);
  return value;
}

export function parseRadarTacticalAreas(raw: RawCalloutDocument, metadata: MapMetadata): TacticalAreaDataset {
  if (raw.map !== metadata.mapId) throw new Error(`callout map ${raw.map} does not match metadata ${metadata.mapId}`);
  if (raw.coordinate_system.type !== "radar") throw new Error(`unsupported callout coordinate system ${raw.coordinate_system.type}`);
  if (raw.coordinate_system.width !== metadata.radarWidth || raw.coordinate_system.height !== metadata.radarHeight) {
    throw new Error("callout radar dimensions do not match map metadata");
  }
  const areas = raw.callouts.map((area, areaIndex): TacticalArea => {
    if (!area.id || area.polygon.length < 3) throw new Error(`callout ${areaIndex} requires an id and at least three vertices`);
    const polygon = area.polygon.map((vertex, vertexIndex) => {
      if (!Array.isArray(vertex) || vertex.length < 2) throw new Error(`callout ${area.id} vertex ${vertexIndex} is invalid`);
      const radarX = finite(vertex[0], `${area.id}.polygon[${vertexIndex}].x`);
      const radarY = finite(vertex[1], `${area.id}.polygon[${vertexIndex}].y`);
      return {
        x: radarX * metadata.scale + metadata.posX,
        y: metadata.posY - radarY * metadata.scale,
      };
    });
    const minZ = area.z_range?.min;
    const maxZ = area.z_range?.max;
    if (minZ !== undefined && maxZ !== undefined && minZ > maxZ) throw new Error(`callout ${area.id} has minZ greater than maxZ`);
    return {
      id: area.id,
      name: area.name,
      cn: area.cn ?? area.name,
      ...(area.parent ? { parent: area.parent } : {}),
      polygon,
      ...(minZ === undefined ? {} : { minZ: finite(minZ, `${area.id}.minZ`) }),
      ...(maxZ === undefined ? {} : { maxZ: finite(maxZ, `${area.id}.maxZ`) }),
      priority: area.priority ?? 0,
    };
  });
  return {
    mapId: raw.map,
    version: raw.version,
    sourcePath: "maps/mirage/de_mirage_callouts_v0.2.json",
    sourceCoordinateSystem: "radar",
    mapMetadata: metadata,
    areas,
    tacticalGraph: {
      mapId: raw.map,
      areaIds: areas.map(area => area.id),
      connections: rawConnections.connections as TacticalGraph["connections"],
      source: rawConnections.source,
      status: rawConnections.status as TacticalGraph["status"],
    },
  };
}

export const mirageTacticalAreaDataset = parseRadarTacticalAreas(
  rawCallouts as RawCalloutDocument,
  rawMetadata as MapMetadata,
);
