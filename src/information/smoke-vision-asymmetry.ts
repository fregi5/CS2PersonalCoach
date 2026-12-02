import type { RoundEvent, Vec3 } from "../domain/model.ts";
import type { DirectVisualEvaluation } from "./direct-visual.ts";
import { activeSmokeIntervals, type SmokeInterval } from "./smoke-occlusion.ts";

export type DirectionalGeometryResult = "all_clear" | "partly_blocked" | "all_blocked";
export interface SmokeVisionAsymmetryConfig { smokeAssociationRadius: number; actionHorizonTicks: number }
export const DEFAULT_SMOKE_VISION_ASYMMETRY_CONFIG: SmokeVisionAsymmetryConfig = { smokeAssociationRadius: 220, actionHorizonTicks: 32 };
export interface SmokeVisionAsymmetryCandidate {
  id: string; classification: "smoke_edge_asymmetry_candidate" | "one_way_smoke_advantage_candidate";
  roundNumber: number; tick: number; observerPlayerId: string; targetPlayerId: string;
  observerEngineSpottedTarget: true; targetEngineSpottedObserver: false;
  observerGeometry: DirectionalGeometryResult; targetGeometry: DirectionalGeometryResult;
  observerInFov: true; targetInFov: true; nearbySmokeIds: string[]; nearestSmokeDistance: number;
  actionEvidence: Array<{ type: "weapon_fire" | "damage"; tick: number }>;
  evidenceIds: string[]; limitations: string[]; manualVerificationStatus: "pending";
}
export interface SmokeVisionAsymmetryReport { candidates: SmokeVisionAsymmetryCandidate[]; rejectedCounts: Record<string, number> }

const finiteVec3 = (value: Vec3 | undefined): value is Vec3 => !!value && [value.x, value.y, value.z].every(Number.isFinite);
function rayResult(value: DirectVisualEvaluation): DirectionalGeometryResult | undefined {
  const clear=value.geometryClearTargetPointCount,tested=value.testedTargetPointCount;
  if(clear===undefined||tested===undefined||tested<=0)return;
  return clear===0?"all_blocked":clear===tested?"all_clear":"partly_blocked";
}
function pointSegmentDistance(point:Vec3,from:Vec3,to:Vec3):number{
  const d={x:to.x-from.x,y:to.y-from.y,z:to.z-from.z},length2=d.x*d.x+d.y*d.y+d.z*d.z;
  const t=length2===0?0:Math.max(0,Math.min(1,((point.x-from.x)*d.x+(point.y-from.y)*d.y+(point.z-from.z)*d.z)/length2));
  return Math.hypot(point.x-(from.x+d.x*t),point.y-(from.y+d.y*t),point.z-(from.z+d.z*t));
}
function actions(events:RoundEvent[],tick:number,horizon:number,observerId:string,targetId:string):Array<{type:"weapon_fire"|"damage";tick:number}>{
  return events.filter(event=>event.tick>=tick&&event.tick<=tick+horizon&&((event.type==="weapon_fire"&&event.playerId===observerId)||(event.type==="damage"&&event.attackerId===observerId&&event.victimId===targetId))).map(event=>({type:event.type as "weapon_fire"|"damage",tick:event.tick})).sort((a,b)=>a.tick-b.tick||a.type.localeCompare(b.type));
}

/**
 * Selects reciprocal, smoke-adjacent information asymmetry for QA. Engine Spotted is not LOS;
 * the broad-phase radius associates a smoke but never claims its actual boundary or shape.
 */
export function analyzeSmokeVisionAsymmetry(input:{evaluations:DirectVisualEvaluation[];smokeIntervals:SmokeInterval[];events?:RoundEvent[];engineSpottedAt:(observerId:string,targetId:string,tick:number)=>boolean|undefined;config?:Partial<SmokeVisionAsymmetryConfig>}):SmokeVisionAsymmetryReport{
  const config={...DEFAULT_SMOKE_VISION_ASYMMETRY_CONFIG,...input.config};
  if(!Number.isFinite(config.smokeAssociationRadius)||config.smokeAssociationRadius<=0)throw new Error("smokeAssociationRadius must be finite and greater than zero");
  if(!Number.isInteger(config.actionHorizonTicks)||config.actionHorizonTicks<0)throw new Error("actionHorizonTicks must be a non-negative integer");
  const ordered=[...input.evaluations].sort((a,b)=>a.roundNumber-b.roundNumber||a.tick-b.tick||a.observerPlayerId.localeCompare(b.observerPlayerId)||a.enemyPlayerId.localeCompare(b.enemyPlayerId));
  const byDirection=new Map(ordered.map(value=>[`${value.roundNumber}\0${value.tick}\0${value.observerPlayerId}\0${value.enemyPlayerId}`,value]));
  const rejectedCounts:Record<string,number>={},candidates:SmokeVisionAsymmetryCandidate[]=[];const reject=(reason:string)=>{rejectedCounts[reason]=(rejectedCounts[reason]??0)+1;};
  for(const forward of ordered){
    const spotted=input.engineSpottedAt(forward.observerPlayerId,forward.enemyPlayerId,forward.tick),reverseSpotted=input.engineSpottedAt(forward.enemyPlayerId,forward.observerPlayerId,forward.tick);
    if(spotted!==true||reverseSpotted!==false)continue;
    const reverse=byDirection.get(`${forward.roundNumber}\0${forward.tick}\0${forward.enemyPlayerId}\0${forward.observerPlayerId}`);if(!reverse){reject("reciprocal_evaluation_unavailable");continue;}
    if(forward.inFov!==true||reverse.inFov!==true){reject("reciprocal_fov_not_satisfied");continue;}
    if(forward.flashState?.classification==="heavily_flashed"||reverse.flashState?.classification==="heavily_flashed"){reject("heavy_flash_explains_asymmetry");continue;}
    const observerGeometry=rayResult(forward),targetGeometry=rayResult(reverse);if(!observerGeometry||!targetGeometry){reject("static_geometry_unavailable");continue;}
    if(observerGeometry==="all_blocked"||targetGeometry==="all_blocked"){reject("static_geometry_can_explain_asymmetry");continue;}
    const from=forward.observerEyePosition??forward.observerPosition,to=forward.targetPosition;if(!finiteVec3(from)||!finiteVec3(to)){reject("three_dimensional_positions_unavailable");continue;}
    const smokeDistances=activeSmokeIntervals(input.smokeIntervals,forward.tick).map(smoke=>({smoke,distance:pointSegmentDistance(smoke.center,from,to)})).filter(value=>value.distance<=config.smokeAssociationRadius).sort((a,b)=>a.distance-b.distance||a.smoke.id.localeCompare(b.smoke.id));
    if(!smokeDistances.length){reject("no_active_smoke_near_sight_segment");continue;}
    const actionEvidence=actions(input.events??[],forward.tick,config.actionHorizonTicks,forward.observerPlayerId,forward.enemyPlayerId),classification=actionEvidence.length?"one_way_smoke_advantage_candidate":"smoke_edge_asymmetry_candidate";
    const evidenceIds=[...new Set([...forward.evidenceIds,...reverse.evidenceIds,...smokeDistances.map(value=>`smoke:${value.smoke.id}`),...actionEvidence.map(value=>`${value.type}:t${value.tick}`)])].sort();
    candidates.push({id:`smoke-asymmetry-r${forward.roundNumber}-t${forward.tick}-${encodeURIComponent(forward.observerPlayerId)}-${encodeURIComponent(forward.enemyPlayerId)}`,classification,roundNumber:forward.roundNumber,tick:forward.tick,observerPlayerId:forward.observerPlayerId,targetPlayerId:forward.enemyPlayerId,observerEngineSpottedTarget:true,targetEngineSpottedObserver:false,observerGeometry,targetGeometry,observerInFov:true,targetInFov:true,nearbySmokeIds:smokeDistances.map(value=>value.smoke.id),nearestSmokeDistance:Number(smokeDistances[0]!.distance.toFixed(3)),actionEvidence,evidenceIds,limitations:["engineSpotted is not line of sight or proof the model was noticed","smoke proximity uses a conservative broad phase and does not reconstruct the irregular smoke boundary","dynamic smoke deformation and HE-created gaps are not evaluated","candidate requires CS2 client review"],manualVerificationStatus:"pending"});
  }
  return{candidates,rejectedCounts:Object.fromEntries(Object.entries(rejectedCounts).sort(([a],[b])=>a.localeCompare(b)))};
}
