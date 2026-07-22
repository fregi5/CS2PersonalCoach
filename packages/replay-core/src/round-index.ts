import type { ReplayEvent, ReplayFrame, ReplayPlayerState, ReplayRound } from "../../replay-types/src/index.ts";

export type RouteDisplayMode = "all" | "selected" | "hidden";
export interface StateBracket { previous: ReplayPlayerState | null; next: ReplayPlayerState | null; previousFrame: ReplayFrame | null; nextFrame: ReplayFrame | null }
export interface RoutePoint { tick: number; timeMs: number; state: ReplayPlayerState }
export interface RouteSegment { slot: number; points: RoutePoint[] }
export interface RoundIndex {
  statesByPlayer: Map<number, Array<{ frame: ReplayFrame; state: ReplayPlayerState }>>;
  eventsByType: Map<string, ReplayEvent[]>;
  eventsByPlayer: Map<number, ReplayEvent[]>;
  routesByPlayer: Map<number, RouteSegment[]>;
  grenadeIntervals: GrenadeInterval[];
  eventCount: number;
  stateCount: number;
}

const eventSlots = (event: ReplayEvent): number[] => [...new Set([event.playerSlot, event.attackerSlot, event.victimSlot, event.assisterSlot, event.throwerSlot].filter((slot): slot is number => typeof slot === "number"))];

export function buildRoundIndex(round: ReplayRound, options: { maxRouteGapMs?: number; teleportDistance?: number } = {}): RoundIndex {
  const maxGap = options.maxRouteGapMs ?? 600, teleport = options.teleportDistance ?? 180;
  const statesByPlayer = new Map<number, Array<{ frame: ReplayFrame; state: ReplayPlayerState }>>(), eventsByType = new Map<string, ReplayEvent[]>(), eventsByPlayer = new Map<number, ReplayEvent[]>();
  let stateCount = 0;
  for (const frame of round.frames) for (const state of frame.players) { const list = statesByPlayer.get(state.slot) ?? []; list.push({ frame, state }); statesByPlayer.set(state.slot, list); stateCount++; }
  for (const event of round.events) { const type = eventsByType.get(event.type) ?? []; type.push(event); eventsByType.set(event.type, type); for (const slot of eventSlots(event)) { const list = eventsByPlayer.get(slot) ?? []; list.push(event); eventsByPlayer.set(slot, list); } }
  const routesByPlayer = new Map<number, RouteSegment[]>();
  for (const [slot, entries] of statesByPlayer) {
    const segments: RouteSegment[] = []; let points: RoutePoint[] = [];
    for (const entry of entries) {
      const point = { tick: entry.frame.tick, timeMs: entry.frame.timeMs ?? 0, state: entry.state }, prior = points.at(-1);
      const levelChanged = prior && prior.state.radar.level !== point.state.radar.level;
      const broken = prior && (!prior.state.alive || !point.state.alive || point.timeMs - prior.timeMs > maxGap || Math.hypot(point.state.radar.x - prior.state.radar.x, point.state.radar.y - prior.state.radar.y) > teleport || levelChanged);
      if (broken && points.length) { segments.push({ slot, points }); points = []; }
      points.push(point);
      if (!point.state.alive) { segments.push({ slot, points }); points = []; }
    }
    if (points.length) segments.push({ slot, points }); routesByPlayer.set(slot, segments);
  }
  return { statesByPlayer, eventsByType, eventsByPlayer, routesByPlayer, grenadeIntervals: buildGrenadeIntervals(round.events), eventCount: round.events.length, stateCount };
}

export function findStateBracket(entries: Array<{ frame: ReplayFrame; state: ReplayPlayerState }>, tick: number): StateBracket {
  if (!entries.length) return { previous: null, next: null, previousFrame: null, nextFrame: null };
  let low = 0, high = entries.length;
  while (low < high) { const mid = Math.floor((low + high) / 2); if (entries[mid]!.frame.tick <= tick) low = mid + 1; else high = mid; }
  const previous = entries[low - 1] ?? null, next = entries[low] ?? null;
  return { previous: previous?.state ?? null, next: next?.state ?? null, previousFrame: previous?.frame ?? null, nextFrame: next?.frame ?? null };
}

export function filterEvents(events: ReplayEvent[], categories: Set<string>, selectedSlot: number | null, relatedOnly: boolean): ReplayEvent[] {
  return events.filter(event => (categories.size === 0 || categories.has(event.type)) && (!relatedOnly || selectedSlot === null || eventSlots(event).includes(selectedSlot)));
}

export function visibleRouteSlots(mode: RouteDisplayMode, selectedSlot: number | null, allSlots: number[]): number[] {
  if (mode === "hidden") return [];
  if (mode === "selected") return selectedSlot === null ? [] : [selectedSlot];
  return allSlots;
}

export interface TimelineMarker { tick: number; events: ReplayEvent[] }
export function buildTimelineMarkers(events: ReplayEvent[], maxMarkers = 200): TimelineMarker[] {
  if (events.length <= maxMarkers) return events.map(event => ({ tick: event.tick, events: [event] }));
  const min = Math.min(...events.map(event => event.tick)), max = Math.max(...events.map(event => event.tick)), span = Math.max(1, max - min + 1), buckets = new Map<number, ReplayEvent[]>();
  for (const event of events) { const bucket = Math.min(maxMarkers - 1, Math.floor((event.tick - min) / span * maxMarkers)), list = buckets.get(bucket) ?? []; list.push(event); buckets.set(bucket, list); }
  return [...buckets.values()].map(group => ({ tick: group[0]!.tick, events: group })).sort((a, b) => a.tick - b.tick);
}

export interface GrenadeInterval { id: string; startTick: number; endTick: number | null; events: ReplayEvent[] }
export function buildGrenadeIntervals(events: ReplayEvent[]): GrenadeInterval[] {
  const intervals = new Map<string, GrenadeInterval>();
  for (const [index, event] of events.entries()) {
    if (event.type !== "utility") continue; const id = typeof event.projectileId === "string" ? event.projectileId : typeof event.grenadeEntityId === "string" ? `entity:${event.grenadeEntityId}` : `unlinked:${index}`;
    const current = intervals.get(id) ?? { id, startTick: event.tick, endTick: null, events: [] }; current.events.push(event); current.startTick = Math.min(current.startTick, event.tick);
    if (["smoke_expired", "fire_expired", "projectile_destroyed"].includes(String(event.phase))) current.endTick = event.tick; intervals.set(id, current);
  }
  return [...intervals.values()].sort((a, b) => a.startTick - b.startTick || a.id.localeCompare(b.id));
}

export function activeGrenades(intervals: GrenadeInterval[], tick: number): GrenadeInterval[] { return intervals.filter(interval => interval.startTick <= tick && (interval.endTick === null || tick <= interval.endTick)); }
