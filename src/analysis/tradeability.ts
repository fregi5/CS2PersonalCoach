import type {
  EliminationEvent,
  Finding,
  PlayerState,
  RoundData,
} from "../domain/model.ts";

export interface TradeabilityOptions {
  maxTradeDistance: number;
  maxStateAgeTicks: number;
}

const defaults: TradeabilityOptions = {
  maxTradeDistance: 900,
  maxStateAgeTicks: 16,
};

export interface DistanceObservation {
  evidenceId?: string;
  distanceEvidenceIds?: string[];
  playerId: string;
  availability: "available" | "missing" | "stale" | "invalid_position";
  stateTick?: number;
  stateAgeTicks?: number;
  stateAgeDemoTimeMs?: number;
  temporalSemantics?: "sampled_at_or_before_death";
  demoFrame?: number;
  demoTimeMs?: number;
  position?: PlayerState["position"];
  aliveAtSample?: boolean;
  distanceXY?: number;
}

/** Distance screening only; never establishes an actual shooting opportunity. */
export function assessFirstDeathDistance(round: RoundData) {
  const death = round.events.filter((e): e is EliminationEvent => e.type === "elimination")
    .sort((a, b) => a.tick - b.tick || a.demoFrame - b.demoFrame || a.demoTimeMs - b.demoTimeMs)[0];
  const observe = (playerId: string): DistanceObservation => {
    const state = death && round.states.filter(s => s.playerId === playerId &&
      s.tick <= death.tick && s.demoFrame <= death.demoFrame && s.demoTimeMs <= death.demoTimeMs)
      .sort((a, b) => b.tick - a.tick || b.demoFrame - a.demoFrame || b.demoTimeMs - a.demoTimeMs)[0];
    if (!state || !death) return { playerId, availability: "missing" };
    const age = death.tick - state.tick;
    const valid = Number.isFinite(state.position.x) && Number.isFinite(state.position.y);
    return {
      playerId, availability: age > defaults.maxStateAgeTicks ? "stale" : valid ? "available" : "invalid_position",
      stateTick: state.tick, stateAgeTicks: age,
      stateAgeDemoTimeMs: death.demoTimeMs - state.demoTimeMs,
      temporalSemantics: "sampled_at_or_before_death",
      demoFrame: state.demoFrame, demoTimeMs: state.demoTimeMs,
      position: valid ? state.position : undefined, aliveAtSample: state.alive,
    };
  };
  const victim = death && round.players.find(p => p.id === death.victimId);
  const victimState = death ? observe(death.victimId) : undefined;
  const teammates = victim?.teamId ? round.players.filter(p => p.teamId === victim.teamId && p.id !== victim.id)
    .map(p => observe(p.id)) : [];
  if (victimState?.availability === "available") {
    for (const teammate of teammates) {
      if (teammate.availability === "available" && teammate.aliveAtSample) {
        teammate.distanceXY = distance(victimState.position!, teammate.position!);
      }
    }
  }
  const candidates = teammates.filter(t => t.distanceXY !== undefined)
    .sort((a, b) => a.distanceXY! - b.distanceXY! || a.playerId.localeCompare(b.playerId));
  const missing: string[] = [];
  if (death) {
    if (!victim?.teamId) missing.push("victim_team_unavailable");
    if (victimState?.availability !== "available") missing.push("victim_state_unavailable_or_stale");
    if (!teammates.length) missing.push("teammate_roster_unavailable");
    for (const t of teammates) if (t.availability !== "available") missing.push(`teammate_state:${t.playerId}:${t.availability}`);
    if (!candidates.length && !missing.length) missing.push("no_alive_teammate_observed_in_samples");
  }
  const assessment = !death ? "no_death_recorded"
    : missing.length ? "insufficient_data"
    : candidates[0].distanceXY! <= defaults.maxTradeDistance ? "within_distance_threshold" : "outside_distance_threshold";
  return {
    assessment, roundNumber: round.number,
    scope: "first_recorded_death_distance_only",
    config: { ...defaults, distanceMetric: "XY_euclidean_units" },
    death: death ? { tick: death.tick, demoFrame: death.demoFrame, demoTimeMs: death.demoTimeMs,
      victimId: death.victimId, attackerId: death.attackerId } : undefined,
    victimState, teammates, nearestObservedAliveTeammateId: candidates[0]?.playerId,
    missingDistanceEvidence: missing, shootingOpportunity: "unknown",
    unassessedShootingConditions: [
      "line_of_sight", "smoke_occlusion", "flash_effect", "facing_direction",
      "weapon_readiness", "navigation_path", "reaction_time", "player_intent",
    ],
    temporalScope: "sampled_positions_not_death_instant",
  };
}

function distance(a: PlayerState["position"], b: PlayerState["position"]): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function latestStateAt(
  states: PlayerState[],
  playerId: string,
  tick: number,
  maxAge: number,
): PlayerState | undefined {
  return states
    .filter((state) => state.playerId === playerId && state.tick <= tick)
    .sort((a, b) => b.tick - a.tick)
    .find((state) => tick - state.tick <= maxAge);
}

export function analyzeFirstDeathTradeability(
  round: RoundData,
  options: Partial<TradeabilityOptions> = {},
): Finding[] {
  const config = { ...defaults, ...options };
  const firstDeath = round.events
    .filter((event): event is EliminationEvent => event.type === "elimination")
    .sort((a, b) => a.tick - b.tick)[0];

  if (!firstDeath) return [];

  const victim = round.players.find((player) => player.id === firstDeath.victimId);
  if (!victim) return [];

  const victimState = latestStateAt(
    round.states,
    victim.id,
    firstDeath.tick,
    config.maxStateAgeTicks,
  );
  if (!victimState) return [];

  const teammateDistances = round.players
    .filter((player) => player.teamId === victim.teamId && player.id !== victim.id)
    .map((player) => latestStateAt(
      round.states,
      player.id,
      firstDeath.tick,
      config.maxStateAgeTicks,
    ))
    .filter((state): state is PlayerState => Boolean(state?.alive))
    .map((state) => ({
      playerId: state.playerId,
      distance: distance(victimState.position, state.position),
    }))
    .sort((a, b) => a.distance - b.distance);

  const nearest = teammateDistances[0];
  if (!nearest || nearest.distance <= config.maxTradeDistance) return [];

  return [{
    code: "FIRST_DEATH_NOT_TRADEABLE",
    severity: "high",
    title: "First death was outside trade range",
    summary: `Nearest teammate was ${Math.round(nearest.distance)} units away.`,
    evidence: [
      {
        tick: firstDeath.tick,
        metric: "nearest_teammate_distance",
        value: Math.round(nearest.distance),
        playerIds: [victim.id, nearest.playerId],
      },
      {
        tick: firstDeath.tick,
        metric: "trade_distance_threshold",
        value: config.maxTradeDistance,
        playerIds: [victim.id],
      },
    ],
  }];
}
