import type { MapMetadata, RadarPosition } from "./model.ts";
import type { Vec2, Vec3 } from "../domain/model.ts";

export function validateMapMetadata(metadata: MapMetadata): void {
  if (!metadata.mapId || metadata.mapId === "unknown") throw new Error("map metadata mapId must be known");
  if (!Number.isFinite(metadata.scale) || metadata.scale <= 0) throw new Error("map metadata scale must be a finite positive number");
  if (![metadata.posX, metadata.posY, metadata.radarWidth, metadata.radarHeight].every(Number.isFinite)) {
    throw new Error("map metadata coordinates and dimensions must be finite numbers");
  }
  if (metadata.radarWidth <= 0 || metadata.radarHeight <= 0) throw new Error("radar dimensions must be positive");
  if (!Number.isFinite(metadata.rotate)) throw new Error("map metadata rotate must be finite");
  if (metadata.rotate !== 0) throw new Error(`unsupported map rotation: ${metadata.rotate}`);
  if (!metadata.source || !metadata.attribution) throw new Error("map metadata source and attribution are required");
}

export function worldToRadar(world: Vec2 | Vec3, metadata: MapMetadata): RadarPosition {
  validateMapMetadata(metadata);
  const x = (world.x - metadata.posX) / metadata.scale;
  const y = (metadata.posY - world.y) / metadata.scale;
  return {
    x,
    y,
    level: metadata.lowerLevelMaxUnits !== null && "z" in world && world.z <= metadata.lowerLevelMaxUnits ? "lower" : "upper",
    outOfBounds: x < 0 || y < 0 || x > metadata.radarWidth || y > metadata.radarHeight,
  };
}

export function radarToWorld(radar: Vec2, metadata: MapMetadata): Vec2 {
  validateMapMetadata(metadata);
  if (!Number.isFinite(radar.x) || !Number.isFinite(radar.y)) throw new Error("radar coordinates must be finite numbers");
  return {
    x: radar.x * metadata.scale + metadata.posX,
    y: metadata.posY - radar.y * metadata.scale,
  };
}
