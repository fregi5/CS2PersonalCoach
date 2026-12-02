import { analyzeFirstDeathTradeability, assessFirstDeathDistance } from "../analysis/tradeability.ts";
import { analyzeFlashEffectiveness, buildRoundSceneFeatureV1 } from "../analysis/flash-effectiveness.ts";
import type { Finding, FlashEvaluation, RoundEvent, RoundSceneFeatureV1 } from "../domain/model.ts";
import { createTool } from "./tool-factory.ts";
import { getDeathContextTool } from "./death-context.ts";
import { analyzeFlashSupportTool } from "./flash-tool.ts";
import { getAnalysisCapabilitiesTool } from "./capability-tool.ts";
export { analyzeFlashSupportTool } from "./flash-tool.ts";
export { getAnalysisCapabilitiesTool } from "./capability-tool.ts";
export { getDeathContextTool } from "./death-context.ts";
import type { JsonSchema, ToolEvidenceReference } from "./tool-contract.ts";

export type { AgentTool, AgentToolContext, JsonSchema, ModelFunctionToolDefinition, ToolEvidence, ToolEvidenceReference, ToolStatus } from "./tool-contract.ts";
export { createTool, ToolInputValidationError } from "./tool-factory.ts";

const roundNumberInputSchema = {
  type: "object",
  properties: { roundNumber: { type: "integer", minimum: 1, description: "One-based official match round number." } },
  required: ["roundNumber"],
  additionalProperties: false,
} as const satisfies JsonSchema;

export interface RoundContextResult {
  roundNumber: number;
  status: "official" | "result_only" | "partial";
  tickRate: number;
  startTick: number;
  freezeEndTick: number;
  resultTick: number;
  officialEndTick: number;
  winnerTeamId: string;
  endReason?: number;
  teams: Array<{ teamId: string; sides: Array<"T" | "CT">; playerIds: string[]; playerNames: string[] }>;
  eventCounts: Record<RoundEvent["type"], number>;
  firstEliminationTick?: number;
  bomb: { planted: boolean; exploded: boolean; defused: boolean; plantTick?: number; site?: string };
}

export const getRoundContextTool = createTool<{ roundNumber: number }, RoundContextResult>({
  name: "get_round_context",
  description: "Query round facts including firstEliminationTick and evidence. Sufficient for first-kill timing questions; no tradeability call is needed. Event counts and bomb flags describe recorded events, not guaranteed completeness.",
  version: "get-round-context-v1.1",
  inputSchema: roundNumberInputSchema,
  handler(input, context) {
    const round = context.match.rounds.find(candidate => candidate.number === input.roundNumber);
    if (!round) return unavailableRound(input.roundNumber);
    const teamMap = new Map<string, { sides: Set<"T" | "CT">; playerIds: string[]; playerNames: string[] }>();
    for (const player of round.players) {
      const team = teamMap.get(player.teamId) ?? { sides: new Set<"T" | "CT">(), playerIds: [], playerNames: [] };
      if (player.side) team.sides.add(player.side);
      team.playerIds.push(player.id); team.playerNames.push(player.name); teamMap.set(player.teamId, team);
    }
    const eventCounts: RoundContextResult["eventCounts"] = { elimination: 0, damage: 0, utility: 0, objective: 0, weapon_fire: 0, flash: 0 };
    for (const event of round.events) eventCounts[event.type] += 1;
    const eliminations = round.events.filter(event => event.type === "elimination").sort(byClock);
    const objectives = round.events.filter(event => event.type === "objective").sort(byClock);
    const plant = objectives.find(event => event.action === "bomb_planted");
    const evidence: ToolEvidenceReference[] = [{ id: `round:${round.number}:boundaries`, roundNumber: round.number, tick: round.startTick, demoTimeMs: round.startDemoTimeMs, description: `Round ${round.number} starts at tick ${round.startTick} and has status ${round.status}.` }];
    if (eliminations[0]) evidence.push({ id: `round:${round.number}:first-elimination`, roundNumber: round.number, tick: eliminations[0].tick, demoTimeMs: eliminations[0].demoTimeMs, playerIds: [eliminations[0].attackerId, eliminations[0].victimId], description: `First elimination: ${eliminations[0].attackerId} killed ${eliminations[0].victimId}.` });
    return {
      result: {
        roundNumber: round.number, status: round.status, tickRate: round.tickRate, startTick: round.startTick,
        freezeEndTick: round.freezeEndTick, resultTick: round.resultTick, officialEndTick: round.officialEndTick,
        winnerTeamId: round.winnerTeamId, endReason: round.endReason,
        teams: [...teamMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([teamId, team]) => ({ teamId, sides: [...team.sides].sort(), playerIds: team.playerIds, playerNames: team.playerNames })),
        eventCounts, firstEliminationTick: eliminations[0]?.tick,
        bomb: { planted: Boolean(plant), exploded: objectives.some(event => event.action === "bomb_exploded"), defused: objectives.some(event => event.action === "bomb_defused"), plantTick: plant?.tick, site: plant?.site },
      },
      evidence, confidence: 1,
      limitations: [
        "Bomb flags and event counts describe recorded events only. False means not recorded, not proof of non-occurrence.",
        "Official round status does not guarantee event completeness.",
        ...(round.status === "official" ? [] : [`Round lifecycle status is ${round.status}; end boundaries may be incomplete.`]),
      ],
    };
  },
});

const eventTypes = ["elimination", "damage", "utility", "objective", "weapon_fire", "flash"] as const;
export interface EventTimelineInput { roundNumber: number; fromTick?: number; toTick?: number; eventTypes?: RoundEvent["type"][] }
export interface EventTimelineResult { roundNumber: number; fromTick: number; toTick: number; events: RoundEvent[]; totalRoundEvents: number; matchedEventCount: number }

export const getEventTimelineTool = createTool<EventTimelineInput, EventTimelineResult>({
  name: "get_event_timeline",
  description: "Return canonical tactical events for a round or bounded tick window. Events preserve original clocks; no tactical causality is inferred.",
  version: "get-event-timeline-v1",
  inputSchema: {
    type: "object",
    properties: {
      roundNumber: { type: "integer", minimum: 1 }, fromTick: { type: "integer", minimum: 0 }, toTick: { type: "integer", minimum: 0 },
      eventTypes: { type: "array", items: { type: "string", enum: eventTypes }, minItems: 1, maxItems: eventTypes.length },
    },
    required: ["roundNumber"], additionalProperties: false,
  },
  handler(input, context) {
    const round = context.match.rounds.find(candidate => candidate.number === input.roundNumber);
    if (!round) return unavailableRound(input.roundNumber);
    const fromTick = input.fromTick ?? round.startTick, toTick = input.toTick ?? round.endTick;
    if (fromTick > toTick) throw new Error("fromTick must be less than or equal to toTick.");
    const allowed = input.eventTypes ? new Set(input.eventTypes) : null;
    const events = round.events.filter(event => event.tick >= fromTick && event.tick <= toTick && (!allowed || allowed.has(event.type))).sort(byClock);
    return {
      result: { roundNumber: round.number, fromTick, toTick, events, totalRoundEvents: round.events.length, matchedEventCount: events.length },
      evidence: events.map((event, index) => ({ id: `round:${round.number}:event:${event.tick}:${event.demoFrame}:${index}`, roundNumber: round.number, tick: event.tick, demoTimeMs: event.demoTimeMs, playerIds: eventPlayerIds(event), description: describeEvent(event) })),
      confidence: 1, limitations: [],
    };
  },
});

export type TradeabilityResult = ReturnType<typeof assessFirstDeathDistance>;
export const analyzeTradeabilityTool = createTool<{ roundNumber: number }, TradeabilityResult>({
  name: "analyze_tradeability",
  description: "Investigate first-death support distance only when the question concerns support or tradeability. Do not use for first-kill timing queries. This is not proof of LOS, reaction time, or intent.",
  version: "analyze-tradeability-v3", inputSchema: roundNumberInputSchema,
  handler(input, context) {
    const round = context.match.rounds.find(candidate => candidate.number === input.roundNumber);
    if (!round) return unavailableRound(input.roundNumber);
    const result = assessFirstDeathDistance(round);
    const observations = [result.victimState, ...result.teammates].filter(
      (item): item is NonNullable<typeof item> => item !== undefined);
    for (const item of observations) {
      if (item.stateTick !== undefined) {
        item.evidenceId = `${context.match.id}:round:${round.number}:state:${item.playerId}:${item.stateTick}:${item.demoFrame}`;
      }
    }
    for (const item of result.teammates) {
      if (item.distanceXY !== undefined && item.evidenceId && result.victimState?.evidenceId) {
        item.distanceEvidenceIds = [result.victimState.evidenceId, item.evidenceId];
      }
    }
    return {
      status: result.assessment === "insufficient_data" ? "insufficient_data" : "success",
      result,
      evidence: result.death ? [
        { id: `${context.match.id}:round:${round.number}:first-death`, roundNumber: round.number,
          tick: result.death.tick, demoTimeMs: result.death.demoTimeMs,
          playerIds: [result.death.victimId, result.death.attackerId], description: "First recorded death; distance screening reference event." },
        ...[result.victimState!, ...result.teammates].filter(item => item.stateTick !== undefined).map(item => ({
          id: item.evidenceId!,
          roundNumber: round.number, tick: item.stateTick, demoTimeMs: item.demoTimeMs,
          playerIds: [item.playerId], description: JSON.stringify(item),
        })),
      ] : [],
      limitations: ["Distance uses sampled XY positions, not navigation paths. Alive status is at sample time; same-frame event order is unresolved.",
        "Missing or stale teammate states prevent a complete distance assessment. No death recorded is not proof of no deaths.",
        "Within threshold does not prove tradeability; outside threshold does not prove impossible support.",
        "Does not verify LOS, smoke, facing direction, weapon readiness, reaction time, or player intent."],
    };
  },
});

export const analyzeRoundTool = createTool<{ roundNumber: number }, { findings: Finding[]; findingRanking: { primary?: Finding; secondary: Finding[] }; flashEvaluations: FlashEvaluation[]; roundSceneFeature: RoundSceneFeatureV1 }>({
  name: "analyze_round", description: "Run the legacy deterministic analyzer bundle for one round.", version: "analyze-round-v1", inputSchema: roundNumberInputSchema,
  handler(input, context) {
    const round = context.match.rounds.find(candidate => candidate.number === input.roundNumber);
    if (!round) return unavailableRound(input.roundNumber);
    const flashEvaluations = analyzeFlashEffectiveness(round), findings = rankRoundFindings(analyzeFirstDeathTradeability(round));
    return { result: { findings, findingRanking: rankRoundFindingSet(findings), flashEvaluations, roundSceneFeature: buildRoundSceneFeatureV1(flashEvaluations) }, limitations: ["Legacy fixed analyzer bundle; prefer focused tools in an agent loop."] };
  },
});

export const foundationalTools = Object.freeze([getRoundContextTool, getEventTimelineTool, analyzeTradeabilityTool, getDeathContextTool, analyzeFlashSupportTool, getAnalysisCapabilitiesTool] as const);

export function rankRoundFindings(findings: Finding[]): Finding[] {
  const severity = { high: 0, medium: 1, low: 2 } as const;
  return [...findings].sort((a, b) => severity[a.severity] - severity[b.severity] || a.code.localeCompare(b.code)).slice(0, 3);
}
export function rankRoundFindingSet(findings: Finding[]): { primary?: Finding; secondary: Finding[] } { const ranked = rankRoundFindings(findings); return { primary: ranked[0], secondary: ranked.slice(1, 3) }; }

function unavailableRound(roundNumber: number) { return { status: "unavailable" as const, limitations: [`Round ${roundNumber} was not found in this match.`] }; }
function byClock(a: RoundEvent, b: RoundEvent): number { return a.tick - b.tick || a.demoFrame - b.demoFrame || a.demoTimeMs - b.demoTimeMs; }
function eventPlayerIds(event: RoundEvent): string[] {
  if (event.type === "elimination") return [event.attackerId, event.victimId, ...(event.assisterId ? [event.assisterId] : [])];
  if (event.type === "damage") return [event.attackerId, event.victimId];
  if (event.type === "flash") return [...(event.attackerId ? [event.attackerId] : []), event.victimId];
  if (event.type === "utility") return [...new Set([event.playerId, event.throwerId].filter((id): id is string => Boolean(id)))];
  return event.playerId ? [event.playerId] : [];
}
function describeEvent(event: RoundEvent): string {
  if (event.type === "elimination") return `${event.attackerId} eliminated ${event.victimId}.`;
  if (event.type === "damage") return `${event.attackerId} dealt ${event.amount} damage to ${event.victimId}.`;
  if (event.type === "utility") return `${event.utilityKind} ${event.phase}.`;
  if (event.type === "objective") return `${event.action}${event.site ? ` at ${event.site}` : ""}.`;
  if (event.type === "weapon_fire") return `${event.playerId} fired ${event.weapon}.`;
  return `${event.victimId} was flashed for ${event.durationMs} ms.`;
}
