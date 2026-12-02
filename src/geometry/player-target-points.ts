import type { Vec3 } from "../../packages/replay-types/src/index.ts";

export type PlayerTargetPointName="head_center"|"head_crown"|"head_crown_left"|"head_crown_right"|"head_crown_outer_left"|"head_crown_outer_right"|"chest_center"|"left_shoulder"|"right_shoulder"|"pelvis"|"left_side"|"right_side";
export interface PlayerTargetPoint { name:PlayerTargetPointName;position:Vec3;region:"head"|"torso"|"pelvis";edge:boolean }

/** Diagnostic body silhouette. Offsets are observer-relative, not fixed world axes. */
export function buildPlayerTargetPoints(observerEye:Vec3,targetOrigin:Vec3,targetEye?:Vec3):PlayerTargetPoint[]{
  const dx=targetOrigin.x-observerEye.x,dy=targetOrigin.y-observerEye.y,length=Math.hypot(dx,dy),side=length>1e-7?{x:-dy/length,y:dx/length}:{x:0,y:1},eye=targetEye??{x:targetOrigin.x,y:targetOrigin.y,z:targetOrigin.z+64};
  const point=(name:PlayerTargetPointName,z:number,lateral:number,region:PlayerTargetPoint["region"],edge:boolean):PlayerTargetPoint=>({name,position:{x:targetOrigin.x+side.x*lateral,y:targetOrigin.y+side.y*lateral,z},region,edge});
  return[point("head_center",eye.z,0,"head",false),point("head_crown",eye.z+6,0,"head",true),point("head_crown_left",eye.z+5,-5,"head",true),point("head_crown_right",eye.z+5,5,"head",true),point("head_crown_outer_left",eye.z+6,-10,"head",true),point("head_crown_outer_right",eye.z+6,10,"head",true),point("chest_center",eye.z-16,0,"torso",false),point("left_shoulder",eye.z-14,-10,"torso",true),point("right_shoulder",eye.z-14,10,"torso",true),point("pelvis",eye.z-32,0,"pelvis",false),point("left_side",eye.z-22,-15,"torso",true),point("right_side",eye.z-22,15,"torso",true)];
}
