import type { ReplayPlayer, ReplayRound } from "../../packages/replay-types/src/index.ts";
import type { InformationEvidence, KnownEnemyState, PlayerInformationState, TacticalGraph, TeamInformationState } from "./model.ts";
import { reachableAreas } from "./propagate-enemy-beliefs.ts";
import type { AuditoryInformationEvidence, AuditoryTrack } from "../sound/model.ts";

export interface PlayerInformationInput {
  tick: number;
  round: ReplayRound;
  observerPlayerId: string;
  players: ReplayPlayer[];
  evidence: InformationEvidence[];
  graph: TacticalGraph;
  tickRate: number;
  auditoryEvidence?: AuditoryInformationEvidence[];
  auditoryTracks?: AuditoryTrack[];
}

function roundTeams(round: ReplayRound, players: ReplayPlayer[]): Map<string, string> {
  const bySlot = new Map(players.map(player => [player.slot, player.id]));
  const teams = new Map<string, string>();
  for (const participant of round.participants ?? []) { const id = bySlot.get(participant.slot); if (id) teams.set(id, participant.teamId); }
  for (const player of players) if (!teams.has(player.id)) teams.set(player.id, player.teamId);
  return teams;
}

function deadPlayers(round: ReplayRound, players: ReplayPlayer[], tick: number): Set<string> {
  const bySlot = new Map(players.map(player => [player.slot, player.id]));
  return new Set(round.events.filter(event => event.type === "elimination" && event.tick <= tick).flatMap(event => {
    const id = event.victimSlot === undefined ? event.victimId : bySlot.get(event.victimSlot);
    return typeof id === "string" ? [id] : [];
  }));
}

function knownFromEvidence(evidence: InformationEvidence, tick: number, direct: boolean, graph: TacticalGraph, tickRate: number): KnownEnemyState | null {
  if (!evidence.enemyPlayerId) return null;
  const age = Math.max(0, tick - evidence.tick), elapsedMs = age * 1000 / Math.max(1, tickRate);
  const reachable = reachableAreas(evidence.areaId, elapsedMs, graph);
  const unavailable = [...evidence.unavailableContext];
  if (!evidence.areaId) unavailable.push("last known position did not resolve to a tactical polygon");
  if (graph.status === "unavailable") unavailable.push("tactical connection graph unavailable; possible areas remain conservative");
  if (reachable.usedProvisionalTravelTime) unavailable.push("possible-area expansion uses provisional travel times");
  if (reachable.excludedBoostConnection) unavailable.push("boost connections excluded because independent traversal is not guaranteed");
  return {
    enemyPlayerId: evidence.enemyPlayerId, lastKnownTick: evidence.tick,
    ...(evidence.areaId ? { lastKnownAreaId: evidence.areaId } : {}),
    ...(evidence.position ? { lastKnownPosition: { ...evidence.position } } : {}),
    source: direct ? evidence.source as KnownEnemyState["source"] : "teammate_inferred",
    scope: direct ? "directly_observed" : "possibly_shared_with_team",
    informationAgeTicks: age, possibleAreaIds: reachable.areaIds,
    confidence: Number(Math.max(0.2, evidence.confidence * (direct ? 1 : 0.65) * Math.max(0.35, 1 - elapsedMs / 30_000)).toFixed(4)),
    evidenceIds: [evidence.evidenceId],
    unavailableContext: [...new Set(direct ? unavailable : [...unavailable, "voice communication unavailable; teammate sharing is only possible, not confirmed"])],
  };
}

export function buildPlayerInformationState(input: PlayerInformationInput): PlayerInformationState {
  const teams = roundTeams(input.round, input.players), observerTeamId = teams.get(input.observerPlayerId) ?? "";
  const dead = deadPlayers(input.round, input.players, input.tick);
  const enemies = input.players.filter(player => teams.get(player.id) && teams.get(player.id) !== observerTeamId && !dead.has(player.id)).map(player => player.id).sort();
  const candidates = input.evidence.filter(item => item.roundNumber === input.round.roundNumber && item.tick <= input.tick && item.informedTeamId === observerTeamId && item.enemyPlayerId && enemies.includes(item.enemyPlayerId))
    .map(item => ({ item, direct: item.informedPlayerId === input.observerPlayerId }))
    .filter(value => value.direct || value.item.scope === "directly_observed")
    .sort((a, b) => a.item.tick - b.item.tick || Number(a.direct) - Number(b.direct) || a.item.evidenceId.localeCompare(b.item.evidenceId));
  const latest = new Map<string, { item: InformationEvidence; direct: boolean }>();
  for (const candidate of candidates) latest.set(candidate.item.enemyPlayerId!, candidate);
  const knownEnemies = [...latest.values()].flatMap(candidate => {
    const state = knownFromEvidence(candidate.item, input.tick, candidate.direct, input.graph, input.tickRate);
    return state ? [state] : [];
  }).sort((a, b) => a.enemyPlayerId.localeCompare(b.enemyPlayerId));
  const known = new Set(knownEnemies.map(enemy => enemy.enemyPlayerId));
  const auditoryContacts = (input.auditoryEvidence ?? []).filter(item => item.roundNumber === input.round.roundNumber && item.listenerPlayerId === input.observerPlayerId && item.tick <= input.tick && ["likely_noticed", "possibly_noticed"].includes(item.noticeability)).map(item => {
    const age = input.tick - item.tick;
    const possibleSourceAreaIds = [...new Set(item.possibleSourceAreaIds.flatMap(area => reachableAreas(area, age * 1000 / Math.max(1, input.tickRate), input.graph).areaIds))].sort();
    const track = (input.auditoryTracks ?? []).filter(value => value.roundNumber === input.round.roundNumber && value.listenerPlayerId === input.observerPlayerId && value.lastTick <= input.tick && value.evidenceIds.includes(item.evidenceId)).at(-1);
    return {
      contactId: `contact-${item.evidenceId}`, lastHeardTick: item.tick, informationAgeTicks: age, soundType: item.soundType, noticeability: item.noticeability,
      possibleSourceAreaIds, ...(item.approximateDirectionDegrees === undefined ? {} : { approximateDirectionDegrees: item.approximateDirectionDegrees }),
      ...(item.distanceBand === undefined ? {} : { distanceBand: item.distanceBand }), ...(track ? { inferredMovement: track.inferredMovement } : {}),
      possibleEnemyCountMin: item.possibleEnemyCountMin, confidence: item.confidence, evidenceIds: [item.evidenceId], unavailableContext: [...item.unavailableContext],
    };
  }).sort((a, b) => a.lastHeardTick - b.lastHeardTick || a.contactId.localeCompare(b.contactId));
  return {
    tick: input.tick, roundNumber: input.round.roundNumber, observerPlayerId: input.observerPlayerId, observerTeamId,
    knownEnemies, unknownEnemyIds: enemies.filter(id => !known.has(id)), auditoryContacts,
    evidenceIds: [...new Set([...knownEnemies.flatMap(enemy => enemy.evidenceIds), ...auditoryContacts.flatMap(contact => contact.evidenceIds)])].sort(),
  };
}

export function buildTeamInformationState(input: Omit<PlayerInformationInput, "observerPlayerId"> & { teamId: string }): TeamInformationState {
  const teams = roundTeams(input.round, input.players);
  const members = input.players.filter(player => teams.get(player.id) === input.teamId).map(player => player.id);
  const playerStates = members.map(observerPlayerId => buildPlayerInformationState({ ...input, observerPlayerId }));
  const direct = new Map<string, KnownEnemyState>(), shared = new Map<string, KnownEnemyState>();
  for (const state of playerStates) for (const enemy of state.knownEnemies) {
    const target = enemy.scope === "directly_observed" ? direct : shared;
    const prior = target.get(enemy.enemyPlayerId);
    if (!prior || enemy.lastKnownTick > prior.lastKnownTick || (enemy.lastKnownTick === prior.lastKnownTick && enemy.confidence > prior.confidence)) target.set(enemy.enemyPlayerId, enemy);
  }
  const directlyKnownByAtLeastOnePlayer = [...direct.values()].sort((a, b) => a.enemyPlayerId.localeCompare(b.enemyPlayerId));
  const possiblySharedKnowledge = [...shared.values()].sort((a, b) => a.enemyPlayerId.localeCompare(b.enemyPlayerId));
  const confidenceValues = directlyKnownByAtLeastOnePlayer.map(item => item.confidence);
  return {
    tick: input.tick, roundNumber: input.round.roundNumber, teamId: input.teamId,
    directlyKnownByAtLeastOnePlayer, possiblySharedKnowledge,
    confidence: confidenceValues.length ? Number((confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length).toFixed(4)) : 0,
    unavailableContext: ["voice communication unavailable; team knowledge is not an unconditional union"],
  };
}
