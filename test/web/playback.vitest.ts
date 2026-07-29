import { describe, expect, it } from "vitest";
import { PlaybackEngine, interpolateYaw } from "../../packages/replay-core/src/playback.ts";
import { frame, replayRound } from "./fixtures.ts";
import { calculateContainTransform, canvasToRadar, worldYawToCanvasRadians } from "../../apps/web/src/canvas-transform.ts";

describe("PlaybackEngine", () => {
  it("transitions between play and pause", () => { const engine = load(); engine.play(100); expect(engine.playing).toBe(true); engine.pause(200); expect(engine.playing).toBe(false); });
  it("seeks to an in-game tick", () => { const engine = load(); engine.seekToTick(150); expect(engine.currentTick).toBe(150); expect(engine.currentTimeMs).toBe(500); });
  it("preserves an exact event tick between sampled frame ticks", () => { const engine = load(); engine.seekToTick(137); expect(engine.currentTick).toBe(137); });
  it("seeks to round-relative time", () => { const engine = load(); engine.seekToTime(750); expect(engine.currentTimeMs).toBe(750); expect(engine.currentTick).toBe(175); });
  it("steps forward and backward by sampled frames", () => { const engine = load(); engine.stepForward(); expect(engine.currentTick).toBe(150); engine.stepBackward(); expect(engine.currentTick).toBe(100); });
  it("supports the declared playback rates", () => { const engine = load(); for (const rate of [0.25, 0.5, 1, 2, 4]) { engine.setPlaybackRate(rate); expect(engine.playbackRate).toBe(rate); } expect(() => engine.setPlaybackRate(3)).toThrow(/unsupported/); });
  it("pauses at the declared round end boundary", () => { const engine = load(); engine.play(0); engine.update(5000); expect(engine.playing).toBe(false); expect(engine.currentTimeMs).toBe(engine.durationMs); expect(engine.currentTick).toBe(200); });
  it("maps an absolute playback clock without accumulating ticks", () => { const engine = load(); engine.play(1000); engine.update(1250); expect(engine.currentTimeMs).toBe(250); engine.update(1500); expect(engine.currentTimeMs).toBe(500); });
  it("uses frame timeMs independently of tickRate", () => { const engine = new PlaybackEngine({ tickRate: 1 }); engine.loadRound(replayRound()); expect(engine.durationMs).toBe(1000); });
  it("falls back to tickRate and then frame interval when timeMs is absent", () => { const round = replayRound(); round.endTimeMs = null; round.frames = round.frames.map(({ timeMs: _time, ...rest }) => rest); const tick = new PlaybackEngine({ tickRate: 50 }); tick.loadRound(round); expect(tick.durationMs).toBe(2000); expect(tick.warnings[0]).toMatch(/tickRate/);
    const index = new PlaybackEngine({ sampleIntervalMs: 250 }); index.loadRound(round); expect(index.durationMs).toBe(500); expect(index.warnings[0]).toMatch(/frame-index/); });
  it("linearly interpolates player positions", () => { const engine = load(); engine.seekToTime(250); expect(engine.interpolatedPlayers[0]?.radar.x).toBe(50); expect(engine.interpolatedPlayers[0]?.world.x).toBe(50); });
  it("interpolates yaw through the shortest 350 to 10 degree path", () => { expect(interpolateYaw(350, 10, .5)).toBe(0); const engine = load(); engine.seekToTime(250); expect(engine.interpolatedPlayers[0]?.yaw).toBe(0); });
  it("mirrors world yaw after radar Y-axis inversion", () => { expect(worldYawToCanvasRadians(0)).toBeCloseTo(0); expect(worldYawToCanvasRadians(90)).toBeCloseTo(-Math.PI / 2); expect(worldYawToCanvasRadians(-90)).toBeCloseTo(Math.PI / 2); });
  it("converts a canvas click through letterboxing into radar coordinates", () => {
    const transform = calculateContainTransform(1200, 800, 1024, 1024);
    expect(canvasToRadar(600, 400, transform, 1024, 1024)).toEqual({ x: 512, y: 512, outOfBounds: false });
    expect(canvasToRadar(100, 400, transform, 1024, 1024).outOfBounds).toBe(true);
  });
  it("does not interpolate across death", () => { const round = replayRound(); round.frames = [frame(100, 1000, 0), frame(200, 2000, 100, { alive: false })]; const engine = new PlaybackEngine({ maxInterpolationMs: 2000 }); engine.loadRound(round); engine.seekToTime(500); expect(engine.interpolatedPlayers[0]?.radar.x).toBe(0); });
  it("does not interpolate a player missing from the next frame", () => { const round = replayRound(); round.frames = [frame(100, 1000, 0), { ...frame(200, 2000), players: [] }]; const engine = new PlaybackEngine({ maxInterpolationMs: 2000 }); engine.loadRound(round); engine.seekToTime(500); expect(engine.interpolatedPlayers[0]?.radar.x).toBe(0); });
  it("does not interpolate a teleport beyond the configured threshold", () => { const round = replayRound(); round.frames = [frame(100, 1000, 0), frame(200, 2000, 1000)]; const engine = new PlaybackEngine({ maxInterpolationMs: 2000, teleportDistance: 100 }); engine.loadRound(round); engine.seekToTime(500); expect(engine.interpolatedPlayers[0]?.radar.x).toBe(0); });
  it("supports fixed-time forward and backward movement", () => { const engine = load(); engine.skipBy(750); expect(engine.currentTimeMs).toBe(750); engine.skipBy(-500); expect(engine.currentTimeMs).toBe(250); });
  it("exposes one clock with round boundaries and tick rate", () => { const engine = new PlaybackEngine({ tickRate: 64 }); engine.loadRound(replayRound()); expect(engine.snapshot()).toMatchObject({ roundStartTick: 100, roundEndTick: 200, tickRate: 64 }); });
  it("does not retain a sampled state forever after its final sample", () => { const round = replayRound(); round.endTimeMs = 5000; round.frames = [frame(100, 1000)]; const engine = new PlaybackEngine({ maxStateAgeMs: 500 }); engine.loadRound(round); engine.seekToTime(2000); expect(engine.interpolatedPlayers).toEqual([]); expect(engine.warnings).toContain("sampled player state is stale"); });
});
function load() { const engine = new PlaybackEngine({ maxInterpolationMs: 1000 }); engine.loadRound(replayRound()); return engine; }
