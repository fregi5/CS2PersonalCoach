import type { RawEngineSpottedTransition, ReplayFrame, ReplayPlayer, ReplayPlayerState, Vec3 } from "../../packages/replay-types/src/index.ts";
import { buildPlayerTargetPoints,type PlayerTargetPointName } from "../geometry/player-target-points.ts";
import { rayCastDiagnostic } from "./bvh.ts";
import type { CollisionRayDiagnostic, MapCollisionAsset } from "./model.ts";

export interface CollisionCalibrationRay { targetPoint:PlayerTargetPointName;region:"head"|"torso"|"pelvis";edge:boolean;to:Vec3;diagnostic:CollisionRayDiagnostic }
export interface CollisionCalibrationCase {
  id:string;roundNumber:number;tick:number;demoFrame:number;demoTimeMs:number;
  observerSlot:number;observerId?:string;observerName?:string;targetSlot:number;targetId?:string;targetName?:string;
  observerStateTick:number;observerStateAgeTicks:number;observerEyePosition:Vec3;targetWorld:Vec3;
  geometrySnapshotSource:"spotted_transition"|"sampled_frame";
  engineSpotted:true;rayResult:"all_clear"|"partly_blocked"|"all_blocked";rays:CollisionCalibrationRay[];
  manualExpectedBlocked:null;manualVerificationStatus:"pending";
}
export interface TemporalCollisionSample { tick:number;demoFrame:number;timeMs?:number;forward:"all_clear"|"partly_blocked"|"all_blocked";reverse:"all_clear"|"partly_blocked"|"all_blocked" }
export interface TemporalCollisionClassification { classification:"near_far_candidate"|"persistent_partial_candidate"|"indeterminate";reason:string;samples:TemporalCollisionSample[] }

function latestFrame(frames:ReplayFrame[],tick:number):ReplayFrame|undefined { let result:ReplayFrame|undefined;for(const frame of frames){if(frame.tick>tick)break;result=frame;}return result; }
function stateFor(frame:ReplayFrame|undefined,slot:number):ReplayPlayerState|undefined{return frame?.players.find(player=>player.slot===slot);}
function vec3(value:ReplayPlayerState["world"]):Vec3|undefined{return"z" in value?value:undefined;}
function directionalResult(asset:MapCollisionAsset,observer:ReplayPlayerState,target:ReplayPlayerState):TemporalCollisionSample["forward"]|undefined{const base=vec3(target.world);if(!observer.alive||!target.alive||!observer.eyePosition||!base)return;const points=buildPlayerTargetPoints(observer.eyePosition,base,target.eyePosition),blocked=points.filter(point=>rayCastDiagnostic(asset,observer.eyePosition!,point.position).hit).length;return blocked===0?"all_clear":blocked===points.length?"all_blocked":"partly_blocked";}

/** Experimental continuity heuristic; this is QA evidence, not production visibility. */
export function classifyTemporalCollisionWindow(asset:MapCollisionAsset,frames:ReplayFrame[],tick:number,observerSlot:number,targetSlot:number,followingFrameCount=3):TemporalCollisionClassification{
  const start=frames.findIndex(frame=>frame.tick>tick),selected=(start<0?[]:frames.slice(start,start+followingFrameCount)),samples:TemporalCollisionSample[]=[];for(const frame of selected){const observer=stateFor(frame,observerSlot),target=stateFor(frame,targetSlot);if(!observer||!target)continue;const forward=directionalResult(asset,observer,target),reverse=directionalResult(asset,target,observer);if(forward&&reverse)samples.push({tick:frame.tick,demoFrame:frame.demoFrame,...(frame.timeMs===undefined?{}:{timeMs:frame.timeMs}),forward,reverse});}
  if(!samples.length)return{classification:"indeterminate",reason:"no complete adjacent sampled frames",samples};if(samples.some(sample=>sample.forward==="all_clear"))return{classification:"near_far_candidate",reason:"the previously blocked direction becomes all_clear in an adjacent sampled frame",samples};if(samples.every(sample=>sample.forward!=="all_clear"&&sample.reverse!=="all_clear")&&samples.some(sample=>sample.forward==="partly_blocked"||sample.reverse==="partly_blocked"))return{classification:"persistent_partial_candidate",reason:"both directions remain at most partly_blocked; this can be a head sliver or a static near/far hold and requires more evidence",samples};return{classification:"indeterminate",reason:"adjacent directional results do not match either temporal pattern",samples};
}

/** Engine-spotted is only a candidate selector. It is never used as LOS ground truth. */
export function buildCollisionCalibrationCase(asset:MapCollisionAsset,roundNumber:number,frames:ReplayFrame[],transition:RawEngineSpottedTransition,players:ReplayPlayer[]):CollisionCalibrationCase|undefined{
  if(!transition.spotted||transition.synthetic||transition.observerSlot===undefined||transition.targetSlot===undefined||!transition.targetWorld)return;
  const frame=latestFrame(frames,transition.tick),observer=stateFor(frame,transition.observerSlot),observerEye=transition.observerEyePosition??observer?.eyePosition;if(!observerEye||(!transition.observerEyePosition&&(!frame||!observer?.alive)))return;
  const target=stateFor(frame,transition.targetSlot),sampledOrigin=target&&vec3(target.world),height=target?.eyePosition&&sampledOrigin?target.eyePosition.z-sampledOrigin.z:64,targetEye=transition.targetEyePosition??{x:transition.targetWorld.x,y:transition.targetWorld.y,z:transition.targetWorld.z+height},exact=!!transition.observerEyePosition&&!!transition.targetEyePosition;const rays=buildPlayerTargetPoints(observerEye,transition.targetWorld,targetEye).map(point=>({targetPoint:point.name,region:point.region,edge:point.edge,to:point.position,diagnostic:rayCastDiagnostic(asset,observerEye,point.position)}));
  const blocked=rays.filter(ray=>ray.diagnostic.hit).length,player=(slot:number)=>players.find(value=>value.slot===slot);
  const stateTick=exact?transition.tick:frame?.tick??transition.tick;return{id:`collision-calibration:r${roundNumber}:t${transition.tick}:o${transition.observerSlot}:p${transition.targetSlot}`,roundNumber,tick:transition.tick,demoFrame:transition.demoFrame,demoTimeMs:transition.demoTimeMs,observerSlot:transition.observerSlot,...(player(transition.observerSlot)?.id?{observerId:player(transition.observerSlot)!.id,observerName:player(transition.observerSlot)!.name}:{}),targetSlot:transition.targetSlot,...(player(transition.targetSlot)?.id?{targetId:player(transition.targetSlot)!.id,targetName:player(transition.targetSlot)!.name}:{}),observerStateTick:stateTick,observerStateAgeTicks:transition.tick-stateTick,observerEyePosition:{...observerEye},targetWorld:{...transition.targetWorld},geometrySnapshotSource:exact?"spotted_transition":"sampled_frame",engineSpotted:true,rayResult:blocked===0?"all_clear":blocked===rays.length?"all_blocked":"partly_blocked",rays,manualExpectedBlocked:null,manualVerificationStatus:"pending"};
}

export function selectStableCalibrationCases(cases:CollisionCalibrationCase[],limit:number):CollisionCalibrationCase[]{const ordered=[...cases].sort((a,b)=>a.roundNumber-b.roundNumber||a.tick-b.tick||a.observerSlot-b.observerSlot||a.targetSlot-b.targetSlot),reciprocal=new Set(ordered.map(value=>`${value.roundNumber}:${value.tick}:${value.observerSlot}:${value.targetSlot}`));return ordered.sort((a,b)=>Number(reciprocal.has(`${b.roundNumber}:${b.tick}:${b.targetSlot}:${b.observerSlot}`))-Number(reciprocal.has(`${a.roundNumber}:${a.tick}:${a.targetSlot}:${a.observerSlot}`))||a.roundNumber-b.roundNumber||a.tick-b.tick||a.observerSlot-b.observerSlot).slice(0,limit);}
