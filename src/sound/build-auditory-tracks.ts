import { SOUND_WINDOWS } from "./config.ts";
import type { AuditoryInformationEvidence, AuditoryTrack } from "./model.ts";

export function buildAuditoryTracks(evidence: AuditoryInformationEvidence[], throughTick = Number.POSITIVE_INFINITY): AuditoryTrack[] {
  const steps = evidence.filter(item => item.soundType === "footstep" && item.tick <= throughTick).sort((a, b) => a.tick - b.tick || a.evidenceId.localeCompare(b.evidenceId));
  const tracks: AuditoryTrack[] = [];
  for (const item of steps) {
    let track = [...tracks].reverse().find(value => value.listenerPlayerId === item.listenerPlayerId && value.roundNumber === item.roundNumber && item.tick - value.lastTick <= SOUND_WINDOWS.trackGapTicks);
    if (!track) {
      track = { trackId: `audio-track-r${item.roundNumber}-${encodeURIComponent(item.listenerPlayerId)}-t${item.tick}`, roundNumber: item.roundNumber,
        listenerPlayerId: item.listenerPlayerId, listenerTeamId: item.listenerTeamId, startTick: item.tick, lastTick: item.tick, soundType: "footstep", stepCount: 0,
        possibleSourceAreaIds: [], inferredMovement: "unknown", confidence: item.confidence, evidenceIds: [], unavailableContext: ["anonymous audio track; emitter identity and route are not inferred"] };
      tracks.push(track);
    }
    const priorEvidence = evidence.find(value => value.evidenceId === track!.evidenceIds.at(-1));
    track.stepCount++; track.lastTick = item.tick; track.evidenceIds.push(item.evidenceId);
    track.possibleSourceAreaIds = [...new Set([...track.possibleSourceAreaIds, ...item.possibleSourceAreaIds])].sort();
    track.confidence = Number(((track.confidence + item.confidence) / 2).toFixed(4));
    if (priorEvidence?.distanceXY !== undefined && item.distanceXY !== undefined) {
      const delta = item.distanceXY - priorEvidence.distanceXY;
      track.inferredMovement = Math.abs(delta) < 40 ? "stationary_or_unclear" : delta < 0 ? "approaching" : "receding";
    }
  }
  return tracks;
}
