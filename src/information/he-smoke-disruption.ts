import type { RoundEvent, UtilityEvent, Vec3 } from "../domain/model.ts";
import { activeSmokeIntervals, type SmokeInterval } from "./smoke-occlusion.ts";

export interface HeSmokeDisruptionConfig {
  /** Conservative inner-core radius around smoke detonation, not the full irregular smoke radius. */
  smokeCoreRadius: number;
  disruptionDurationTicks: number;
  calibrated: boolean;
  source: string;
}
export interface HeSmokeDisruptionCandidate {
  id: string;
  roundNumber: number;
  smokeId: string;
  heProjectileId?: string;
  heExplodeTick: number;
  demoFrame: number;
  demoTimeMs: number;
  hePosition: Vec3;
  smokePosition: Vec3;
  distance: number;
  windowStartTick: number;
  windowEndTick: number;
  weaponFireTicks: number[];
  damageTicks: number[];
  killTicks: number[];
  status: "candidate";
  manualVerificationStatus: "pending";
  limitations: string[];
}
export interface HeSmokeDisruptionReport {
  productionAvailable: false;
  candidates: HeSmokeDisruptionCandidate[];
  rejectedCounts: { invalidHePosition: number; noActiveSmoke: number; outsideSmokeCore: number };
}

const isVec3=(value:UtilityEvent["position"]):value is Vec3=>value!==undefined&&"z" in value&&[value.x,value.y,value.z].every(Number.isFinite);
const isHe=(event:RoundEvent):event is UtilityEvent=>event.type==="utility"&&event.phase==="he_exploded";
const distance=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

/** Selects HE/smoke proximity for QA; it never asserts that the HE opened a visible hole. */
export function analyzeHeSmokeDisruptions(input:{roundNumber:number;events:RoundEvent[];smokeIntervals:SmokeInterval[];config:HeSmokeDisruptionConfig}):HeSmokeDisruptionReport{
  const {config}=input;if(!Number.isFinite(config.smokeCoreRadius)||config.smokeCoreRadius<=0)throw new Error("smokeCoreRadius must be finite and greater than zero");if(!Number.isInteger(config.disruptionDurationTicks)||config.disruptionDurationTicks<=0)throw new Error("disruptionDurationTicks must be a positive integer");
  const candidates:HeSmokeDisruptionCandidate[]=[],rejectedCounts={invalidHePosition:0,noActiveSmoke:0,outsideSmokeCore:0};
  for(const [index,event] of input.events.filter(isHe).sort((a,b)=>a.tick-b.tick||a.demoFrame-b.demoFrame).entries()){
    if(!isVec3(event.position)){rejectedCounts.invalidHePosition++;continue;}const active=activeSmokeIntervals(input.smokeIntervals,event.tick);if(!active.length){rejectedCounts.noActiveSmoke++;continue;}let matched=false;
    for(const smoke of active){const separation=distance(event.position,smoke.center);if(separation>config.smokeCoreRadius)continue;matched=true;const start=event.tick,end=event.tick+config.disruptionDurationTicks,within=input.events.filter(value=>value.tick>=start&&value.tick<=end),weaponFireTicks=within.filter(value=>value.type==="weapon_fire").map(value=>value.tick),damageTicks=within.filter(value=>value.type==="damage").map(value=>value.tick),killTicks=within.filter(value=>value.type==="elimination").map(value=>value.tick);
      candidates.push({id:`he-smoke-disruption-r${input.roundNumber}-t${event.tick}-${event.projectileId??index}-${smoke.id}`,roundNumber:input.roundNumber,smokeId:smoke.id,...(event.projectileId?{heProjectileId:event.projectileId}:{}),heExplodeTick:event.tick,demoFrame:event.demoFrame,demoTimeMs:event.demoTimeMs,hePosition:{...event.position},smokePosition:{...smoke.center},distance:Number(separation.toFixed(3)),windowStartTick:start,windowEndTick:end,weaponFireTicks:[...new Set(weaponFireTicks)].sort((a,b)=>a-b),damageTicks:[...new Set(damageTicks)].sort((a,b)=>a-b),killTicks:[...new Set(killTicks)].sort((a,b)=>a-b),status:"candidate",manualVerificationStatus:"pending",limitations:["HE explosion is inside a configurable conservative smoke core, not a reconstructed irregular smoke volume","smoke core radius and disruption duration are explicit experimental parameters","core containment does not prove that a useful gap opened along any player sightline","weapon fire, damage and kills in the window are temporal context, not causal attribution","candidate requires CS2 client review"]});
    }if(!matched)rejectedCounts.outsideSmokeCore++;
  }
  candidates.sort((a,b)=>a.roundNumber-b.roundNumber||a.heExplodeTick-b.heExplodeTick||a.smokeId.localeCompare(b.smokeId));return{productionAvailable:false,candidates,rejectedCounts};
}
