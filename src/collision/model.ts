import type { Vec3 } from "../../packages/replay-types/src/index.ts";

export const MAP_COLLISION_FORMAT = "tactical-fps-map-collision/1.0" as const;
export interface Aabb { min: Vec3; max: Vec3 }
export interface CollisionTriangle { a: Vec3; b: Vec3; c: Vec3 }
export interface GeometrySourceInfo { sceneIndex?:number;nodeIndex:number;nodeName?:string;meshIndex:number;meshName?:string;primitiveIndex:number;materialIndex?:number;materialName?:string;groupNames:string[];extras?:Record<string,unknown> }
export type VisualCollisionClassification="included"|"excluded"|"unknown";
export interface VisualCollisionDecision { classification:VisualCollisionClassification;matchedGroup?:string;reason:string;source:GeometrySourceInfo }
export interface CollisionTriangleSource { source:GeometrySourceInfo;classification:VisualCollisionClassification;matchedGroup?:string;reason:string }
export interface BvhNode { bounds: Aabb; left?: number; right?: number; triangleStart?: number; triangleCount?: number }
export interface MapCollisionAsset {
  format: typeof MAP_COLLISION_FORMAT;
  mapId: string;
  coordinateSystem: "cs2-world-xyz";
  units: "source-unit";
  source: { fileName: string; sha256: string; attribution: string; license: string; transform: string };
  bounds: Aabb;
  triangles: CollisionTriangle[];
  triangleIndices: number[];
  bvh: BvhNode[];
  triangleSources?: CollisionTriangleSource[];
  metadata?: { geometryVersion:string;importerVersion:string;exclusionRulesVersion:string;coordinateTransform:string;coordinateAlignmentVerified:false;visualGroupingVerified:false;productionAvailable:false;includesUnknownGroups:boolean;redistributable:false;gltfSha256:string;bufferSha256s:string[] };
  statistics: { inputVertexCount: number; inputFaceCount: number; triangleCount: number; rejectedTriangleCount: number; bvhNodeCount: number };
}
export interface RayHit { triangleIndex: number; distance: number; position: Vec3 }
export type CollisionRayDiagnostic = { start:Vec3;end:Vec3;hit:false;geometryVersion:string } | { start:Vec3;end:Vec3;hit:true;hitDistance:number;hitPosition:Vec3;triangleIndex:number;source?:GeometrySourceInfo;classification?:VisualCollisionClassification;matchedGroup?:string;geometryVersion:string };
export interface StaticGeometryLosCapability { implementationAvailable:true;geometryImported:boolean;coordinateAlignmentVerified:boolean;visualGroupingVerified:boolean;productionAvailable:false;reasons:string[] }
export function staticGeometryLosCapability(asset?:MapCollisionAsset):StaticGeometryLosCapability{const metadata=asset?.metadata;const reasons:string[]=[];if(!asset)reasons.push("no imported collision asset");if(asset&&!metadata)reasons.push("legacy asset has no glTF verification metadata");if(metadata&&!metadata.coordinateAlignmentVerified)reasons.push("Demo and glTF coordinate alignment is not manually verified");if(metadata&&!metadata.visualGroupingVerified)reasons.push("visual collision group classification is not manually verified");return{implementationAvailable:true,geometryImported:!!asset,coordinateAlignmentVerified:metadata?.coordinateAlignmentVerified??false,visualGroupingVerified:metadata?.visualGroupingVerified??false,productionAvailable:false,reasons};}
export function validateMapCollisionAsset(value:unknown,expectedMapId="de_mirage"):MapCollisionAsset{const asset=value as Partial<MapCollisionAsset>;if(!asset||asset.format!==MAP_COLLISION_FORMAT)throw new Error("unsupported collision asset format");if(asset.mapId!==expectedMapId)throw new Error(`collision mapId mismatch: expected ${expectedMapId}`);if(asset.coordinateSystem!=="cs2-world-xyz"||asset.units!=="source-unit")throw new Error("collision coordinate system must be cs2-world-xyz/source-unit");if(!asset.source?.sha256||!asset.source.attribution||!asset.source.license)throw new Error("collision asset provenance is incomplete");if(!Array.isArray(asset.triangles)||!asset.triangles.length||!Array.isArray(asset.triangleIndices)||!Array.isArray(asset.bvh)||!asset.bvh.length)throw new Error("collision asset geometry/BVH is empty");if(asset.triangleIndices.some(i=>!Number.isInteger(i)||i<0||i>=asset.triangles!.length))throw new Error("collision triangle index out of range");if(asset.triangleSources&&asset.triangleSources.length!==asset.triangles.length)throw new Error("collision triangle source count does not match triangle count");return asset as MapCollisionAsset;}
