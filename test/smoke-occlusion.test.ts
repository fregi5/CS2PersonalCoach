import assert from "node:assert/strict";
import test from "node:test";
import type { UtilityEvent } from "../src/domain/model.ts";
import { activeSmokeIntervals, buildSmokeLifecycle, createConservativeSmokeRayEvaluator, createSmokeRayEvaluator, intersectSegmentWithSmoke, smokeOcclusionCapability, type SmokeVolumeConfig } from "../src/information/smoke-occlusion.ts";

const config: SmokeVolumeConfig = { version: "test/1", horizontalRadius: 10, verticalRadius: 20, centerOffsetZ: 5, source: "synthetic test fixture", attribution: "project tests", calibrated: false };
const event = (phase: UtilityEvent["phase"], tick: number, id = "grenade:r01:e7:t10", position = { x: 0, y: 0, z: 0 }): UtilityEvent => ({ type: "utility", tick, demoFrame: tick, demoTimeMs: tick * 10, utilityKind: "Smoke Grenade", phase, position, projectileId: id, correlationStatus: "linked", eventSource: "game_event" });

test("smoke lifecycle is active from start until but excluding expiry", () => {
  const lifecycle = buildSmokeLifecycle([event("smoke_expired", 30), event("smoke_started", 10)]);
  assert.equal(lifecycle.anomalies.length, 0);
  assert.equal(activeSmokeIntervals(lifecycle.intervals, 9).length, 0);
  assert.equal(activeSmokeIntervals(lifecycle.intervals, 10).length, 1);
  assert.equal(activeSmokeIntervals(lifecycle.intervals, 29).length, 1);
  assert.equal(activeSmokeIntervals(lifecycle.intervals, 30).length, 0);
});

test("unlinked, duplicate and unmatched smoke lifecycle facts remain explicit anomalies", () => {
  const unlinked = { ...event("smoke_started", 1), projectileId: undefined } as UtilityEvent;
  const value = buildSmokeLifecycle([unlinked, event("smoke_started", 2), event("smoke_started", 3), event("smoke_expired", 4, "other")]);
  assert.equal(value.anomalies.length, 4);
  assert.match(value.anomalies.join("\n"), /no stable|duplicate|no matching start|no matching expiry/);
});

test("segment ellipsoid intersection handles hits, misses, tangents and center offset", () => {
  assert.equal(intersectSegmentWithSmoke({ x: -20, y: 0, z: 5 }, { x: 20, y: 0, z: 5 }, { x: 0, y: 0, z: 0 }, config).blocked, true);
  assert.equal(intersectSegmentWithSmoke({ x: -20, y: 11, z: 5 }, { x: 20, y: 11, z: 5 }, { x: 0, y: 0, z: 0 }, config).blocked, false);
  assert.equal(intersectSegmentWithSmoke({ x: -20, y: 10, z: 5 }, { x: 20, y: 10, z: 5 }, { x: 0, y: 0, z: 0 }, config).blocked, true);
  assert.equal(intersectSegmentWithSmoke({ x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: 0 }, config).blocked, true);
});

test("ray evaluator checks every simultaneously active smoke deterministically", () => {
  const lifecycle = buildSmokeLifecycle([event("smoke_started", 10, "a", { x: 0, y: 0, z: 0 }), event("smoke_started", 10, "b", { x: 50, y: 0, z: 0 })]);
  const blocked = createSmokeRayEvaluator(lifecycle, 15, config);
  assert.equal(blocked({ x: 30, y: 0, z: 5 }, { x: 70, y: 0, z: 5 }), true);
  assert.equal(blocked({ x: 30, y: 30, z: 5 }, { x: 70, y: 30, z: 5 }), false);
});

test("invalid volume parameters fail and uncalibrated smoke never enables production capability", () => {
  assert.throws(() => intersectSegmentWithSmoke({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { ...config, horizontalRadius: 0 }), /horizontalRadius/);
  const capability = smokeOcclusionCapability(config, buildSmokeLifecycle([]));
  assert.equal(capability.status, "experimental");
  assert.equal(capability.available, false);
});
test("conservative smoke evaluator separates blocked core, unknown edge and clear distance",()=>{const lifecycle=buildSmokeLifecycle([event("smoke_started",10,"a",{x:0,y:0,z:0})]),evaluate=createConservativeSmokeRayEvaluator(lifecycle,11,{coreRadius:10,broadPhaseRadius:20});assert.equal(evaluate({x:-30,y:0,z:0},{x:30,y:0,z:0}),"blocked");assert.equal(evaluate({x:-30,y:15,z:0},{x:30,y:15,z:0}),"unknown");assert.equal(evaluate({x:-30,y:25,z:0},{x:30,y:25,z:0}),"clear");});
