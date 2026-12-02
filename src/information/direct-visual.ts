import type { ReplayPlayerState, Vec3 } from "../../packages/replay-types/src/index.ts";
import { buildPlayerTargetPoints,type PlayerTargetPointName } from "../geometry/player-target-points.ts";

export interface FovConfig { horizontalFovDegrees: number; verticalFovDegrees: number; scopedHorizontalFovDegrees: number; scopedVerticalFovDegrees: number }
export const DEFAULT_FOV_CONFIG: FovConfig = { horizontalFovDegrees: 106.26, verticalFovDegrees: 73.74, scopedHorizontalFovDegrees: 40, scopedVerticalFovDegrees: 30 };
export type FlashClassification = "not_flashed" | "partially_flashed" | "heavily_flashed" | "unknown";
export interface FlashClassificationConfig { partialMaxMs: number; heavyMinMs: number }
export const EXPERIMENTAL_FLASH_CONFIG: FlashClassificationConfig = { partialMaxMs: 1_000, heavyMinMs: 1_001 };

export interface FovResult { inFov: boolean; yawDifferenceDegrees: number; pitchDifferenceDegrees: number; angularDistanceDegrees: number; usedEyePosition: boolean }
const angleDelta = (a: number, b: number) => ((a - b + 540) % 360) - 180;
export function isTargetInFov(input: { observerPosition: Vec3; observerYaw: number; observerPitch: number; targetPosition: Vec3; horizontalFovDegrees: number; verticalFovDegrees: number; usedEyePosition?: boolean }): FovResult {
  const delta = { x: input.targetPosition.x - input.observerPosition.x, y: input.targetPosition.y - input.observerPosition.y, z: input.targetPosition.z - input.observerPosition.z };
  const planar = Math.hypot(delta.x, delta.y), targetYaw = Math.atan2(delta.y, delta.x) * 180 / Math.PI, targetPitch = -Math.atan2(delta.z, planar) * 180 / Math.PI;
  const yawDifferenceDegrees = Math.abs(angleDelta(targetYaw, input.observerYaw)), pitchDifferenceDegrees = Math.abs(angleDelta(targetPitch, input.observerPitch));
  return { inFov: yawDifferenceDegrees <= input.horizontalFovDegrees / 2 && pitchDifferenceDegrees <= input.verticalFovDegrees / 2, yawDifferenceDegrees, pitchDifferenceDegrees, angularDistanceDegrees: Math.hypot(yawDifferenceDegrees, pitchDifferenceDegrees), usedEyePosition: input.usedEyePosition ?? false };
}

export function classifyFlash(flashedMs: number | undefined, config = EXPERIMENTAL_FLASH_CONFIG): { classification: FlashClassification; remainingMs?: number; experimental: true } {
  if (flashedMs === undefined || !Number.isFinite(flashedMs)) return { classification: "unknown", experimental: true };
  if (flashedMs <= 0) return { classification: "not_flashed", remainingMs: Math.max(0, flashedMs), experimental: true };
  return { classification: flashedMs >= config.heavyMinMs ? "heavily_flashed" : "partially_flashed", remainingMs: flashedMs, experimental: true };
}

export type SmokeRayResult = "clear" | "blocked" | "unknown";
export interface TargetPointVisibility { targetPoint: PlayerTargetPointName; region:"head"|"torso"|"pelvis";edge:boolean;position:Vec3;geometryClear?: boolean; smokeBlocked?: boolean; smokeResult?:SmokeRayResult }
export interface DirectVisualEvaluation {
  roundNumber: number; tick: number; observerPlayerId: string; enemyPlayerId: string; available: boolean; candidate: boolean;
  inFov?: boolean; lineOfSight?: boolean; targetPointVisibility?: TargetPointVisibility[]; geometryClearTargetPointCount?: number; visibleTargetPointCount?: number; testedTargetPointCount?: number;
  flashState?: ReturnType<typeof classifyFlash>; angularDistanceDegrees?: number; distance?: number; confidence: number; evidenceIds: string[]; unavailableContext: string[];
  observerPosition?: Vec3; observerEyePosition?: Vec3; targetPosition?: Vec3;
}
export interface VisualEvaluatorCapabilities { mapGeometryAvailable: boolean; smokeEvaluationAvailable: boolean }
export interface VisualRayEvaluators { geometryClear?: (from:Vec3,to:Vec3)=>boolean; smokeBlocked?: (from:Vec3,to:Vec3)=>boolean|SmokeRayResult }

/** FOV is evaluated, but a production candidate is unavailable until geometry and smoke are both evaluable. */
export function evaluateDirectVisualCandidate(input: { roundNumber: number; tick: number; observerPlayerId: string; enemyPlayerId: string; observer: ReplayPlayerState; enemy: ReplayPlayerState; capabilities: VisualEvaluatorCapabilities; rays?: VisualRayEvaluators; fov?: Partial<FovConfig> }): DirectVisualEvaluation {
  const evidenceId = `direct-visual-r${input.roundNumber}-t${input.tick}-${encodeURIComponent(input.observerPlayerId)}-${encodeURIComponent(input.enemyPlayerId)}`;
  const unavailableContext: string[] = [];
  if (!input.observer.alive || !input.enemy.alive || input.observer.yaw === undefined || input.observer.pitch === undefined || !("z" in input.observer.world) || !("z" in input.enemy.world)) return { roundNumber: input.roundNumber, tick: input.tick, observerPlayerId: input.observerPlayerId, enemyPlayerId: input.enemyPlayerId, available: false, candidate: false, confidence: 0, evidenceIds: [evidenceId], unavailableContext: ["valid alive 3D player state and view angles unavailable"] };
  const config = { ...DEFAULT_FOV_CONFIG, ...input.fov }, scoped = input.observer.scoped === true;
  const origin = input.observer.eyePosition ?? input.observer.world;
  const fov = isTargetInFov({ observerPosition: origin, observerYaw: input.observer.yaw, observerPitch: input.observer.pitch, targetPosition: input.enemy.eyePosition ?? input.enemy.world, horizontalFovDegrees: scoped ? config.scopedHorizontalFovDegrees : config.horizontalFovDegrees, verticalFovDegrees: scoped ? config.scopedVerticalFovDegrees : config.verticalFovDegrees, usedEyePosition: !!input.observer.eyePosition });
  if (!input.observer.eyePosition) unavailableContext.push("eye position unavailable; player origin used as approximation");
  const geometryAvailable=input.capabilities.mapGeometryAvailable&&!!input.rays?.geometryClear, smokeAvailable=input.capabilities.smokeEvaluationAvailable&&!!input.rays?.smokeBlocked;
  if (!geometryAvailable) unavailableContext.push("map_geometry");
  if (!smokeAvailable) unavailableContext.push("smoke_occlusion");
  const flashState = classifyFlash(input.observer.flashedMs); if (flashState.classification === "unknown") unavailableContext.push("flash_influence");
  const available = geometryAvailable && smokeAvailable;
  let points:TargetPointVisibility[]|undefined, visible=0,geometryClearCount=0,smokeUnknownCount=0,smokeBlockedCount=0;
  if(geometryAvailable){const definitions=buildPlayerTargetPoints(origin,input.enemy.world,input.enemy.eyePosition);points=definitions.map(definition=>{const geometryClear=input.rays!.geometryClear!(origin,definition.position);if(geometryClear)geometryClearCount++;const raw=geometryClear&&smokeAvailable?input.rays!.smokeBlocked!(origin,definition.position):undefined,smokeResult=raw===true?"blocked":raw===false?"clear":raw;if(geometryClear&&smokeResult==="clear")visible++;if(geometryClear&&smokeResult==="unknown")smokeUnknownCount++;if(geometryClear&&smokeResult==="blocked")smokeBlockedCount++;return{targetPoint:definition.name,region:definition.region,edge:definition.edge,position:definition.position,geometryClear,...(smokeResult===undefined?{}:{smokeResult}),...(smokeResult==="blocked"?{smokeBlocked:true}:smokeResult==="clear"?{smokeBlocked:false}:{})};});}
  const candidate=geometryAvailable&&smokeAvailable&&fov.inFov&&visible>0,conclusiveNegative=geometryAvailable&&smokeAvailable&&(!fov.inFov||geometryClearCount===0||(geometryClearCount>0&&smokeBlockedCount===geometryClearCount)),evaluationAvailable=candidate||conclusiveNegative;
  if(smokeUnknownCount>0&&!candidate)unavailableContext.push("smoke boundary unresolved for all potentially visible target points");
  const flashFactor=flashState.classification==="heavily_flashed"?.2:flashState.classification==="partially_flashed"?.65:flashState.classification==="unknown"?.5:1;
  return { roundNumber: input.roundNumber, tick: input.tick, observerPlayerId: input.observerPlayerId, enemyPlayerId: input.enemyPlayerId, available:evaluationAvailable, candidate, inFov: fov.inFov,...(geometryAvailable?{lineOfSight:geometryClearCount>0,targetPointVisibility:points,geometryClearTargetPointCount:geometryClearCount,testedTargetPointCount:points!.length}:{}),...(smokeAvailable?{visibleTargetPointCount:visible}:{}), angularDistanceDegrees: fov.angularDistanceDegrees, distance: Math.hypot(input.enemy.world.x-input.observer.world.x,input.enemy.world.y-input.observer.world.y,input.enemy.world.z-input.observer.world.z), observerPosition:{...input.observer.world},observerEyePosition:{...origin},targetPosition:{...input.enemy.world}, flashState, confidence: candidate?Number((.85*(visible/points!.length)*flashFactor).toFixed(4)):evaluationAvailable?.9:0, evidenceIds: [evidenceId], unavailableContext };
}
