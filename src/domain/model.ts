export type GameId = "cs2" | "valorant";
export type TeamSide = "attack" | "defense";

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 extends Vec2 {
  z: number;
}

export interface PlayerRef {
  id: string;
  name: string;
  teamId: string;
  side?: "T" | "CT";
  isBot?: boolean;
}

export interface WeaponState {
  name: string;
  ammo: number;
  reserveAmmo: number;
}

export interface Clock {
  /** In-game server tick; this is not the demo frame. */
  tick: number;
  demoFrame: number;
  demoTimeMs: number;
}

export interface PlayerState extends Clock {
  playerId: string;
  position: Vec2 | Vec3;
  eyePosition?: Vec3;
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
  weapon?: WeaponState;
}

export interface EngineSpottedTransition extends Clock {
  eventId: string;
  roundNumber: number;
  spottedPlayerId: string;
  previousSpotterIds: string[];
  currentSpotterIds: string[];
  addedSpotterIds: string[];
  removedSpotterIds: string[];
  rawCallbackCount: number;
  source: "player_spotters_changed";
  evidenceKind: "engine_spotted_radar";
  /** Fidelity to the engine relationship fact, not visual confidence. */
  confidence: 1;
  unavailableContext: Array<"field_of_view" | "map_geometry_line_of_sight" | "smoke_occlusion" | "flash_influence" | "player_attention" | "team_communication">;
  playerSnapshots?: EngineSpottedPlayerSnapshot[];
}
export interface EngineSpottedPlayerSnapshot { playerId:string;position:Vec3;eyePosition?:Vec3;yaw:number;pitch:number;alive:boolean;crouching:boolean }

export type SoundType = "footstep" | "weapon_fire" | "weapon_reload" | "item_drop" | "grenade_throw" | "grenade_bounce" | "grenade_detonation" | "bomb_action" | "player_sound" | "unknown_player_sound";
export interface SoundEmissionFact extends Clock {
  eventId: string;
  roundNumber: number;
  emitterPlayerId?: string;
  emitterTeamId?: string;
  position?: Vec3;
  soundType: SoundType;
  engineRadius?: number;
  durationMs?: number;
  source: "footstep_event" | "player_sound_event" | "weapon_fire_event" | "weapon_reload_event" | "item_drop_event" | "projectile_event" | "grenade_event" | "bomb_event";
  sourceEventIds: string[];
  radiusSource: "engine_event" | "provisional_config" | "unavailable";
  timingPrecision: "event_tick" | "frame_sampled" | "correlated_event";
}

export interface EliminationEvent extends Clock {
  type: "elimination";
  attackerId: string;
  victimId: string;
  assisterId?: string;
  position: Vec2 | Vec3;
  weapon?: string;
  headshot?: boolean;
  wallbang?: boolean;
  throughSmoke?: boolean;
  noScope?: boolean;
}

export interface DamageEvent extends Clock {
  type: "damage";
  attackerId: string;
  victimId: string;
  amount: number;
  armorDamage?: number;
  healthRemaining?: number;
  weapon?: string;
  hitGroup?: number;
}

export interface UtilityEvent extends Clock {
  type: "utility";
  playerId?: string;
  throwerId?: string;
  utilityKind: string;
  phase:
    | "thrown"
    | "bounce"
    | "projectile_destroyed"
    | "flash_exploded"
    | "he_exploded"
    | "smoke_started"
    | "smoke_expired"
    | "fire_started"
    | "fire_expired";
  position?: Vec2 | Vec3;
  projectileId?: string;
  grenadeEntityId?: number;
  infernoEntityId?: number;
  bounceNumber?: number;
  correlationStatus: "linked" | "unlinked";
  eventSource: "projectile" | "game_event" | "inferno_entity";
}

export interface ObjectiveEvent extends Clock {
  type: "objective";
  action: "bomb_planted" | "bomb_defused" | "bomb_exploded";
  playerId?: string;
  site?: string;
}

export interface WeaponFireEvent extends Clock {
  type: "weapon_fire";
  playerId: string;
  weapon: string;
}

export interface FlashEvent extends Clock {
  type: "flash";
  attackerId?: string;
  victimId: string;
  durationMs: number;
  projectileId?: string;
  correlationStatus: "linked" | "unlinked";
}

export type RoundEvent =
  | EliminationEvent
  | DamageEvent
  | UtilityEvent
  | ObjectiveEvent
  | WeaponFireEvent
  | FlashEvent;

export interface RoundData {
  number: number;
  tickRate: number;
  startTick: number;
  startDemoFrame: number;
  startDemoTimeMs: number;
  freezeEndTick: number;
  freezeEndDemoFrame: number;
  freezeEndDemoTimeMs: number;
  resultTick: number;
  resultDemoFrame: number;
  resultDemoTimeMs: number;
  officialEndTick: number;
  officialEndDemoFrame: number;
  officialEndDemoTimeMs: number;
  endTick: number;
  status: "official" | "result_only" | "partial";
  /** Compatibility field: true exactly when status is official. */
  complete: boolean;
  winnerTeamId: string;
  endReason?: number;
  players: PlayerRef[];
  states: PlayerState[];
  events: RoundEvent[];
  engineSpottedTransitions: EngineSpottedTransition[];
  soundEmissions?: SoundEmissionFact[];
  soundDiagnostics?: {
    footstepCount: number; playerSoundCount: number; samePlayerSameTickCount: number; samePlayerWithinOneTickCount: number;
    samePlayerWithinTwoTicksCount: number; unmatchedFootstepCount: number; unmatchedPlayerSoundCount: number; correlationWindowTicks: number; notes: string[];
  };
}

export interface ParseQuality {
  parsedRoundCount: number;
  completeRoundCount: number;
  incompleteRoundCount: number;
  officialRoundCount: number;
  resultOnlyRoundCount: number;
  partialRoundCount: number;
  warmupRoundCountIgnored: number;
  duplicateRoundNumbers: number[];
  outOfRangeEventCount: number;
  parserWarningCount: number;
  finalTotalRoundsPlayed: number;
  roundEndCount: number;
  roundEndOfficialCount: number;
  linkedProjectileEventCount: number;
  unlinkedProjectileEventCount: number;
  infernoEntityEventCount: number;
  supplementalFireEventCount: number;
  deduplicatedFireEventCount: number;
  engineSpottedTransitionCount: number;
  engineSpottedSyntheticCount: number;
  engineSpottedReadFailureCount: number;
  engineSpottedUnchangedCallbackCount?: number;
  engineSpottedSameTickDuplicateCount?: number;
  engineSpottedSameTickGroupCount?: number;
  engineSpottedMaxCallbacksInSingleGroup?: number;
  engineSpottedMultipleSpotterTransitionCount?: number;
  engineSpottedEmptyCurrentSetTransitionCount?: number;
  engineSpottedSameTeamSpotterCount?: number;
  engineSpottedMissingStablePlayerIdCount?: number;
  engineSpottedTickRegressionCount?: number;
  engineSpottedPendingGroupsFlushedAtRoundEnd?: number;
  engineSpottedPendingGroupsFlushedAtEof?: number;
  eyePositionStateCount: number;
  eyePositionUnavailableCount: number;
  soundEmissionCount?: number;
  anomalies: string[];
}

export interface MatchData {
  schemaVersion: "tactical-fps-canonical/1.0";
  id: string;
  sourceDemoSha256: string;
  game: GameId;
  mapId: string;
  mapIdSource: "parser" | "argument" | "unknown";
  parserVersion?: string;
  sampleIntervalMs?: number;
  rounds: RoundData[];
  warnings?: string[];
  parseQuality: ParseQuality;
  capabilities: {
    engineSpotted: {
      playerSpottersChangedObserved?: boolean;
      transitionsAvailable?: boolean;
      multiSpotterObserved?: boolean;
      emptySetTransitionsObserved?: boolean;
      rawCallbackCount?: number;
      transitionCount?: number;
      source: "player_spotters_changed" | "unavailable" | "demoinfocs:IsSpottedBy";
      semantics?: "engine_spotted_radar";
      /** Legacy canonical/1.0 declaration; accepted for safe migration. */
      status?: "available" | "partial" | "unavailable";
      precision?: "per-frame";
    };
  };
}

export interface Evidence {
  tick: number;
  metric: string;
  value: number | string | boolean;
  playerIds: string[];
}

export interface Finding {
  code: string;
  severity: "low" | "medium" | "high";
  title: string;
  summary: string;
  evidence: Evidence[];
}

export type FlashRelation = "enemy" | "teammate" | "self" | "unknown";
export type FlashEvaluationPrimary = "effective" | "harmless_teamflash" | "harmful" | "mistimed" | "unconverted" | "uncertain";
export type ContactReliability = "high" | "medium" | "low";

export interface FlashContactEvidence extends Clock {
  id: string;
  evidenceType: "flash_pop" | "flash_victim" | "damage_dealt" | "damage_received" | "kill" | "death" | "engine_spotted" | "weapon_fire" | "player_state";
  reliability: ContactReliability;
  playerId?: string;
  enemyId?: string;
  sourceIndex: number;
}

export interface FlashVictimImpact {
  victimId: string;
  victimTeamId?: string;
  relation: FlashRelation;
  flashStartTick: number;
  flashEndTick: number;
  durationMs: number;
  maxAlpha?: number;
  contactOverlapMs?: number;
  affectedAtContact: boolean;
  evidenceIds: string[];
  limitations: string[];
}

export interface FlashEvaluation {
  id: string;
  analysisVersion: "flash-effectiveness-v1";
  roundNumber: number;
  flashId: string;
  throwerId?: string;
  popTick: number;
  position?: Vec2 | Vec3;
  primary: FlashEvaluationPrimary;
  tags: string[];
  enemyImpactScore: number;
  teammateCostScore: number;
  exploitationScore: number;
  victimImpacts: FlashVictimImpact[];
  confidence: number;
  evidenceIds: string[];
  evidence: FlashContactEvidence[];
  limitations: string[];
}

export interface RoundSceneFeatureV1 {
  featureVersion: "round-scene-v1";
  analyzerVersion: "flash-effectiveness-v1";
  flashCount: number;
  enemyFlashImpactMs: number;
  teammateFlashImpactMs: number;
  effectiveFlashCount: number;
  harmfulFlashCount: number;
  mistimedFlashCount: number;
  unconvertedFlashCount: number;
  flashContactOverlapCount: number;
}
