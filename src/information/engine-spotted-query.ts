import type { EngineSpottedTransition, RoundData } from "../domain/model.ts";

export type EvidenceAvailability<T> = { available: true; value: T } | { available: false; reason: "capability_unavailable" | "round_unavailable" };
export interface EngineSpottedQueryCapability { playerSpottersChangedObserved?: boolean; status?: "available" | "partial" | "unavailable" }

function capabilityAvailable(capability?: EngineSpottedQueryCapability): boolean {
  return capability?.playerSpottersChangedObserved === true || capability?.status === "available" || capability?.status === "partial";
}
function ordered(round: RoundData): EngineSpottedTransition[] {
  return [...(round.engineSpottedTransitions ?? [])].sort((a, b) => a.tick - b.tick || a.spottedPlayerId.localeCompare(b.spottedPlayerId) || a.eventId.localeCompare(b.eventId));
}

export function getEngineSpottersAtTick(input: { round?: RoundData; tick: number; spottedPlayerId: string; capability?: EngineSpottedQueryCapability }): EvidenceAvailability<string[]> {
  if (!input.round) return { available: false, reason: "round_unavailable" };
  if (!capabilityAvailable(input.capability)) return { available: false, reason: "capability_unavailable" };
  let current: string[] = [];
  for (const transition of ordered(input.round)) {
    if (transition.tick > input.tick) break;
    if (transition.spottedPlayerId === input.spottedPlayerId) current = [...transition.currentSpotterIds];
  }
  return { available: true, value: current };
}

export function getEngineSpottedEnemiesAtTick(input: { round?: RoundData; tick: number; observerPlayerId: string; capability?: EngineSpottedQueryCapability }): EvidenceAvailability<string[]> {
  if (!input.round) return { available: false, reason: "round_unavailable" };
  if (!capabilityAvailable(input.capability)) return { available: false, reason: "capability_unavailable" };
  const current = new Map<string, string[]>();
  for (const transition of ordered(input.round)) {
    if (transition.tick > input.tick) break;
    current.set(transition.spottedPlayerId, transition.currentSpotterIds);
  }
  return { available: true, value: [...current].filter(([, ids]) => ids.includes(input.observerPlayerId)).map(([id]) => id).sort() };
}
