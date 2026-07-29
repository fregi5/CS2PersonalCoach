import type { Vec2, Vec3 } from "../../replay-types/src/index.ts";

export interface TacticalArea {
  id: string;
  name: string;
  cn: string;
  parent?: string;
  polygon: Vec2[];
  minZ?: number;
  maxZ?: number;
  priority: number;
}

export interface TacticalAreaResolution {
  status: "matched" | "unmatched" | "ambiguous";
  selectedArea?: TacticalArea;
  candidateAreas: TacticalArea[];
  xyCandidateAreas: TacticalArea[];
  reason: string;
}

const epsilon = 1e-7;

function pointOnSegment(point: Vec2, start: Vec2, end: Vec2): boolean {
  const cross = (point.y - start.y) * (end.x - start.x) - (point.x - start.x) * (end.y - start.y);
  if (Math.abs(cross) > epsilon) return false;
  const dot = (point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y);
  if (dot < -epsilon) return false;
  const lengthSquared = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
  return dot <= lengthSquared + epsilon;
}

export function pointInPolygonInclusive(point: Vec2, polygon: Vec2[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let current = 0, previous = polygon.length - 1; current < polygon.length; previous = current++) {
    const a = polygon[previous]!;
    const b = polygon[current]!;
    if (pointOnSegment(point, a, b)) return true;
    const crosses = (a.y > point.y) !== (b.y > point.y)
      && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function zMatches(position: Vec3, area: TacticalArea): boolean {
  if (area.minZ !== undefined && position.z < area.minZ - epsilon) return false;
  if (area.maxZ !== undefined && position.z > area.maxZ + epsilon) return false;
  return true;
}

export function resolveTacticalArea(position: Vec3, areas: TacticalArea[]): TacticalAreaResolution {
  const xyCandidateAreas = areas.filter(area => pointInPolygonInclusive(position, area.polygon));
  if (xyCandidateAreas.length === 0) {
    return { status: "unmatched", candidateAreas: [], xyCandidateAreas: [], reason: "没有 polygon 覆盖当前位置的 X/Y" };
  }

  const candidateAreas = xyCandidateAreas.filter(area => zMatches(position, area));
  if (candidateAreas.length === 0) {
    return { status: "unmatched", candidateAreas: [], xyCandidateAreas, reason: "X/Y 命中区域，但 Z 不在任何候选区域范围内" };
  }

  const highestPriority = Math.max(...candidateAreas.map(area => area.priority));
  const finalists = candidateAreas.filter(area => area.priority === highestPriority);
  if (finalists.length !== 1) {
    return {
      status: "ambiguous",
      candidateAreas,
      xyCandidateAreas,
      reason: `多个区域满足 Z 且 priority 同为 ${highestPriority}`,
    };
  }

  return {
    status: "matched",
    selectedArea: finalists[0],
    candidateAreas,
    xyCandidateAreas,
    reason: candidateAreas.length > 1
      ? `多个区域重叠；按 Z 范围和最高 priority ${highestPriority} 选择`
      : "唯一满足 polygon 和 Z 范围的区域",
  };
}
