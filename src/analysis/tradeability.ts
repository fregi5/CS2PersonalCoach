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
