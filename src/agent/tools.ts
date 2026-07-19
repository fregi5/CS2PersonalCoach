import { analyzeFirstDeathTradeability } from "../analysis/tradeability.ts";
import type { Finding, MatchData } from "../domain/model.ts";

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
  { findings: Finding[] }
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

    return {
      findings: analyzeFirstDeathTradeability(round),
    };
  },
};
