import type { MatchData, RoundEvent } from "../domain/model.ts";
import { createTool, ToolInputValidationError } from "./tool-factory.ts";

export interface DeathContextInput {
  roundNumber: number;
  deathEventIndex?: number;
  victimId?: string;
  beforeMs?: number;
  afterMs?: number;
  offset?: number;
  limit?: number;
}

export function buildDeathContext(input: DeathContextInput, match: MatchData) {
  const round = match.rounds.find(r => r.number === input.roundNumber);
  if (!round) return undefined;
  const eventId = (index: number) => `${match.id}:round:${round.number}:canonical-event:${index}`;
  const indexed = round.events.map((event, sourceIndex) => ({ event, sourceIndex }));
  const deaths = indexed.filter(item => item.event.type === "elimination")
    .sort((a, b) => a.event.tick - b.event.tick || a.event.demoFrame - b.event.demoFrame ||
      a.event.demoTimeMs - b.event.demoTimeMs || a.sourceIndex - b.sourceIndex);
  let candidates = deaths.filter(item => item.event.type === "elimination" &&
    (input.victimId === undefined || item.event.victimId === input.victimId));
  if (input.deathEventIndex !== undefined) {
    const selected = indexed[input.deathEventIndex];
    if (!selected || selected.event.type !== "elimination") {
      throw new ToolInputValidationError("deathEventIndex must reference a canonical elimination event.");
    }
    if (input.victimId !== undefined && selected.event.victimId !== input.victimId) {
      throw new ToolInputValidationError("victimId does not match deathEventIndex.");
    }
    candidates = [selected];
  } else if (input.victimId === undefined && candidates.length) {
    // Equal-clock deaths are ambiguous, not causally ordered by array index.
    const first = candidates[0].event;
    candidates = candidates.filter(c => c.event.tick === first.tick &&
      c.event.demoFrame === first.demoFrame && c.event.demoTimeMs === first.demoTimeMs);
  }
  const selection = candidates.length === 0 ? "no_matching_death_recorded"
    : candidates.length > 1 ? "ambiguous_death" : "selected";
  const selected = selection === "selected" ? candidates[0] : undefined;
  const death = selected?.event.type === "elimination" ? selected.event : undefined;
  const beforeMs = input.beforeMs ?? 3000, afterMs = input.afterMs ?? 2000;
  const fromDemoTimeMs = death ? Math.max(round.startDemoTimeMs, death.demoTimeMs - beforeMs) : undefined;
  const toDemoTimeMs = death ? death.demoTimeMs + afterMs : undefined;
  const matching = death ? indexed.filter(({ event }) =>
    event.demoTimeMs >= fromDemoTimeMs! && event.demoTimeMs <= toDemoTimeMs!)
    .sort((a, b) => a.event.demoTimeMs - b.event.demoTimeMs || a.event.tick - b.event.tick ||
      a.event.demoFrame - b.event.demoFrame || a.sourceIndex - b.sourceIndex) : [];
  const offset = input.offset ?? 0, limit = input.limit ?? 60;
  const events = matching.slice(offset, offset + limit).map(item => ({
    ...item, evidenceId: eventId(item.sourceIndex),
    relativeDemoTimeMs: item.event.demoTimeMs - death!.demoTimeMs,
  }));
  // Victim and attacker only: these snapshots are retrospective world truth.
  const participantIds = death ? [...new Set([death.victimId, death.attackerId])].filter(Boolean) : [];
  const states = participantIds.map(playerId => {
    const state = round.states.map((state, sourceIndex) => ({ state, sourceIndex }))
      .filter(({ state }) => state.playerId === playerId && state.tick <= death!.tick &&
        state.demoFrame <= death!.demoFrame && state.demoTimeMs <= death!.demoTimeMs)
      .sort((a, b) => b.state.tick - a.state.tick || b.state.demoFrame - a.state.demoFrame ||
        b.state.demoTimeMs - a.state.demoTimeMs || a.sourceIndex - b.sourceIndex)[0];
    return {
      playerId, player: round.players.find(p => p.id === playerId),
      availability: !state ? "missing" : death!.tick - state.state.tick > 16 ? "stale" : "available",
      state: state?.state, sourceIndex: state?.sourceIndex,
      evidenceId: state ? `${match.id}:round:${round.number}:canonical-state:${state.sourceIndex}` : undefined,
      stateAgeTicks: state ? death!.tick - state.state.tick : undefined,
      stateAgeDemoTimeMs: state ? death!.demoTimeMs - state.state.demoTimeMs : undefined,
    };
  });
  return {
    roundNumber: round.number, selection,
    candidates: candidates.slice(0, 20).map(c => ({ sourceIndex: c.sourceIndex, evidenceId: eventId(c.sourceIndex), event: c.event })),
    candidateCount: candidates.length, candidatesTruncated: candidates.length > 20,
    death: selected ? { ...selected, evidenceId: eventId(selected.sourceIndex) } : undefined,
    window: { beforeMs, afterMs, fromDemoTimeMs, toDemoTimeMs, semantics: "inclusive_demo_time_round_scoped" },
    eventScope: "all_recorded_round_events_in_window_not_proven_related",
    events, matchedEventCount: matching.length, offset, limit,
    hasMore: offset + events.length < matching.length,
    nextOffset: offset + events.length < matching.length ? offset + events.length : undefined,
    states, stateMaxAgeTicks: 16,
    stateSemantics: "victim_and_attacker_samples_at_or_before_death_world_truth_not_player_knowledge",
    roundStatus: round.status,
  };
}

function playerIds(event: RoundEvent): string[] {
  if (event.type === "damage" || event.type === "elimination") return [event.attackerId, event.victimId].filter(Boolean);
  if (event.type === "flash") return [event.attackerId, event.victimId].filter((id): id is string => Boolean(id));
  if (event.type === "utility") return [...new Set([event.throwerId, event.playerId].filter((id): id is string => Boolean(id)))];
  return event.playerId ? [event.playerId] : [];
}

export const getDeathContextTool = createTool<DeathContextInput, NonNullable<ReturnType<typeof buildDeathContext>>>({
  name: "get_death_context",
  description: "Investigate recorded events around a death, with victim/attacker sampled states. Default: first recorded death, 3s before/2s after. Use canonical deathEventIndex to select a specific death; victimId may be ambiguous. Window events include unrelated players; order does not prove cause or actual trade. Paginate with offset/limit when hasMore=true.",
  version: "get-death-context-v1",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["roundNumber"],
    properties: {
      roundNumber: { type: "integer", minimum: 1 },
      deathEventIndex: { type: "integer", minimum: 0, description: "Original zero-based index in round.events; use returned sourceIndex, never guess." },
      victimId: { type: "string" },
      beforeMs: { type: "integer", minimum: 0, maximum: 10000 },
      afterMs: { type: "integer", minimum: 0, maximum: 10000 },
      offset: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    },
  },
  handler(input, context) {
    const result = buildDeathContext(input, context.match);
    if (!result) return { status: "unavailable", limitations: ["Round not found."] };
    const entries = [...result.candidates, ...result.events];
    const evidence = [...new Map(entries.map(item => [item.evidenceId, {
      id: item.evidenceId, roundNumber: input.roundNumber, tick: item.event.tick,
      demoTimeMs: item.event.demoTimeMs, playerIds: playerIds(item.event),
      description: JSON.stringify({ sourceIndex: item.sourceIndex, event: item.event }),
    }])).values()];
    for (const observation of result.states) {
      if (observation.state && observation.evidenceId) evidence.push({
        id: observation.evidenceId, roundNumber: input.roundNumber, tick: observation.state.tick,
        demoTimeMs: observation.state.demoTimeMs, playerIds: [observation.playerId],
        description: JSON.stringify(observation),
      });
    }
    return {
      status: result.selection !== "selected" || result.states.some(s => s.availability !== "available")
        ? "insufficient_data" : "success",
      result, evidence,
      limitations: [
        "No matching death means not recorded, not proof of absence. Ambiguous selection requires an explicit event index.",
        "Window is restricted to this round; missing events and partial rounds may leave gaps. Check hasMore.",
        "All window events are contextual candidates, not proof of involvement, causality, or a successful trade.",
        "States are sampled world truth, not player knowledge or exact death-instant observations. Same-clock event order is unresolved.",
        "Does not evaluate LOS, map control, communication, intent or tactical correctness.",
      ],
    };
  },
});
