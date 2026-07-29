import { describe, expect, it } from "vitest";
import { getMapConfig, supportedMapIds } from "../../apps/web/src/map-registry.ts";
describe("MapRegistry", () => {
  it("has a versioned Mirage configuration", () => { expect(getMapConfig("de_mirage")).toMatchObject({ radarWidth: 1024, radarHeight: 1024, metadataVersion: "1", provisional: false }); });
  it("does not invent unknown map metadata", () => { expect(getMapConfig("unknown")).toBeNull(); expect(supportedMapIds()).toEqual(["de_mirage"]); });
});
