import type { RoundData } from "../domain/model.ts";
import type { SoundEmissionFact } from "./model.ts";

export function buildSoundEmissionFacts(round: RoundData): SoundEmissionFact[] {
  return (round.soundEmissions ?? []).flatMap(fact => fact.position ? [{
    eventId: fact.eventId, tick: fact.tick, roundNumber: round.number,
    ...(fact.emitterPlayerId ? { emitterPlayerId: fact.emitterPlayerId } : {}),
    ...(fact.emitterTeamId ? { emitterTeamId: fact.emitterTeamId } : {}),
    position: { ...fact.position }, soundType: fact.soundType,
    ...(fact.engineRadius === undefined ? {} : { engineRadius: fact.engineRadius }),
    ...(fact.durationMs === undefined ? {} : { durationMs: fact.durationMs }),
    source: fact.source, sourceEventIds: [...fact.sourceEventIds], radiusSource: fact.radiusSource, timingPrecision: fact.timingPrecision,
  } satisfies SoundEmissionFact] : []);
}
