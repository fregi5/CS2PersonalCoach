import type { Vec3 } from "../domain/model.ts";
import type { AuditoryContactState } from "../sound/model.ts";

export type InformationSource =
  | "spotted"
  | "engine_spotted_radar"
  | "direct_visual_candidate"
  | "last_known"
  | "damage_received"
  | "damage_dealt"
  | "weapon_fire"
  | "utility"
  | "bomb"
  | "teammate_inferred";

export type KnowledgeScope = "directly_observed" | "possibly_shared_with_team" | "world_truth";

export interface InformationEvidence {
  evidenceId: string;
  tick: number;
  roundNumber: number;
  informedTeamId: string;
  informedPlayerId?: string;
  enemyPlayerId?: string;
  areaId?: string;
  position?: Vec3;
  source: InformationSource;
  scope: KnowledgeScope;
  confidence: number;
  sourceEventIds: string[];
  unavailableContext: string[];
  /** Opens/closes a current information source. Historical event evidence omits this. */
  active?: boolean;
}

export type KnownEnemyStatus = "current_engine_spotted" | "current_direct_visual_candidate" | "current_multiple_sources" | "last_known" | "unknown" | "evidence_unavailable";

export interface InformationCapability {
  engineSpottedAvailable: boolean;
  directVisualEvaluationAvailable: boolean;
  mapGeometryAvailable: boolean;
  smokeEvaluationAvailable: boolean;
  flashEvaluationAvailable: boolean;
}

export interface KnownEnemyState {
  enemyPlayerId: string;
  status: KnownEnemyStatus;
  position?: Vec3;
  acquiredTick?: number;
  lastUpdatedTick?: number;
  activeSources: InformationSource[];
  lastKnownTick?: number;
  lastKnownAreaId?: string;
  lastKnownPosition?: Vec3;
  source: "spotted" | "damage_received" | "damage_dealt" | "teammate_inferred";
  scope: "directly_observed" | "possibly_shared_with_team";
  informationAgeTicks: number;
  possibleAreaIds: string[];
  confidence: number;
  evidenceIds: string[];
  unavailableContext: string[];
}

export interface PlayerInformationState {
  tick: number;
  roundNumber: number;
  observerPlayerId: string;
  observerTeamId: string;
  capability: InformationCapability;
  enemies: KnownEnemyState[];
  knownEnemies: KnownEnemyState[];
  unknownEnemyIds: string[];
  auditoryContacts: AuditoryContactState[];
  evidenceIds: string[];
}

export interface TeamInformationState {
  tick: number;
  roundNumber: number;
  teamId: string;
  directlyKnownByAtLeastOnePlayer: KnownEnemyState[];
  possiblySharedKnowledge: KnownEnemyState[];
  confidence: number;
  unavailableContext: string[];
}

export interface TacticalConnection {
  fromAreaId: string;
  toAreaId: string;
  type: "walk" | "jump" | "drop" | "boost";
  bidirectional: boolean;
  typicalTravelTimeMs?: number;
}

export interface TacticalGraph {
  mapId: string;
  areaIds: string[];
  connections: TacticalConnection[];
  source: string;
  status: "configured" | "unavailable";
}

export interface PropagationDefaults {
  walkMs: number;
  jumpMs: number;
  dropMs: number;
}

export const PROVISIONAL_TRAVEL_TIMES: PropagationDefaults = {
  walkMs: 1_500,
  jumpMs: 1_800,
  dropMs: 1_000,
};
