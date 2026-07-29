import { describe, expect, it } from "vitest";
import { activeGrenades, buildGrenadeIntervals, buildOmniscientScene, buildRoundIndex, buildTimelineMarkers, filterEvents, findStateBracket, roundEndReasonLabel, visibleRouteSlots } from "../../packages/replay-core/src/index.ts";
import { PlaybackEngine } from "../../packages/replay-core/src/playback.ts";
import { frame, replayRound } from "./fixtures.ts";

describe("round playback indexes", () => {
  it("finds nearest previous and following states", () => { const index = buildRoundIndex(replayRound()); const pair = findStateBracket(index.statesByPlayer.get(0)!, 125); expect(pair.previousFrame?.tick).toBe(100); expect(pair.nextFrame?.tick).toBe(150); });
  it("returns safe empty brackets before a player appears", () => { expect(findStateBracket([], 100).previous).toBeNull(); });
  it("indexes events by type and related player", () => { const index = buildRoundIndex(replayRound()); expect(index.eventsByType.get("elimination")).toHaveLength(1); expect(index.eventsByPlayer.get(1)).toHaveLength(1); });
  it("filters event types", () => { expect(filterEvents(replayRound().events, new Set(["damage"]), null, false)).toHaveLength(0); });
  it("filters selected-player events without changing order", () => { const events = replayRound().events; expect(filterEvents(events, new Set(), 1, true)).toEqual(events); expect(filterEvents(events, new Set(), 9, true)).toEqual([]); });
  it("supports all selected and hidden route modes", () => { expect(visibleRouteSlots("all", null, [0, 1])).toEqual([0, 1]); expect(visibleRouteSlots("selected", 1, [0, 1])).toEqual([1]); expect(visibleRouteSlots("hidden", 1, [0, 1])).toEqual([]); });
  it("selected route mode safely shows none without a selection", () => { expect(visibleRouteSlots("selected", null, [0])).toEqual([]); });
  it("breaks routes across a teleport", () => { const round = replayRound(); round.frames = [frame(100, 1000, 0), frame(150, 1500, 1000)]; expect(buildRoundIndex(round, { teleportDistance: 100 }).routesByPlayer.get(0)).toHaveLength(2); });
  it("breaks routes across a level change", () => { const round = replayRound(), lower = frame(150, 1500, 10); lower.players[0]!.radar = { ...lower.players[0]!.radar, level: "lower" } as never; round.frames = [frame(100, 1000), lower]; expect(buildRoundIndex(round).routesByPlayer.get(0)).toHaveLength(2); });
  it("breaks a route when a player dies", () => { const round = replayRound(); round.frames = [frame(100, 1000), frame(150, 1500, 10, { alive: false }), frame(200, 2000, 20)]; expect(buildRoundIndex(round).routesByPlayer.get(0)!.length).toBeGreaterThan(1); });
  it("builds and queries active grenade intervals", () => { const events = [{ type: "utility", tick: 10, demoFrame: 10, projectileId: "g", phase: "thrown" }, { type: "utility", tick: 20, demoFrame: 20, projectileId: "g", phase: "projectile_destroyed" }]; const intervals = buildGrenadeIntervals(events); expect(activeGrenades(intervals, 15)).toHaveLength(1); expect(activeGrenades(intervals, 21)).toHaveLength(0); });
  it("caps dense timeline markers", () => { const events = Array.from({ length: 1000 }, (_, tick) => ({ type: "weapon_fire", tick, demoFrame: tick })); expect(buildTimelineMarkers(events, 100).length).toBeLessThanOrEqual(100); });
  it("maps known and unknown round end reasons centrally", () => { expect(roundEndReasonLabel(8)).toMatch(/CT/); expect(roundEndReasonLabel(999)).toBe("Unknown reason (999)"); });
  it("scene contains only route history up to current tick", () => { const round = replayRound(), engine = new PlaybackEngine({ maxInterpolationMs: 1000 }); engine.loadRound(round); engine.seekToTick(150); const scene = buildOmniscientScene(engine.snapshot(), buildRoundIndex(round), "all", null, round.events); expect(Math.max(...scene.routes.flatMap(route => route.segments.flatMap(segment => segment.map(point => point.tick))))).toBe(150); });
  it("does not create routes in hidden mode", () => { const round = replayRound(), engine = new PlaybackEngine(); engine.loadRound(round); expect(buildOmniscientScene(engine.snapshot(), buildRoundIndex(round), "hidden", null, []).routes).toEqual([]); });
  it("omniscient scene does not retain a dead player marker", () => { const round = replayRound(); round.frames = [frame(100, 1000, 0, { alive: false, health: 0 })]; const engine = new PlaybackEngine(); engine.loadRound(round); expect(buildOmniscientScene(engine.snapshot(), buildRoundIndex(round), "all", null, []).players).toEqual([]); });
});
