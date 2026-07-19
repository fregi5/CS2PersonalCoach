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
  players: PlayerRef[];
  states: PlayerState[];
  events: RoundEvent[];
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
  anomalies: string[];
}

export interface MatchData {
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
