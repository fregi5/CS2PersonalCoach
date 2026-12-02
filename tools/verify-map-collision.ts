import { readFile, writeFile } from "node:fs/promises";
import { rayCastDiagnostic, validateMapCollisionAsset } from "../src/collision/index.ts";
import type { Vec3 } from "../packages/replay-types/src/index.ts";
function value(name:string){const i=process.argv.indexOf(name),v=i<0?undefined:process.argv[i+1];if(!v)throw new Error(`missing ${name}`);return v;}
const asset=validateMapCollisionAsset(JSON.parse(await readFile(value("--asset"),"utf8")));
const rays=JSON.parse(await readFile(value("--rays"),"utf8")) as Array<{id:string;from:Vec3;to:Vec3;expectedBlocked?:boolean}>;const rows=rays.map(ray=>{const diagnostic=rayCastDiagnostic(asset,ray.from,ray.to),blocked=diagnostic.hit;return{...ray,blocked,diagnostic,matchesExpected:ray.expectedBlocked===undefined?null:ray.expectedBlocked===blocked};});
const report={format:"tactical-fps-map-collision-verification/1.0",mapId:asset.mapId,assetSha256:asset.source.sha256,rayCount:rows.length,mismatchCount:rows.filter(r=>r.matchesExpected===false).length,rows};await writeFile(value("--output"),JSON.stringify(report,null,2)+"\n","utf8");if(report.mismatchCount)process.exitCode=2;
