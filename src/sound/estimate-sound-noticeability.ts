import type { ReplayPlayer, ReplayRound } from "../../packages/replay-types/src/index.ts";
import { SOUND_MASKING, SOUND_WINDOWS } from "./config.ts";
import type { SoundEmissionFact, SoundNoticeabilityResult, SoundReceptionResult } from "./model.ts";

const clamp = (value: number) => Math.max(0, Math.min(1, value));
export function estimateSoundNoticeability(reception: SoundReceptionResult, fact: SoundEmissionFact, allFacts: SoundEmissionFact[], round: ReplayRound, listener: ReplayPlayer): SoundNoticeabilityResult {
  const ratio = reception.radiusRatio;
  const distanceStrength = ratio === undefined ? 0.5 : clamp(1 - Math.max(0, ratio - .4) / .6);
  const repetitions = allFacts.filter(item => item.roundNumber === fact.roundNumber && item.soundType === fact.soundType && item.tick <= fact.tick && fact.tick - item.tick <= SOUND_WINDOWS.repetitionTicks).length;
  const repetitionFactor = clamp(0.85 + Math.min(4, repetitions - 1) * .04);
  const durationFactor = clamp(fact.durationMs === undefined ? 0.9 : 0.85 + Math.min(1_000, fact.durationMs) / 1_000 * .15);
  const masks = allFacts.filter(item => item.tick <= fact.tick && fact.tick - item.tick <= SOUND_WINDOWS.maskingTicks && item.eventId !== fact.eventId).map(item => SOUND_MASKING[item.soundType]?.weight ?? 1);
  const maskingFactor = masks.length ? Math.min(...masks) : 1;
  const listenerFired = round.events.some(event => event.type === "weapon_fire" && event.playerSlot === listener.slot && event.tick <= fact.tick && fact.tick - event.tick <= SOUND_WINDOWS.maskingTicks);
  const listenerHurt = round.events.some(event => event.type === "damage" && event.victimSlot === listener.slot && event.tick <= fact.tick && fact.tick - event.tick <= SOUND_WINDOWS.maskingTicks);
  let flashed = false;
  for (let index = round.frames.length - 1; index >= 0; index--) { const frame = round.frames[index]!; if (frame.tick > fact.tick) continue; flashed = (frame.players.find(player => player.slot === listener.slot)?.flashedMs ?? 0) > 500; break; }
  const listenerStateFactor = listenerFired || listenerHurt || flashed ? 0.72 : 1;
  const score = reception.physicalAudibility === "within_radius" ? clamp(distanceStrength * repetitionFactor * durationFactor * maskingFactor * listenerStateFactor) : 0;
  const noticeability = reception.physicalAudibility === "unknown" ? "unknown" : reception.physicalAudibility === "outside_radius" ? "unlikely_noticed" : score >= .72 ? "likely_noticed" : score >= .38 ? "possibly_noticed" : "unlikely_noticed";
  return { noticeabilityId: `notice-${reception.receptionId}`, receptionId: reception.receptionId, soundEventId: fact.eventId, listenerPlayerId: listener.id,
    noticeability, noticeabilityScore: Number(score.toFixed(4)), factors: { distanceStrength, repetitionFactor, durationFactor, maskingFactor, listenerStateFactor },
    confidence: Number((reception.confidence * .75).toFixed(4)), evidenceIds: [fact.eventId, reception.receptionId],
    unavailableContext: ["listener attention", "headphones and audio settings", "client final mix", "voice communication", "noticeability factors are provisional"],
  };
}
