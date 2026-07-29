import type { PropagationDefaults, TacticalConnection, TacticalGraph } from "./model.ts";
import { PROVISIONAL_TRAVEL_TIMES } from "./model.ts";

export interface ReachableAreaResult {
  areaIds: string[];
  usedProvisionalTravelTime: boolean;
  excludedBoostConnection: boolean;
}

function travelTime(connection: TacticalConnection, defaults: PropagationDefaults): { milliseconds: number; provisional: boolean } {
  if (connection.typicalTravelTimeMs !== undefined) {
    if (!Number.isFinite(connection.typicalTravelTimeMs) || connection.typicalTravelTimeMs <= 0) throw new Error("connection typicalTravelTimeMs must be positive");
    return { milliseconds: connection.typicalTravelTimeMs, provisional: false };
  }
  const milliseconds = connection.type === "walk" ? defaults.walkMs : connection.type === "jump" ? defaults.jumpMs : defaults.dropMs;
  return { milliseconds, provisional: true };
}

export function reachableAreas(startAreaId: string | undefined, elapsedMs: number, graph: TacticalGraph, defaults = PROVISIONAL_TRAVEL_TIMES): ReachableAreaResult {
  if (!startAreaId || !graph.areaIds.includes(startAreaId)) return { areaIds: [], usedProvisionalTravelTime: false, excludedBoostConnection: false };
  const budget = Math.max(0, elapsedMs);
  const distances = new Map<string, number>([[startAreaId, 0]]);
  let usedProvisionalTravelTime = false, excludedBoostConnection = false;
  const edges: Array<{ from: string; to: string; connection: TacticalConnection }> = [];
  for (const connection of graph.connections) {
    if (!graph.areaIds.includes(connection.fromAreaId) || !graph.areaIds.includes(connection.toAreaId)) continue;
    if (connection.type === "boost") { excludedBoostConnection = true; continue; }
    edges.push({ from: connection.fromAreaId, to: connection.toAreaId, connection });
    if (connection.bidirectional) edges.push({ from: connection.toAreaId, to: connection.fromAreaId, connection });
  }
  const pending = new Set(graph.areaIds);
  while (pending.size) {
    let current: string | undefined, currentDistance = Number.POSITIVE_INFINITY;
    for (const area of pending) { const distance = distances.get(area) ?? Number.POSITIVE_INFINITY; if (distance < currentDistance) { current = area; currentDistance = distance; } }
    if (!current || currentDistance > budget) break;
    pending.delete(current);
    for (const edge of edges) {
      if (edge.from !== current) continue;
      const duration = travelTime(edge.connection, defaults);
      const nextDistance = currentDistance + duration.milliseconds;
      if (nextDistance <= budget && nextDistance < (distances.get(edge.to) ?? Number.POSITIVE_INFINITY)) {
        distances.set(edge.to, nextDistance);
        if (duration.provisional) usedProvisionalTravelTime = true;
      }
    }
  }
  return { areaIds: [...distances.entries()].filter(([, distance]) => distance <= budget).map(([area]) => area).sort(), usedProvisionalTravelTime, excludedBoostConnection };
}
