import type { Vec3 } from "../domain/model.ts";
import type { TacticalConnection } from "../information/model.ts";

export type SoundType = "footstep" | "weapon_fire" | "weapon_reload" | "item_drop" | "grenade_throw" | "grenade_bounce" | "grenade_detonation" | "bomb_action" | "player_sound" | "unknown_player_sound";
export type RadiusSource = "engine_event" | "provisional_config" | "unavailable";
export interface SoundEmissionFact {
  eventId: string; tick: number; roundNumber: number; emitterPlayerId?: string; emitterTeamId?: string; position: Vec3;
  soundType: SoundType; engineRadius?: number; durationMs?: number;
  source: "footstep_event" | "player_sound_event" | "weapon_fire_event" | "weapon_reload_event" | "item_drop_event" | "projectile_event" | "grenade_event" | "bomb_event";
  sourceEventIds: string[]; radiusSource: RadiusSource; timingPrecision: "event_tick" | "frame_sampled" | "correlated_event";
}
export type PhysicalAudibility = "within_radius" | "outside_radius" | "unknown";
export interface SoundReceptionResult {
  receptionId: string; soundEventId: string; tick: number; roundNumber: number; listenerPlayerId: string; listenerTeamId: string;
  distanceXY: number; audibleRadius?: number; radiusRatio?: number; radiusSource: RadiusSource; physicalAudibility: PhysicalAudibility;
  listenerPositionTick: number; listenerPositionAgeTicks: number; confidence: number; evidenceIds: string[]; unavailableContext: string[];
}
export type Noticeability = "likely_noticed" | "possibly_noticed" | "unlikely_noticed" | "unknown";
export interface NoticeabilityFactors { distanceStrength: number; repetitionFactor: number; durationFactor: number; maskingFactor: number; listenerStateFactor: number }
export interface SoundNoticeabilityResult {
  noticeabilityId: string; receptionId: string; soundEventId: string; listenerPlayerId: string; noticeability: Noticeability; noticeabilityScore: number;
  factors: NoticeabilityFactors; confidence: number; evidenceIds: string[]; unavailableContext: string[];
}
export interface AuditoryInformationEvidence {
  evidenceId: string; tick: number; roundNumber: number; listenerPlayerId: string; listenerTeamId: string; soundType: SoundType;
  approximateDirectionDegrees?: number; distanceBand?: "near" | "medium" | "far"; possibleSourceAreaIds: string[];
  possibleEnemyCountMin: number; possibleEnemyCountMax?: number; physicalAudibility: PhysicalAudibility; noticeability: Noticeability; noticeabilityScore: number;
  confidence: number; sourceSoundEventIds: string[]; sourceReceptionIds: string[]; sourceNoticeabilityIds: string[]; unavailableContext: string[];
  distanceXY?: number; radiusRatio?: number; radiusSource: RadiusSource; audibleRadius?: number; noticeabilityFactors?: NoticeabilityFactors;
  internalValidation?: { worldTruthEmitterPlayerId?: string; worldTruthEmitterPosition?: Vec3 };
}
export interface AuditoryTrack {
  trackId: string; roundNumber: number; listenerPlayerId: string; listenerTeamId: string; startTick: number; lastTick: number; soundType: "footstep";
  stepCount: number; possibleSourceAreaIds: string[]; inferredMovement: "approaching" | "receding" | "lateral" | "stationary_or_unclear" | "unknown";
  confidence: number; evidenceIds: string[]; unavailableContext: string[];
}
export interface AuditoryContactState {
  contactId: string; lastHeardTick: number; informationAgeTicks: number; soundType: SoundType; noticeability: Noticeability;
  possibleSourceAreaIds: string[]; approximateDirectionDegrees?: number; distanceBand?: "near" | "medium" | "far";
  inferredMovement?: AuditoryTrack["inferredMovement"]; possibleEnemyCountMin: number; confidence: number; evidenceIds: string[]; unavailableContext: string[];
}
export interface TeamAuditoryInformationState {
  tick: number; roundNumber: number; teamId: string;
  directlyAvailableToPlayers: Array<{ listenerPlayerId: string; auditoryContactIds: string[] }>;
  possiblySharedContacts: AuditoryContactState[];
  confidence: number; unavailableContext: string[];
}
export interface ProvisionalSoundRadiusConfig { soundType: SoundType; radius: number; source: "provisional"; rationale: string; version: string }
export interface SoundMaskingConfig { soundType: SoundType; weight: number }
export interface SoundAreaExpansion { connections: TacticalConnection[] }
