import assert from "node:assert/strict";
import test from "node:test";
import type { DirectVisualEvaluation } from "../src/information/direct-visual.ts";
import { analyzeSmokeVisionAsymmetry } from "../src/information/smoke-vision-asymmetry.ts";
import type { SmokeInterval } from "../src/information/smoke-occlusion.ts";
import type { UtilityEvent } from "../src/domain/model.ts";

const smokeEvent:UtilityEvent={type:"utility",tick:5,demoFrame:5,demoTimeMs:50,utilityKind:"Smoke Grenade",phase:"smoke_started",position:{x:50,y:10,z:32},projectileId:"p",correlationStatus:"linked",eventSource:"game_event"};
const smoke:SmokeInterval={id:"projectile:p",startTick:5,endTick:30,center:{x:50,y:10,z:32},startEvent:smokeEvent};
const evaluation=(observer:string,target:string,changes:Partial<DirectVisualEvaluation>={}):DirectVisualEvaluation=>({roundNumber:1,tick:10,observerPlayerId:observer,enemyPlayerId:target,available:false,candidate:false,inFov:true,geometryClearTargetPointCount:changes.geometryClearTargetPointCount??12,testedTargetPointCount:12,observerPosition:observer==="a"?{x:0,y:0,z:0}:{x:100,y:0,z:0},observerEyePosition:observer==="a"?{x:0,y:0,z:64}:{x:100,y:0,z:64},targetPosition:target==="b"?{x:100,y:0,z:0}:{x:0,y:0,z:0},flashState:{classification:"not_flashed",remainingMs:0,experimental:true},confidence:0,evidenceIds:[`${observer}-${target}`],unavailableContext:["smoke_occlusion"],...changes});
const spotted=(observer:string,target:string)=>observer==="a"&&target==="b";

test("reciprocal static-clear spotted asymmetry near active smoke becomes a QA candidate",()=>{const report=analyzeSmokeVisionAsymmetry({evaluations:[evaluation("b","a"),evaluation("a","b")],smokeIntervals:[smoke],engineSpottedAt:spotted});assert.equal(report.candidates.length,1);assert.equal(report.candidates[0]?.classification,"smoke_edge_asymmetry_candidate");assert.deepEqual(report.candidates[0]?.nearbySmokeIds,["projectile:p"]);});
test("observer action upgrades only the label and preserves candidate limitations",()=>{const report=analyzeSmokeVisionAsymmetry({evaluations:[evaluation("a","b"),evaluation("b","a")],smokeIntervals:[smoke],events:[{type:"damage",tick:12,demoFrame:12,demoTimeMs:120,attackerId:"a",victimId:"b",amount:20}],engineSpottedAt:spotted});assert.equal(report.candidates[0]?.classification,"one_way_smoke_advantage_candidate");assert.deepEqual(report.candidates[0]?.actionEvidence,[{type:"damage",tick:12}]);assert.equal(report.candidates[0]?.manualVerificationStatus,"pending");});
test("FOV, heavy flash, all-blocked geometry and distant smoke reject common false positives",()=>{const cases:[DirectVisualEvaluation,DirectVisualEvaluation,SmokeInterval,string][]= [
  [evaluation("a","b"),evaluation("b","a",{inFov:false}),smoke,"reciprocal_fov_not_satisfied"],
  [evaluation("a","b"),evaluation("b","a",{flashState:{classification:"heavily_flashed",remainingMs:2000,experimental:true}}),smoke,"heavy_flash_explains_asymmetry"],
  [evaluation("a","b",{geometryClearTargetPointCount:0}),evaluation("b","a"),smoke,"static_geometry_can_explain_asymmetry"],
  [evaluation("a","b"),evaluation("b","a"),{...smoke,center:{x:50,y:1000,z:32}},"no_active_smoke_near_sight_segment"]
 ];for(const [a,b,s,reason] of cases){const report=analyzeSmokeVisionAsymmetry({evaluations:[a,b],smokeIntervals:[s],engineSpottedAt:spotted});assert.equal(report.candidates.length,0);assert.equal(report.rejectedCounts[reason],1);}});
test("output order is deterministic and expiry tick is not active",()=>{const values=[evaluation("a","b"),evaluation("b","a")];const first=analyzeSmokeVisionAsymmetry({evaluations:values,smokeIntervals:[smoke],engineSpottedAt:spotted}),second=analyzeSmokeVisionAsymmetry({evaluations:[...values].reverse(),smokeIntervals:[smoke],engineSpottedAt:spotted});assert.deepEqual(first,second);const expired=analyzeSmokeVisionAsymmetry({evaluations:values.map(value=>({...value,tick:30})),smokeIntervals:[smoke],engineSpottedAt:spotted});assert.equal(expired.candidates.length,0);});
