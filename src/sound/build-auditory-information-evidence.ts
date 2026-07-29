import type { ReplayPlayer, ReplayRound, Vec3 } from "../../packages/replay-types/src/index.ts";
import { evaluateSoundReception } from "./evaluate-sound-reception.ts";
import { estimateSoundNoticeability } from "./estimate-sound-noticeability.ts";
import type { AuditoryInformationEvidence, SoundEmissionFact, SoundNoticeabilityResult, SoundReceptionResult } from "./model.ts";

export interface AuditoryBuildResult { receptions: SoundReceptionResult[]; noticeability: SoundNoticeabilityResult[]; evidence: AuditoryInformationEvidence[] }
function listenerPosition(round: ReplayRound, slot: number, tick: number): Vec3 | undefined {
  for (let index = round.frames.length - 1; index >= 0; index--) { const frame = round.frames[index]!; if (frame.tick > tick) continue; const world = frame.players.find(player => player.slot === slot)?.world; return world && "z" in world ? { ...world } : undefined; }
  return undefined;
}
function angle(from: Vec3, to: Vec3): number { return (Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI + 360) % 360; }

export function buildAuditoryInformationEvidence(round: ReplayRound, players: ReplayPlayer[], facts: SoundEmissionFact[], resolveAreas?: (position: Vec3) => string[]): AuditoryBuildResult {
  const receptions: SoundReceptionResult[] = [], noticeability: SoundNoticeabilityResult[] = [], evidence: AuditoryInformationEvidence[] = [];
  const teamBySlot = new Map(round.participants?.map(item => [item.slot, item.teamId]) ?? []);
  for (const fact of facts) for (const listener of players) {
    const listenerTeam = teamBySlot.get(listener.slot) ?? listener.teamId;
    if (fact.emitterPlayerId === listener.id || !fact.emitterTeamId || fact.emitterTeamId === listenerTeam) continue;
    const reception = evaluateSoundReception(fact, { ...listener, teamId: listenerTeam }, round); receptions.push(reception);
    const noticed = estimateSoundNoticeability(reception, fact, facts, round, listener); noticeability.push(noticed);
    if (!["likely_noticed", "possibly_noticed"].includes(noticed.noticeability)) continue;
    const origin = listenerPosition(round, listener.slot, fact.tick), possibleSourceAreaIds = resolveAreas?.(fact.position) ?? [];
    const ratio = reception.radiusRatio;
    evidence.push({
      evidenceId: `audio-info-r${round.roundNumber}-t${fact.tick}-${encodeURIComponent(listener.id)}-${fact.eventId}`,
      tick: fact.tick, roundNumber: round.roundNumber, listenerPlayerId: listener.id, listenerTeamId: listenerTeam, soundType: fact.soundType,
      ...(origin ? { approximateDirectionDegrees: Number(angle(origin, fact.position).toFixed(2)) } : {}),
      ...(ratio === undefined ? {} : { distanceBand: ratio <= .4 ? "near" : ratio <= .75 ? "medium" : "far" }),
      possibleSourceAreaIds: [...new Set(possibleSourceAreaIds)].sort(), possibleEnemyCountMin: 1,
      physicalAudibility: reception.physicalAudibility, noticeability: noticed.noticeability, noticeabilityScore: noticed.noticeabilityScore,
      confidence: Number((reception.confidence * noticed.confidence).toFixed(4)),
      sourceSoundEventIds: [fact.eventId], sourceReceptionIds: [reception.receptionId], sourceNoticeabilityIds: [noticed.noticeabilityId],
      unavailableContext: [...new Set([...reception.unavailableContext, ...noticed.unavailableContext, ...(possibleSourceAreaIds.length ? [] : ["area_resolution_unavailable"])])],
      distanceXY: reception.distanceXY, ...(ratio === undefined ? {} : { radiusRatio: ratio }), radiusSource: reception.radiusSource,
      ...(reception.audibleRadius === undefined ? {} : { audibleRadius: reception.audibleRadius }), noticeabilityFactors: { ...noticed.factors },
      internalValidation: { ...(fact.emitterPlayerId ? { worldTruthEmitterPlayerId: fact.emitterPlayerId } : {}), worldTruthEmitterPosition: { ...fact.position } },
    });
  }
  return {
    receptions: receptions.sort((a, b) => a.tick - b.tick || a.receptionId.localeCompare(b.receptionId)),
    noticeability: noticeability.sort((a, b) => a.noticeabilityId.localeCompare(b.noticeabilityId)),
    evidence: evidence.sort((a, b) => a.tick - b.tick || a.evidenceId.localeCompare(b.evidenceId)),
  };
}

export function publicAuditoryEvidence(evidence: AuditoryInformationEvidence): AuditoryInformationEvidence {
  const { internalValidation: _internal, ...safe } = evidence;
  return safe;
}
