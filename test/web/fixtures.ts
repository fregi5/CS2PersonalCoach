import type { ReplayManifest, ReplayPlayer, ReplayRound } from "../../packages/replay-types/src/index.ts";

export const players: ReplayPlayer[] = [
  { slot: 0, id: "a", name: "Alpha", teamId: "2", side: "T" },
  { slot: 1, id: "b", name: "Bravo", teamId: "3", side: "CT" },
];
export function frame(tick: number, timeMs: number, x = 0, overrides: Record<string, unknown> = {}) {
  return { tick, demoFrame: tick + 10, timeMs, players: [{ slot: 0, world: { x, y: 0, z: 0 }, radar: { x, y: 0, level: "upper" as const, outOfBounds: false }, yaw: 350, pitch: 0, health: 100, armor: 50, alive: true, ...overrides }] };
}
export function replayRound(number = 1, status: ReplayRound["status"] = "official"): ReplayRound {
  return { roundNumber: number, status, startTick: 100, endTick: 200, startTimeMs: 1000, endTimeMs: 2000, winnerTeamId: "3", endReason: 8,
    participants: players.map(player => ({ slot: player.slot, teamId: player.teamId, side: player.side })), frames: [frame(100, 1000), frame(150, 1500, 100, { yaw: 10 }), frame(200, 2000, 200)],
    events: [{ type: "elimination", tick: 150, demoFrame: 160, demoTimeMs: 1500, attackerSlot: 0, victimSlot: 1, weapon: "AK-47", world: { x: 100, y: 0, z: 0 }, radar: { x: 100, y: 0, level: "upper", outOfBounds: false } }] };
}
export const manifest: ReplayManifest = { format: "tactical-fps-replay", version: "1.0", sourceSchemaVersion: "tactical-fps-canonical/1.0", matchId: "match", game: "cs2", mapId: "de_mirage", tickRate: 64, sampleIntervalMs: 200,
  playersFile: "players.json", mapMetadataFile: "maps/map-metadata.json", radarImage: null, warnings: [], rounds: [1, 2].map(number => ({ roundNumber: number, status: number === 2 ? "result_only" : "official", startTick: 100, endTick: 200, durationMs: 1000, file: `rounds/round-00${number}.json`, frameCount: 3, stateCount: 3, eventCount: 1, sizeBytes: 100 })) };
