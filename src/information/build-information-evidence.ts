import type { ReplayPlayer, ReplayRound, RawPerceptionRound, Vec3 } from "../../packages/replay-types/src/index.ts";
import type { InformationEvidence } from "./model.ts";

export interface InformationEvidenceInput {
  round: ReplayRound;
  perception: RawPerceptionRound;
  players: ReplayPlayer[];
  resolveArea?: (position: Vec3) => string | undefined;
}

function stablePart(value: string): string { return encodeURIComponent(value).replaceAll("%", "_"); }
function stateAtOrBefore(round: ReplayRound, slot: number, tick: number): Vec3 | undefined {
  for (let index = round.frames.length - 1; index >= 0; index--) {
    const frame = round.frames[index]!;
    if (frame.tick > tick) continue;
    const state = frame.players.find(player => player.slot === slot);
    if (state?.world && "z" in state.world) return { ...state.world };
  }
  return undefined;
}

export function buildInformationEvidence(input: InformationEvidenceInput): InformationEvidence[] {
  const bySlot = new Map(input.players.map(player => [player.slot, player]));
  const teamBySlot = new Map(input.round.participants?.map(participant => [participant.slot, participant.teamId]) ?? []);
  const output: InformationEvidence[] = [];
  input.perception.spottedTransitions.forEach((transition, index) => {
    if (transition.synthetic) return;
    const observer = transition.observerSlot === undefined ? undefined : bySlot.get(transition.observerSlot);
    const target = transition.targetSlot === undefined ? undefined : bySlot.get(transition.targetSlot);
    const observerId = observer?.id ?? transition.observerId, targetId = target?.id ?? transition.targetId;
    const informedTeamId = transition.observerTeamId ?? (transition.observerSlot === undefined ? undefined : teamBySlot.get(transition.observerSlot)) ?? observer?.teamId;
    if (!observerId || !targetId || !informedTeamId) return;
    const position = transition.targetWorld ?? (transition.targetSlot === undefined ? undefined : stateAtOrBefore(input.round, transition.targetSlot, transition.tick));
    output.push({
      evidenceId: `info-r${input.round.roundNumber}-t${transition.tick}-${stablePart(observerId)}-${stablePart(targetId)}-spotted`,
      tick: transition.tick, roundNumber: input.round.roundNumber, informedTeamId, informedPlayerId: observerId, enemyPlayerId: targetId,
      ...(position ? { position, areaId: input.resolveArea?.(position) } : {}),
      source: "engine_spotted_radar", scope: "directly_observed", confidence: position ? 0.9 : 0.75, active: transition.spotted,
      sourceEventIds: [`raw-spotted-r${input.round.roundNumber}-i${index}`],
      unavailableContext: ["engineSpotted is not FOV or line-of-sight", ...(position ? ["target position is sampled at or before the spotted transition", ...(input.resolveArea && !input.resolveArea(position) ? ["last known position did not resolve to a tactical polygon"] : [])] : ["target position unavailable"])],
    });
  });
  input.round.events.forEach((event, index) => {
    if (event.type !== "damage" || event.attackerSlot === undefined || event.victimSlot === undefined || event.attackerSlot === event.victimSlot) return;
    const attacker = bySlot.get(event.attackerSlot), victim = bySlot.get(event.victimSlot);
    const attackerTeam = teamBySlot.get(event.attackerSlot) ?? attacker?.teamId, victimTeam = teamBySlot.get(event.victimSlot) ?? victim?.teamId;
    if (!attacker || !victim || !attackerTeam || !victimTeam || attackerTeam === victimTeam) return;
    const victimPosition = event.world && "z" in event.world ? { ...event.world } : stateAtOrBefore(input.round, event.victimSlot, event.tick);
    output.push({
      evidenceId: `info-r${input.round.roundNumber}-t${event.tick}-${stablePart(attacker.id)}-${stablePart(victim.id)}-damage-dealt`,
      tick: event.tick, roundNumber: input.round.roundNumber, informedTeamId: attackerTeam, informedPlayerId: attacker.id, enemyPlayerId: victim.id,
      ...(victimPosition ? { position: victimPosition, areaId: input.resolveArea?.(victimPosition) } : {}),
      source: "damage_dealt", scope: "directly_observed", confidence: victimPosition ? 0.8 : 0.65,
      sourceEventIds: [`canonical-event-r${input.round.roundNumber}-i${index}`], unavailableContext: ["exact FOV, LOS, smoke and communication unavailable"],
    });
    output.push({
      evidenceId: `info-r${input.round.roundNumber}-t${event.tick}-${stablePart(victim.id)}-${stablePart(attacker.id)}-damage-received`,
      tick: event.tick, roundNumber: input.round.roundNumber, informedTeamId: victimTeam, informedPlayerId: victim.id, enemyPlayerId: attacker.id,
      source: "damage_received", scope: "directly_observed", confidence: 0.5,
      sourceEventIds: [`canonical-event-r${input.round.roundNumber}-i${index}`],
      unavailableContext: ["damage confirms contact but does not provide a reliable attacker position", "exact FOV, LOS, smoke and communication unavailable"],
    });
  });
  return output.sort((a, b) => a.tick - b.tick || a.evidenceId.localeCompare(b.evidenceId));
}
