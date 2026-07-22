import { analyzeFirstDeathTradeability } from "../analysis/tradeability.ts";
import { analyzeFlashEffectiveness, buildRoundSceneFeatureV1 } from "../analysis/flash-effectiveness.ts";
import type { Finding, FlashEvaluation, MatchData, RoundSceneFeatureV1 } from "../domain/model.ts";

export interface AgentToolContext {
  match: MatchData;
}

export interface AgentTool<TInput, TOutput> {
  name: string;
  description: string;
  execute(input: TInput, context: AgentToolContext): Promise<TOutput>;
}

export const analyzeRoundTool: AgentTool<
  { roundNumber: number },
  { findings: Finding[]; findingRanking: { primary?: Finding; secondary: Finding[] }; flashEvaluations: FlashEvaluation[]; roundSceneFeature: RoundSceneFeatureV1 }
> = {
  name: "analyze_round",
  description: "Run deterministic tactical analyzers for one round.",
  async execute(input, context) {
    const round = context.match.rounds.find(
      (candidate) => candidate.number === input.roundNumber,
    );

    if (!round) {
      throw new Error(`Round ${input.roundNumber} was not found.`);
    }

    const flashEvaluations = analyzeFlashEffectiveness(round);
    const findings = rankRoundFindings(analyzeFirstDeathTradeability(round));
    return { findings, findingRanking: rankRoundFindingSet(findings), flashEvaluations, roundSceneFeature: buildRoundSceneFeatureV1(flashEvaluations) };
  },
};

export function rankRoundFindings(findings: Finding[]): Finding[] {
  const severity = { high: 0, medium: 1, low: 2 } as const;
  return [...findings].sort((a, b) => severity[a.severity] - severity[b.severity] || a.code.localeCompare(b.code)).slice(0, 3);
}

export function rankRoundFindingSet(findings: Finding[]): { primary?: Finding; secondary: Finding[] } {
  const ranked = rankRoundFindings(findings);
  return { primary: ranked[0], secondary: ranked.slice(1, 3) };
}
