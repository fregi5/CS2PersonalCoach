export interface ReplayMapConfig {
  mapId: string; displayName: string; radarWidth: number; radarHeight: number; layers: Array<{ id: "upper" | "lower"; displayName: string }>;
  metadataVersion: "1"; provisional: boolean; warnings: string[];
}

const registry = new Map<string, ReplayMapConfig>([["de_mirage", { mapId: "de_mirage", displayName: "Mirage", radarWidth: 1024, radarHeight: 1024, layers: [{ id: "upper", displayName: "主层" }], metadataVersion: "1", provisional: false, warnings: [] }]]);
export function getMapConfig(mapId: string): ReplayMapConfig | null { return registry.get(mapId) ?? null; }
export function supportedMapIds(): string[] { return [...registry.keys()].sort(); }
