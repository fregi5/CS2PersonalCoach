import { describe, expect, it } from "vitest";
import { worldToRadar } from "../../src/replay/map.ts";
import { mirageTacticalAreaDataset } from "../../apps/web/src/tactical-area-data.ts";
import rawCallouts from "../../maps/mirage/de_mirage_callouts_v0.2.json";

describe("Mirage tactical-area data", () => {
  it("loads every configured polygon and preserves its radar coordinates after world conversion", () => {
    expect(mirageTacticalAreaDataset.mapId).toBe("de_mirage");
    expect(mirageTacticalAreaDataset.areas).toHaveLength(rawCallouts.callouts.length);

    const firstWorldVertex = mirageTacticalAreaDataset.areas[0]!.polygon[0]!;
    const radar = worldToRadar(firstWorldVertex, mirageTacticalAreaDataset.mapMetadata);
    expect(radar.x).toBeCloseTo(rawCallouts.callouts[0]!.polygon[0]![0]!);
    expect(radar.y).toBeCloseTo(rawCallouts.callouts[0]!.polygon[0]![1]!);
  });

  it("has complete Z bounds for the current v0.2 areas", () => {
    expect(mirageTacticalAreaDataset.areas.every(area =>
      area.minZ !== undefined && area.maxZ !== undefined,
    )).toBe(true);
  });
});
