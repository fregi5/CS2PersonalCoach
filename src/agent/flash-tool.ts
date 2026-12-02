import { analyzeFlashEffectiveness, FLASH_ANALYSIS_VERSION, FLASH_EFFECTIVENESS_V1_CONFIG } from "../analysis/flash-effectiveness.ts";
import type { MatchData } from "../domain/model.ts";
import { createTool, ToolInputValidationError } from "./tool-factory.ts";

interface FlashInput {
  roundNumber: number;
  fromTick?: number;
  toTick?: number;
  playerId?: string;
  offset?: number;
  limit?: number;
}

export function buildFlashReport(input: FlashInput, match: MatchData) {
  const round = match.rounds.find(r => r.number === input.roundNumber);
  if (!round) return undefined;
  const fromTick = input.fromTick ?? round.startTick, toTick = input.toTick ?? round.endTick;
  if (fromTick > toTick) throw new ToolInputValidationError("fromTick must be <= toTick.");
  if (!Number.isFinite(round.tickRate) || round.tickRate <= 0) throw new ToolInputValidationError("Round tickRate is invalid.");
  // Analyze the full round first so window filtering does not cut correlation evidence.
  const radarRecordsAvailable = Array.isArray(round.engineSpottedTransitions);
  const analysisRound = radarRecordsAvailable ? round : { ...round, engineSpottedTransitions: [] };
  const selected = analyzeFlashEffectiveness(analysisRound).filter(e => e.popTick >= fromTick && e.popTick <= toTick &&
    (input.playerId === undefined || e.throwerId === input.playerId || e.victimImpacts.some(v => v.victimId === input.playerId)));
  const offset = input.offset ?? 0, limit = input.limit ?? 10;
  const evaluations = selected.slice(offset, offset + limit).map(e => {
    const ref = (id: string) => `${match.id}:round:${round.number}:flash-evidence:${encodeURIComponent(e.id)}:${encodeURIComponent(id)}`;
    return {
      id: `${match.id}:${e.id}`, flashId: e.flashId, throwerId: e.throwerId, popTick: e.popTick,
      position: e.position,
      heuristicAssessment: {
        label: e.primary, tags: e.tags,
        enemyImpactScore: e.enemyImpactScore, teammateCostScore: e.teammateCostScore,
        exploitationScore: e.exploitationScore,
        semantics: "uncalibrated_rule_scores_not_probabilities_or_causal_verdicts",
      },
      victimImpacts: e.victimImpacts.map(v => ({ ...v, evidenceIds: v.evidenceIds.map(ref),
        flashEndTickSemantics: "estimated_from_recorded_duration_and_tick_rate_not_full_white_end" })),
      evidenceIds: e.evidenceIds.map(ref),
      evidence: e.evidence.map(item => ({
        ...item, id: ref(item.id),
        sourceKind: item.evidenceType === "engine_spotted" ? "engine_spotted_transition" : "canonical_event",
        source: item.evidenceType === "engine_spotted"
          ? analysisRound.engineSpottedTransitions[item.sourceIndex] : round.events[item.sourceIndex],
      })),
      limitations: e.limitations,
    };
  });
  return {
    roundNumber: round.number, roundStatus: round.status, radarRecordsAvailable, fromTick, toTick,
    filterSemantics: "inclusive_pop_tick_window; player_matches_thrower_or_affected_player",
    retrospective: true, analyzerVersion: FLASH_ANALYSIS_VERSION, config: FLASH_EFFECTIVENESS_V1_CONFIG,
    observation: selected.length ? "recorded_flashes_found" : "no_matching_flash_recorded",
    matchedFlashCount: selected.length, offset, limit,
    hasMore: offset + evaluations.length < selected.length,
    nextOffset: offset + evaluations.length < selected.length ? offset + evaluations.length : undefined,
    evaluations,
  };
}

export const analyzeFlashSupportTool = createTool<FlashInput, NonNullable<ReturnType<typeof buildFlashReport>>>({
  name: "analyze_flash_support",
  description: "Inspect recorded flash effects and later contact timing. Reuses deterministic flash rules; labels/scores are heuristic, not proof a flash caused a kill or prevented one. Optional window filters popTick (not overlap); contacts may occur outside it. playerId matches thrower or flashed player. Check hasMore. No recorded flash does not prove no flash support.",
  version: "analyze-flash-support-v1",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["roundNumber"],
    properties: {
      roundNumber: { type: "integer", minimum: 1 },
      fromTick: { type: "integer", minimum: 0 }, toTick: { type: "integer", minimum: 0 },
      playerId: { type: "string" },
      offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 20 },
    },
  },
  handler(input, context) {
    const result = buildFlashReport(input, context.match);
    if (!result) return { status: "unavailable", limitations: ["Round not found."] };
    const insufficient = !result.radarRecordsAvailable || result.matchedFlashCount === 0 || result.roundStatus === "partial" ||
      result.evaluations.some(e => !e.victimImpacts.length || e.victimImpacts.some(v => v.relation === "unknown"));
    return {
      status: insufficient ? "insufficient_data" : "success", result,
      evidence: result.evaluations.flatMap(e => e.evidence.map(item => ({
        id: item.id, roundNumber: result.roundNumber, tick: item.tick, demoTimeMs: item.demoTimeMs,
        playerIds: [item.playerId, item.enemyId].filter((id): id is string => Boolean(id)),
        description: JSON.stringify(item),
      }))),
      limitations: [
        ...(!result.radarRecordsAvailable ? ["Engine-spotted collection is missing in this canonical input; radar contacts could not be assessed (not zero contacts)."] : []),
        "Flash duration is engine-recorded affected time, not exact full-white time; maxAlpha is unavailable.",
        "Heuristic labels such as effective/harmful describe rule matches, not causal truth or calibrated quality.",
        "Contact may include engine-spotted radar evidence, which is not LOS or proof of seeing the enemy.",
        "This is retrospective analysis, not the player's knowledge at the time. Contacts may occur after the requested pop window.",
        "Missing victim records, unresolved projectile correlation and stale states remain limitations; absent records do not prove absent support.",
        "Not a geometry, smoke, weapon-readiness or shooting-opportunity assessment.",
      ],
    };
  },
});
