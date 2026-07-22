import type { ReplayFrame, ReplayPlayerState, ReplayRound, Vec2, Vec3 } from "../../replay-types/src/index.ts";

export interface PlaybackOptions { tickRate?: number | null; sampleIntervalMs?: number | null; maxInterpolationMs?: number; maxStateAgeMs?: number; teleportDistance?: number }
export interface PlaybackSnapshot { currentTick: number; currentTimeMs: number; durationMs: number; playing: boolean; playbackRate: number; roundStartTick: number; roundEndTick: number; tickRate: number; currentFrame: ReplayFrame | null; nextFrame: ReplayFrame | null; interpolatedPlayers: ReplayPlayerState[]; warnings: string[] }

const rates = new Set([0.25, 0.5, 1, 2, 4]);
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
export function interpolateYaw(a: number, b: number, t: number): number { const delta = ((b - a + 540) % 360) - 180; return (a + delta * t + 360) % 360; }
function distance(a: Vec2, b: Vec2): number {
  const az = "z" in a && typeof a.z === "number" ? a.z : 0, bz = "z" in b && typeof b.z === "number" ? b.z : 0;
  return Math.hypot(b.x - a.x, b.y - a.y, bz - az);
}

export class PlaybackEngine {
  private round: ReplayRound | null = null;
  private times: number[] = [];
  private roundDurationMs = 0;
  private positionMs = 0;
  private isPlaying = false;
  private rate = 1;
  private anchorClockMs = 0;
  private anchorPositionMs = 0;
  private explicitTick: number | null = null;
  private readonly options: Required<Pick<PlaybackOptions, "maxInterpolationMs" | "maxStateAgeMs" | "teleportDistance">> & PlaybackOptions;
  readonly warnings: string[] = [];

  constructor(options: PlaybackOptions = {}) { this.options = { maxInterpolationMs: 500, maxStateAgeMs: 1000, teleportDistance: 500, ...options }; }
  loadRound(round: ReplayRound): void {
    this.round = round; this.isPlaying = false; this.positionMs = 0; this.explicitTick = null; this.warnings.length = 0; this.times = this.buildTimes(round);
    const boundaryDuration = round.endTimeMs != null && round.startTimeMs != null ? Math.max(0, round.endTimeMs - round.startTimeMs) : 0;
    this.roundDurationMs = Math.max(this.times.at(-1) ?? 0, boundaryDuration);
  }
  play(clockMs = 0): void { if (!this.round || this.isPlaying || this.positionMs >= this.durationMs) return; this.isPlaying = true; this.anchorClockMs = clockMs; this.anchorPositionMs = this.positionMs; }
  pause(clockMs?: number): void { if (clockMs !== undefined) this.update(clockMs); this.isPlaying = false; }
  toggle(clockMs = 0): void { this.isPlaying ? this.pause(clockMs) : this.play(clockMs); }
  update(clockMs: number): void {
    if (!this.isPlaying) return; this.explicitTick = null; this.positionMs = Math.max(0, this.anchorPositionMs + (clockMs - this.anchorClockMs) * this.rate);
    if (this.positionMs >= this.durationMs) { this.positionMs = this.durationMs; this.isPlaying = false; }
  }
  seekToTime(timeMs: number, clockMs = 0): void { this.explicitTick = null; this.positionMs = Math.min(this.durationMs, Math.max(0, timeMs)); this.reanchor(clockMs); }
  seekToTick(tick: number, clockMs = 0): void {
    if (!this.round?.frames.length) return; const frames = this.round.frames; let index = frames.findIndex(frame => frame.tick >= tick);
    if (index < 0) index = frames.length - 1; if (index === 0 || frames[index].tick === tick) this.seekToTime(this.times[index], clockMs);
    else { const before = frames[index - 1], after = frames[index], alpha = (tick - before.tick) / Math.max(1, after.tick - before.tick); this.seekToTime(lerp(this.times[index - 1], this.times[index], alpha), clockMs); }
    this.explicitTick = Math.min(this.round.endTick, Math.max(this.round.startTick, tick));
  }
  stepForward(clockMs = 0): void { const index = this.frameIndex(); this.seekToTime(this.times[Math.min(this.times.length - 1, index + 1)] ?? 0, clockMs); }
  stepBackward(clockMs = 0): void { const index = this.frameIndex(); const target = this.positionMs === this.times[index] ? index - 1 : index; this.seekToTime(this.times[Math.max(0, target)] ?? 0, clockMs); }
  skipBy(milliseconds: number, clockMs = 0): void { this.seekToTime(this.positionMs + milliseconds, clockMs); }
  setPlaybackRate(rate: number, clockMs = 0): void { if (!rates.has(rate)) throw new Error(`unsupported playback rate ${rate}`); this.update(clockMs); this.rate = rate; this.reanchor(clockMs); }
  get currentTick(): number { if (this.explicitTick !== null) return this.explicitTick; if (this.round && this.positionMs >= this.durationMs) return this.round.endTick; const pair = this.framePair(); if (!pair || !this.round) return this.round?.startTick ?? 0; return Math.round(lerp(pair.a.tick, pair.b.tick, pair.alpha)); }
  get currentTimeMs(): number { return this.positionMs; }
  get durationMs(): number { return this.roundDurationMs; }
  get playing(): boolean { return this.isPlaying; }
  get playbackRate(): number { return this.rate; }
  get currentFrame(): ReplayFrame | null { const pair = this.framePair(); return pair?.a ?? null; }
  get nextFrame(): ReplayFrame | null { const pair = this.framePair(); return pair && pair.b !== pair.a ? pair.b : null; }
  get interpolatedPlayers(): ReplayPlayerState[] { const pair = this.framePair(); if (!pair) return []; return this.interpolatePlayers(pair.a, pair.b, pair.alpha, this.times[pair.bi] - this.times[pair.ai]); }
  snapshot(): PlaybackSnapshot { return { currentTick: this.currentTick, currentTimeMs: this.currentTimeMs, durationMs: this.durationMs, playing: this.playing, roundStartTick: this.round?.startTick ?? 0, roundEndTick: this.round?.endTick ?? 0, tickRate: this.options.tickRate ?? 0,
    playbackRate: this.playbackRate, currentFrame: this.currentFrame, nextFrame: this.nextFrame, interpolatedPlayers: this.interpolatedPlayers, warnings: [...this.warnings] }; }

  private buildTimes(round: ReplayRound): number[] {
    const frames = round.frames; const finiteTimes = frames.every(frame => typeof frame.timeMs === "number" && Number.isFinite(frame.timeMs));
    if (finiteTimes && frames.length) { const origin = round.startTimeMs ?? frames[0].timeMs!; return frames.map(frame => Math.max(0, frame.timeMs! - origin)); }
    if (this.options.tickRate && this.options.tickRate > 0) { this.warnings.push("frame timeMs missing; using tickRate fallback"); return frames.map(frame => (frame.tick - round.startTick) * 1000 / this.options.tickRate!); }
    const interval = this.options.sampleIntervalMs && this.options.sampleIntervalMs > 0 ? this.options.sampleIntervalMs : 200;
    this.warnings.push(`frame timeMs and tickRate missing; using ${interval}ms frame-index fallback`); return frames.map((_, index) => index * interval);
  }
  private frameIndex(): number { let low = 0, high = Math.max(0, this.times.length - 1); while (low < high) { const mid = Math.ceil((low + high) / 2); if (this.times[mid] <= this.positionMs) low = mid; else high = mid - 1; } return low; }
  private framePair() { if (!this.round?.frames.length) return null; const ai = this.frameIndex(), bi = Math.min(ai + 1, this.round.frames.length - 1), span = this.times[bi] - this.times[ai];
    return { a: this.round.frames[ai], b: this.round.frames[bi], ai, bi, alpha: span > 0 ? Math.min(1, Math.max(0, (this.positionMs - this.times[ai]) / span)) : 0 }; }
  private reanchor(clockMs: number): void { if (this.isPlaying) { this.anchorClockMs = clockMs; this.anchorPositionMs = this.positionMs; } }
  private interpolatePlayers(a: ReplayFrame, b: ReplayFrame, alpha: number, gapMs: number): ReplayPlayerState[] {
    const next = new Map(b.players.map(player => [player.slot, player]));
    if (this.positionMs - this.times[this.frameIndex()] > this.options.maxStateAgeMs) { if (!this.warnings.includes("sampled player state is stale")) this.warnings.push("sampled player state is stale"); return []; }
    return a.players.map(player => { const other = next.get(player.slot); if (!other || !player.alive || !other.alive || gapMs > this.options.maxInterpolationMs || distance(player.radar, other.radar) > this.options.teleportDistance) return player;
      const world: Vec2 | Vec3 = { x: lerp(player.world.x, other.world.x, alpha), y: lerp(player.world.y, other.world.y, alpha),
        ...("z" in player.world && "z" in other.world ? { z: lerp(player.world.z, other.world.z, alpha) } : {}) };
      return { ...player, world, radar: { ...player.radar, x: lerp(player.radar.x, other.radar.x, alpha), y: lerp(player.radar.y, other.radar.y, alpha) },
        yaw: player.yaw !== undefined && other.yaw !== undefined ? interpolateYaw(player.yaw, other.yaw, alpha) : player.yaw,
        pitch: player.pitch !== undefined && other.pitch !== undefined ? lerp(player.pitch, other.pitch, alpha) : player.pitch };
    });
  }
}
