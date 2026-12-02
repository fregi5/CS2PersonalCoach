import type { PlaybackSnapshot } from "./playback.ts";
import { activeGrenades, type RoundIndex, type RouteDisplayMode, type RoutePoint } from "./round-index.ts";
import type { RadarPosition, ReplayEvent, ReplayPlayerState, Vec3 } from "../../replay-types/src/index.ts";

export interface ReplayRouteView { slot: number; segments: RoutePoint[][] }
export interface ReplayEffectView { event: ReplayEvent; radar: RadarPosition }
export interface InformationMarkerView {
  enemyPlayerId: string;
  world?: Vec3;
  source: string;
  scope: string;
  lastKnownTick: number;
  informationAgeTicks: number;
  confidence: number;
  evidenceIds: string[];
  status?: string;
  activeSources?: string[];
}
export interface ReplayAuditoryContactView {
  contactId: string; approximateDirectionDegrees?: number; distanceBand?: "near" | "medium" | "far"; possibleAreaIds: string[];
  noticeability: "likely_noticed" | "possibly_noticed"; informationAgeTicks: number; confidence: number; evidenceIds: string[];
}
export interface ReplayScene {
  tick: number;
  players: ReplayPlayerState[];
  routes: ReplayRouteView[];
  projectiles: ReplayEffectView[];
  effects: ReplayEffectView[];
  highlights: ReplayEffectView[];
  informationMarkers?: InformationMarkerView[];
  possibleAreaIds?: string[];
  auditoryContacts?: ReplayAuditoryContactView[];
}

export interface ReplaySceneBuilder<TInput> { build(input: TInput): ReplayScene }
export interface OmniscientSceneInput { snapshot: PlaybackSnapshot; index: RoundIndex; routeMode: RouteDisplayMode; selectedSlot: number | null; events: ReplayEvent[] }
export class OmniscientSceneBuilder implements ReplaySceneBuilder<OmniscientSceneInput> {
  build(input: OmniscientSceneInput): ReplayScene {
    return buildOmniscientScene(input.snapshot, input.index, input.routeMode, input.selectedSlot, input.events);
  }
}

function beforeTick(points: RoutePoint[], tick: number): RoutePoint[] { let low = 0, high = points.length; while (low < high) { const mid = Math.floor((low + high) / 2); if (points[mid]!.tick <= tick) low = mid + 1; else high = mid; } return points.slice(0, low); }
export function buildOmniscientScene(snapshot: PlaybackSnapshot, index: RoundIndex, routeMode: RouteDisplayMode, selectedSlot: number | null, events: ReplayEvent[]): ReplayScene {
  const slots = routeMode === "hidden" ? [] : routeMode === "selected" ? (selectedSlot === null ? [] : [selectedSlot]) : [...index.routesByPlayer.keys()];
  const routes = slots.map(slot => ({ slot, segments: (index.routesByPlayer.get(slot) ?? []).map(segment => beforeTick(segment.points, snapshot.currentTick)).filter(points => points.length > 1) }));
  const recent = events.filter(event => event.radar && Math.abs(event.tick - snapshot.currentTick) <= 32).map(event => ({ event, radar: event.radar! }));
  const activeEffects = activeGrenades(index.grenadeIntervals, snapshot.currentTick).flatMap(interval => { const candidates = interval.events.filter(event => event.tick <= snapshot.currentTick && event.radar); const event = candidates.at(-1); return event && ["smoke_started", "fire_started"].includes(String(event.phase)) ? [{ event, radar: event.radar! }] : []; });
  return { tick: snapshot.currentTick, players: snapshot.interpolatedPlayers.filter(player => player.alive), routes, projectiles: recent.filter(item => item.event.type === "utility" && ["thrown", "bounce"].includes(String(item.event.phase))), effects: [...activeEffects, ...recent.filter(item => item.event.type === "utility")], highlights: recent.filter(item => ["damage", "elimination", "objective"].includes(item.event.type)) };
}
