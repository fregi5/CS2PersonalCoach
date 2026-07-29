import assert from "node:assert/strict";
import test from "node:test";
import { resolveTacticalArea, type TacticalArea } from "../packages/replay-core/src/index.ts";
import type { ReplayPlayer, ReplayRound } from "../packages/replay-types/src/index.ts";
import { buildAuditoryInformationEvidence, buildAuditoryTracks, estimateSoundNoticeability, evaluateSoundReception, publicAuditoryEvidence, type SoundEmissionFact } from "../src/sound/index.ts";

const listener: ReplayPlayer = { slot: 0, id: "listener", name: "Listener", teamId: "a", side: "T" };
const emitter: ReplayPlayer = { slot: 1, id: "emitter-secret", name: "Secret", teamId: "b", side: "CT" };
function state(slot: number, x: number, y: number, z: number, alive = true) { return { slot, world: { x, y, z }, radar: { x, y, level: "upper" as const, outOfBounds: false }, health: alive ? 100 : 0, alive, flashedMs: 0 }; }
function round(): ReplayRound {
  return { roundNumber: 1, status: "official", startTick: 0, endTick: 200, participants: [{ slot: 0, teamId: "a", side: "T" }, { slot: 1, teamId: "b", side: "CT" }],
    frames: [{ tick: 50, demoFrame: 50, timeMs: 500, players: [state(0, 0, 0, -100), state(1, 100, 0, 500)] }, { tick: 110, demoFrame: 110, timeMs: 1100, players: [state(0, 1_000, 0, -100), state(1, 300, 0, 500)] }],
    events: [] };
}
function fact(overrides: Partial<SoundEmissionFact> = {}): SoundEmissionFact {
  return { eventId: "sound-1", tick: 60, roundNumber: 1, emitterPlayerId: emitter.id, emitterTeamId: "b", position: { x: 300, y: 400, z: 900 },
    soundType: "footstep", engineRadius: 1_000, source: "footstep_event", sourceEventIds: ["raw-footstep-1"], radiusSource: "engine_event", timingPrecision: "event_tick", ...overrides };
}

test("physical reception uses XY only and retains listener sampling audit", () => {
  const reception = evaluateSoundReception(fact({ position: { x: 0, y: 0, z: 10_000 } }), listener, round());
  assert.equal(reception.distanceXY, 0); assert.equal(reception.physicalAudibility, "within_radius");
  assert.equal(reception.listenerPositionTick, 50); assert.equal(reception.listenerPositionAgeTicks, 10);
});
test("outside radius and stale listener state do not become heard information", () => {
  assert.equal(evaluateSoundReception(fact({ position: { x: 2_000, y: 0, z: 0 } }), listener, round()).physicalAudibility, "outside_radius");
  assert.equal(evaluateSoundReception(fact({ tick: 100 }), listener, round(), { maxStateAgeTicks: 16 }).physicalAudibility, "unknown");
});
test("engine radius wins, provisional radius is labeled, and absent radius can stay unknown", () => {
  assert.equal(evaluateSoundReception(fact({ engineRadius: 500 }), listener, round()).audibleRadius, 500);
  assert.equal(evaluateSoundReception(fact({ engineRadius: undefined }), listener, round()).radiusSource, "provisional_config");
  assert.equal(evaluateSoundReception(fact({ soundType: "unknown_player_sound", engineRadius: undefined }), listener, round(), { allowProvisionalRadius: false }).physicalAudibility, "unknown");
});
test("future listener samples are never used", () => {
  const replay = round(); replay.frames = replay.frames.filter(frame => frame.tick > 60);
  assert.equal(evaluateSoundReception(fact(), listener, replay).listenerPositionTick, -1);
});
test("TacticalArea resolution still uses Z although sound distance does not", () => {
  const polygon = [{ x: -10, y: -10 }, { x: 10, y: -10 }, { x: 10, y: 10 }, { x: -10, y: 10 }];
  const areas: TacticalArea[] = [{ id: "lower", name: "lower", cn: "lower", polygon, minZ: -200, maxZ: 0, priority: 1 }, { id: "upper", name: "upper", cn: "upper", polygon, minZ: 1, maxZ: 1_000, priority: 1 }];
  assert.equal(resolveTacticalArea({ x: 0, y: 0, z: 500 }, areas).selectedArea?.id, "upper");
});
test("noticeability falls near radius edge and masking/listener combat reduce it", () => {
  const replay = round(), center = fact({ position: { x: 100, y: 0, z: 0 } }), edge = fact({ eventId: "edge", position: { x: 990, y: 0, z: 0 } });
  const centerReception = evaluateSoundReception(center, listener, replay), edgeReception = evaluateSoundReception(edge, listener, replay);
  const clean = estimateSoundNoticeability(centerReception, center, [center], replay, listener);
  const edgeNotice = estimateSoundNoticeability(edgeReception, edge, [edge], replay, listener);
  assert.ok(clean.factors.distanceStrength > edgeNotice.factors.distanceStrength);
  assert.notEqual(edgeNotice.noticeability, "likely_noticed");
  replay.events.push({ type: "weapon_fire", tick: 59, demoFrame: 59, playerSlot: 0 });
  const maskedFact = fact({ eventId: "mask", tick: 59, soundType: "weapon_fire", position: { x: 0, y: 0, z: 0 } });
  const masked = estimateSoundNoticeability(centerReception, center, [maskedFact, center], replay, listener);
  assert.ok(masked.noticeabilityScore < clean.noticeabilityScore);
  for (const value of Object.values(masked.factors)) assert.ok(value >= 0 && value <= 1);
});
test("auditory evidence is stable, anonymous publicly, and excludes teammate sounds", () => {
  const first = buildAuditoryInformationEvidence(round(), [listener, emitter], [fact()], () => ["upper"]);
  const second = buildAuditoryInformationEvidence(round(), [listener, emitter], [fact()], () => ["upper"]);
  assert.deepEqual(first.evidence, second.evidence); assert.equal(first.evidence.length, 1);
  const safe = publicAuditoryEvidence(first.evidence[0]!); const text = JSON.stringify(safe);
  assert.ok(!text.includes(emitter.id)); assert.ok(!text.includes('"x":300')); assert.deepEqual(safe.possibleSourceAreaIds, ["upper"]);
  assert.match(safe.sourceSoundEventIds[0]!, /^sound-/);
  assert.equal(buildAuditoryInformationEvidence(round(), [listener, emitter], [fact({ emitterTeamId: "a" })]).evidence.length, 0);
});
test("no area match degrades and no future sound appears", () => {
  const past = buildAuditoryInformationEvidence(round(), [listener, emitter], [fact()], () => []);
  assert.ok(past.evidence[0]?.unavailableContext.includes("area_resolution_unavailable"));
  assert.equal(past.evidence.filter(item => item.tick <= 59).length, 0);
});
test("footsteps cluster per listener/round without identity or future backfill", () => {
  const base = buildAuditoryInformationEvidence(round(), [listener, emitter], [fact({ eventId: "s1", tick: 55, position: { x: 500, y: 0, z: 0 } }), fact({ eventId: "s2", tick: 65, position: { x: 300, y: 0, z: 0 } })], () => ["mid"]).evidence;
  assert.equal(buildAuditoryTracks(base, 59)[0]?.stepCount, 1);
  const tracks = buildAuditoryTracks(base, 70); assert.equal(tracks[0]?.stepCount, 2); assert.equal(tracks[0]?.inferredMovement, "approaching");
  assert.ok(!JSON.stringify(tracks).includes(emitter.id)); assert.ok(!("position" in tracks[0]!));
});
