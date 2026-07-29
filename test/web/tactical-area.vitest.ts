import { describe, expect, it } from "vitest";
import { pointInPolygonInclusive, resolveTacticalArea, type TacticalArea } from "../../packages/replay-core/src/tactical-area.ts";

const clockwise = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }];
const counterClockwise = [...clockwise].reverse();
function area(id: string, overrides: Partial<TacticalArea> = {}): TacticalArea {
  return { id, name: id, cn: id, polygon: clockwise, priority: 10, ...overrides };
}

describe("TacticalArea resolution", () => {
  it("matches a point inside a polygon", () => {
    const resolution = resolveTacticalArea({ x: 5, y: 5, z: 0 }, [area("mid")]);
    expect(resolution.status).toBe("matched");
    expect(resolution.selectedArea?.id).toBe("mid");
  });

  it("does not match a point outside a polygon", () => {
    expect(pointInPolygonInclusive({ x: 11, y: 5 }, clockwise)).toBe(false);
  });

  it("treats polygon edges and vertices as inside", () => {
    expect(pointInPolygonInclusive({ x: 0, y: 5 }, clockwise)).toBe(true);
    expect(pointInPolygonInclusive({ x: 10, y: 10 }, clockwise)).toBe(true);
  });

  it("uses Z to distinguish overlapping upper and lower areas", () => {
    const areas = [area("lower", { minZ: -200, maxZ: -100 }), area("upper", { minZ: 0, maxZ: 100 })];
    expect(resolveTacticalArea({ x: 5, y: 5, z: -150 }, areas).selectedArea?.id).toBe("lower");
    expect(resolveTacticalArea({ x: 5, y: 5, z: 50 }, areas).selectedArea?.id).toBe("upper");
  });

  it("selects the highest priority when multiple areas remain", () => {
    const resolution = resolveTacticalArea({ x: 5, y: 5, z: 0 }, [area("parent", { priority: 10 }), area("specific", { priority: 20 })]);
    expect(resolution.status).toBe("matched");
    expect(resolution.candidateAreas).toHaveLength(2);
    expect(resolution.selectedArea?.id).toBe("specific");
  });

  it("returns ambiguous when priority cannot decide", () => {
    const resolution = resolveTacticalArea({ x: 5, y: 5, z: 0 }, [area("a"), area("b")]);
    expect(resolution.status).toBe("ambiguous");
    expect(resolution.selectedArea).toBeUndefined();
    expect(resolution.candidateAreas.map(candidate => candidate.id)).toEqual(["a", "b"]);
  });

  it("returns unmatched when no area covers the point", () => {
    const resolution = resolveTacticalArea({ x: 50, y: 50, z: 0 }, [area("a")]);
    expect(resolution.status).toBe("unmatched");
    expect(resolution.reason).toMatch(/没有 polygon/);
  });

  it("allows areas without minZ and maxZ", () => {
    expect(resolveTacticalArea({ x: 5, y: 5, z: 9999 }, [area("unbounded")]).selectedArea?.id).toBe("unbounded");
  });

  it("supports clockwise and counter-clockwise vertices", () => {
    expect(pointInPolygonInclusive({ x: 5, y: 5 }, clockwise)).toBe(true);
    expect(pointInPolygonInclusive({ x: 5, y: 5 }, counterClockwise)).toBe(true);
  });

  it("reports XY coverage separately when Z is outside every range", () => {
    const resolution = resolveTacticalArea({ x: 5, y: 5, z: 500 }, [area("low", { minZ: -100, maxZ: 100 })]);
    expect(resolution.status).toBe("unmatched");
    expect(resolution.xyCandidateAreas).toHaveLength(1);
    expect(resolution.candidateAreas).toHaveLength(0);
    expect(resolution.reason).toMatch(/Z/);
  });
});
