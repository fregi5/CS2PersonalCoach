import type { RoundEvent, UtilityEvent, Vec3 } from "../domain/model.ts";
import type { SmokeRayResult } from "./direct-visual.ts";

export interface SmokeVolumeConfig {
  version: string;
  horizontalRadius: number;
  verticalRadius: number;
  centerOffsetZ: number;
  source: string;
  attribution: string;
  /** True only after this approximation has been checked against reliable game/client evidence. */
  calibrated: boolean;
}

export interface SmokeInterval {
  id: string;
  startTick: number;
  endTick?: number;
  center: Vec3;
  startEvent: UtilityEvent;
  endEvent?: UtilityEvent;
}

export interface SmokeLifecycleResult {
  intervals: SmokeInterval[];
  anomalies: string[];
}

export interface SmokeIntersection {
  blocked: boolean;
  entryFraction?: number;
  exitFraction?: number;
}

const isVec3 = (value: UtilityEvent["position"]): value is Vec3 =>
  value !== undefined && "z" in value && [value.x, value.y, value.z].every(Number.isFinite);

function smokeKey(event: UtilityEvent): string | undefined {
  if (event.projectileId) return `projectile:${event.projectileId}`;
  if (event.grenadeEntityId !== undefined) return `entity:${event.grenadeEntityId}`;
  return undefined;
}

function isSmokeEvent(event: RoundEvent): event is UtilityEvent {
  return event.type === "utility" && (event.phase === "smoke_started" || event.phase === "smoke_expired");
}

/** Builds deterministic half-open [startTick, endTick) smoke lifetimes from canonical events. */
export function buildSmokeLifecycle(events: RoundEvent[]): SmokeLifecycleResult {
  const active = new Map<string, SmokeInterval>();
  const intervals: SmokeInterval[] = [];
  const anomalies: string[] = [];
  const ordered = events.filter(isSmokeEvent).map((event, index) => ({ event, index }))
    .sort((a, b) => a.event.tick - b.event.tick || a.index - b.index);

  for (const { event, index } of ordered) {
    const key = smokeKey(event);
    if (!key) {
      anomalies.push(`smoke ${event.phase} at tick ${event.tick} has no stable projectile or entity id`);
      continue;
    }
    if (event.phase === "smoke_started") {
      if (!isVec3(event.position)) {
        anomalies.push(`smoke start ${key} at tick ${event.tick} has no reliable 3D position`);
        continue;
      }
      const existing = active.get(key);
      if (existing) {
        anomalies.push(`duplicate smoke start ${key} at tick ${event.tick}; previous start retained`);
        continue;
      }
      active.set(key, { id: key, startTick: event.tick, center: { ...event.position }, startEvent: event });
      continue;
    }
    const current = active.get(key);
    if (!current) {
      anomalies.push(`smoke expiry ${key} at tick ${event.tick} has no matching start`);
      continue;
    }
    if (event.tick < current.startTick) {
      anomalies.push(`smoke expiry ${key} precedes its start`);
      continue;
    }
    current.endTick = event.tick;
    current.endEvent = event;
    intervals.push(current);
    active.delete(key);
    void index;
  }
  for (const interval of active.values()) {
    intervals.push(interval);
    anomalies.push(`smoke ${interval.id} at tick ${interval.startTick} has no matching expiry`);
  }
  intervals.sort((a, b) => a.startTick - b.startTick || a.id.localeCompare(b.id));
  return { intervals, anomalies };
}

export function validateSmokeVolumeConfig(config: SmokeVolumeConfig): void {
  if (!Number.isFinite(config.horizontalRadius) || config.horizontalRadius <= 0) throw new Error("smoke horizontalRadius must be finite and greater than zero");
  if (!Number.isFinite(config.verticalRadius) || config.verticalRadius <= 0) throw new Error("smoke verticalRadius must be finite and greater than zero");
  if (!Number.isFinite(config.centerOffsetZ)) throw new Error("smoke centerOffsetZ must be finite");
}

/** Intersects a finite sight segment with an axis-aligned ellipsoid. This is an approximation, not Source 2 voxel smoke. */
export function intersectSegmentWithSmoke(from: Vec3, to: Vec3, center: Vec3, config: SmokeVolumeConfig): SmokeIntersection {
  validateSmokeVolumeConfig(config);
  const radii = { x: config.horizontalRadius, y: config.horizontalRadius, z: config.verticalRadius };
  const origin = { x: (from.x - center.x) / radii.x, y: (from.y - center.y) / radii.y, z: (from.z - center.z - config.centerOffsetZ) / radii.z };
  const delta = { x: (to.x - from.x) / radii.x, y: (to.y - from.y) / radii.y, z: (to.z - from.z) / radii.z };
  const a = delta.x ** 2 + delta.y ** 2 + delta.z ** 2;
  const c = origin.x ** 2 + origin.y ** 2 + origin.z ** 2 - 1;
  if (a === 0) return { blocked: c <= 0, ...(c <= 0 ? { entryFraction: 0, exitFraction: 0 } : {}) };
  const b = 2 * (origin.x * delta.x + origin.y * delta.y + origin.z * delta.z);
  const discriminant = b ** 2 - 4 * a * c;
  if (discriminant < 0) return { blocked: false };
  const root = Math.sqrt(discriminant), first = (-b - root) / (2 * a), second = (-b + root) / (2 * a);
  const entry = Math.max(0, Math.min(first, second)), exit = Math.min(1, Math.max(first, second));
  return entry <= exit ? { blocked: true, entryFraction: entry, exitFraction: exit } : { blocked: false };
}

export function activeSmokeIntervals(intervals: SmokeInterval[], tick: number): SmokeInterval[] {
  return intervals.filter(interval => interval.startTick <= tick && (interval.endTick === undefined || tick < interval.endTick));
}

export function createSmokeRayEvaluator(lifecycle: SmokeLifecycleResult, tick: number, config: SmokeVolumeConfig): (from: Vec3, to: Vec3) => boolean {
  validateSmokeVolumeConfig(config);
  const active = activeSmokeIntervals(lifecycle.intervals, tick);
  return (from, to) => active.some(smoke => intersectSegmentWithSmoke(from, to, smoke.center, config).blocked);
}

export function smokeOcclusionCapability(config: SmokeVolumeConfig | undefined, lifecycle: SmokeLifecycleResult): { available: boolean; status: "available" | "experimental" | "unavailable"; reasons: string[] } {
  const reasons = [...lifecycle.anomalies];
  if (!config) reasons.push("smoke volume configuration unavailable");
  else if (!config.calibrated) reasons.push("smoke volume configuration has not been calibrated against reliable game/client evidence");
  return { available: !!config?.calibrated, status: config?.calibrated ? "available" : config ? "experimental" : "unavailable", reasons };
}

export interface ConservativeSmokeConfig { coreRadius:number; broadPhaseRadius:number }
function pointSegmentDistance(point:Vec3,from:Vec3,to:Vec3):number{const d={x:to.x-from.x,y:to.y-from.y,z:to.z-from.z},length2=d.x*d.x+d.y*d.y+d.z*d.z,t=length2===0?0:Math.max(0,Math.min(1,((point.x-from.x)*d.x+(point.y-from.y)*d.y+(point.z-from.z)*d.z)/length2));return Math.hypot(point.x-from.x-d.x*t,point.y-from.y-d.y*t,point.z-from.z-d.z*t);}
/** Conservative v1: core is blocked, irregular outer area is unknown, and only clearly distant rays are clear. */
export function createConservativeSmokeRayEvaluator(lifecycle:SmokeLifecycleResult,tick:number,config:ConservativeSmokeConfig):(from:Vec3,to:Vec3)=>SmokeRayResult{
  if(!Number.isFinite(config.coreRadius)||config.coreRadius<=0)throw new Error("coreRadius must be finite and greater than zero");if(!Number.isFinite(config.broadPhaseRadius)||config.broadPhaseRadius<config.coreRadius)throw new Error("broadPhaseRadius must be finite and at least coreRadius");const active=activeSmokeIntervals(lifecycle.intervals,tick);
  return(from,to)=>{let unknown=false;for(const smoke of active){const distance=pointSegmentDistance(smoke.center,from,to);if(distance<=config.coreRadius)return"blocked";if(distance<=config.broadPhaseRadius)unknown=true;}return unknown?"unknown":"clear";};
}
