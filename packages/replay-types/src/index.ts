export type ReplayRoundStatus = "official" | "result_only" | "partial";
export type TeamSide = "T" | "CT";

export interface ReplayManifestRound {
  roundNumber: number;
  status: ReplayRoundStatus;
  startTick: number;
  endTick: number;
  durationMs: number | null;
  file: string;
  frameCount: number;
  stateCount: number;
  eventCount: number;
  sizeBytes: number;
  winnerTeamId?: string;
  endReason?: number;
  rawPerceptionFile?: string;
  engineSpottedTransitionCount?: number;
  auditoryFile?: string;
  auditoryEvidenceCount?: number;
}

export interface ReplayManifest {
  format: "tactical-fps-replay";
  version: "1.0";
  sourceSchemaVersion: string;
  matchId: string;
  game: string;
  mapId: string;
  tickRate: number | null;
  sampleIntervalMs: number | null;
  playersFile: string;
  mapMetadataFile: string;
  radarImage: string | null;
  rounds: ReplayManifestRound[];
  warnings: string[];
  perceptionFile?: string | null;
  perceptionVersion?: string | null;
  perceptionCapabilities?: string[];
  rawPerceptionVersion?: "1.0";
  capabilities?: {
    engineSpotted?: { status: "available" | "partial" | "unavailable"; precision: "per-frame"; source: "demoinfocs:IsSpottedBy" };
  };
}

export interface ReplayPlayer {
  slot: number;
  id: string;
  name: string;
  teamId: string;
  side?: TeamSide;
  isBot?: boolean;
}

export interface Vec2 { x: number; y: number }
export interface Vec3 extends Vec2 { z: number }
export interface RadarPosition extends Vec2 { level: "upper" | "lower"; outOfBounds: boolean }
export interface MapMetadata {
  mapId: string; posX: number; posY: number; scale: number; rotate: number; zoom: number;
  radarWidth: number; radarHeight: number; lowerLevelMaxUnits: number | null; source: string; attribution: string;
}

export interface ReplayPlayerState {
  slot: number;
  world: Vec2 | Vec3;
  eyePosition?: Vec3;
  radar: RadarPosition;
  yaw?: number;
  pitch?: number;
  health: number;
  armor?: number;
  alive: boolean;
  flashedMs?: number;
  walking?: boolean;
  crouching?: boolean;
  airborne?: boolean;
  scoped?: boolean;
  reloading?: boolean;
  money?: number;
  equipmentValue?: number;
  weapon?: { name: string; ammo: number; reserveAmmo: number };
}

export interface ReplayFrame {
  tick: number;
  demoFrame: number;
  timeMs?: number;
  players: ReplayPlayerState[];
}

export interface ReplayEvent {
  type: string;
  tick: number;
  demoFrame: number;
  demoTimeMs?: number;
  playerSlot?: number;
  attackerSlot?: number;
  victimSlot?: number;
  assisterSlot?: number;
  throwerSlot?: number;
  playerId?: string;
  attackerId?: string;
  victimId?: string;
  assisterId?: string;
  throwerId?: string;
  world?: Vec2 | Vec3;
  radar?: RadarPosition;
  weapon?: string;
  amount?: number;
  utilityKind?: string;
  phase?: string;
  action?: string;
  durationMs?: number;
  [key: string]: unknown;
}

export interface ReplayRound {
  roundNumber: number;
  status: ReplayRoundStatus;
  startTick: number;
  endTick: number;
  startTimeMs?: number;
  endTimeMs?: number | null;
  winnerTeamId?: string;
  endReason?: number;
  participants?: Array<{ slot: number; teamId: string; side?: TeamSide }>;
  frames: ReplayFrame[];
  events: ReplayEvent[];
}

export interface PlayersDocument { players: ReplayPlayer[] }

export interface RawEngineSpottedTransition {
  tick: number;
  demoFrame: number;
  demoTimeMs: number;
  observerSlot?: number;
  targetSlot?: number;
  observerId?: string;
  targetId?: string;
  observerTeamId?: string;
  targetTeamId?: string;
  targetWorld?: Vec3;
  observerWorld?: Vec3;
  observerEyePosition?: Vec3;
  targetEyePosition?: Vec3;
  observerYaw?: number;
  observerPitch?: number;
  observerCrouching?: boolean;
  targetCrouching?: boolean;
  spotted: boolean;
  source: "engineSpotted" | "player_spotters_changed";
  sourceEventId?: string;
  synthetic?: boolean;
  reason?: string;
}

export interface RawPerceptionRound {
  roundNumber: number;
  capabilities: {
    engineSpotted: "available" | "partial" | "unavailable";
    lineOfSight: "unavailable";
    fieldOfView: "unavailable";
    smokeOcclusion: "unavailable";
  };
  spottedTransitions: RawEngineSpottedTransition[];
}

export interface PerceptionRound { roundNumber: number; observers: unknown[] }
export interface PerceptionDataSource { loadPerceptionRound(roundNumber: number): Promise<PerceptionRound> }
export interface AuditoryReplayRound {
  roundNumber: number;
  modelVersion: "auditory-information-v0";
  evidence: Array<Record<string, unknown>>;
  limitations: string[];
}
