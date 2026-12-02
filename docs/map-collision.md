# Static map collision v1

## Current capability

A local VRF export of Mirage `world_physics` is available in this workspace,
but its coordinate alignment and visual-obstruction groups have not been
manually verified. Importing it therefore does **not** make production
`mapGeometryAvailable` true. Tactical polygons, radar images and the area graph
are never used as wall geometry.

## Local asset locations

Put a legally obtained, version-matched source mesh here. glTF must be a glTF
2.0 JSON file with its referenced external BIN beside it:

```text
maps/mirage/collision-source/world_physics_physics.gltf
maps/mirage/collision-source/world_physics_physics.bin
```

Write generated runtime data here:

```text
maps/mirage/collision-generated/<geometry-version>/
  collision.json
  metadata.json
  import-report.json
```

Both directories are ignored because the source or derived game asset may not
be redistributable. Do not commit either until its license has been reviewed.
The collision asset is a server/analysis resource and is not copied into every
Replay Bundle.

The glTF importer supports external-buffer glTF 2.0, triangle primitives,
indexed and sequential geometry, accessor offsets/strides, node TRS/matrices,
hierarchies and mesh instances. It rejects GLB, data/network URIs, path escape,
multiple buffers, sparse accessors, compressed/unknown extensions and
non-triangle modes instead of silently producing a partial production asset.

## Import

The input vertices must be transformable into canonical CS2 world XYZ using an
explicit combination of scale, optional Y/Z swap, and axis flips:

```powershell
npm run import:collision -- `
  --input maps/mirage/collision-source/world_physics_physics.gltf `
  --output maps/mirage/collision-generated/de_mirage-world-physics-VERSION `
  --map de_mirage `
  --attribution "USER SUPPLIED SOURCE AND AUTHOR" `
  --license "ACTUAL LICENSE OR PRIVATE-USE BASIS" `
  --vrf-source2-coordinates
```

`--vrf-source2-coordinates` reverses the explicit Source-2-to-glTF axis and
metre conversion emitted by VRF after applying each glTF node transform. Do
not select a transform by visual guesswork. Confirm several known Demo world
coordinates against recognizable geometry before changing the verification
flag. Existing output is not overwritten unless `--force` is supplied.

The importer:

- decodes glTF accessors and applies column-major world transforms;
- retains scene/node/mesh/primitive/material/group provenance per triangle;
- classifies explicit playerclip, npcclip, grenadeclip, ladder and sky groups
  as excluded; unverified interaction groups remain `unknown`;
- rejects invalid indices, non-finite coordinates, and degenerate triangles;
- records SHA-256, attribution, license, and the exact transform;
- constructs a median-split AABB BVH;
- emits minified `tactical-fps-map-collision/1.0` JSON plus metadata and a
  human-readable import report.

`--include-unknown-for-diagnostic` may include unknown groups in a local BVH
for comparison rays. Such an asset is explicitly diagnostic and cannot enable
production LOS. Original/exported assets and generated collision data remain
ignored and are not copied into Replay Bundles.

## Verification rays

Create a local JSON array of manually selected rays:

```json
[
  {
    "id": "example-clear-or-blocked",
    "from": { "x": 0, "y": 0, "z": 64 },
    "to": { "x": 100, "y": 0, "z": 64 },
    "expectedBlocked": true
  }
]
```

Then run:

```powershell
npm run verify:collision -- `
  --asset maps/mirage/collision-generated/de_mirage.collision.json `
  --rays diagnostics/mirage-collision-rays.json `
  --output diagnostics/mirage-collision-report.json
```

The command exits with code 2 if any expected result differs. A successful
synthetic test does not validate Mirage coordinates or mesh completeness.

## Real-Demo calibration candidates

Generate a review queue from an existing Replay Bundle without treating
engine-spotted as LOS truth:

```powershell
npm run calibrate:collision -- `
  --asset maps/mirage/collision-generated/<geometry-version>/collision.json `
  --bundle output/sound-v0-replay `
  --output diagnostics/mirage-collision-calibration.json `
  --limit 30
```

The JSON stores five traceable rays per candidate and leaves
`manualExpectedBlocked` as `null`. The companion CSV contains the three Demo
clocks, player names, sampled-state tick/age, and the diagnostic result for
client review. Candidate moments come from engine-spotted starts only to reduce
the search space; engine-spotted is not used as FOV or LOS ground truth.

After human review, copy independently confirmed clear/blocked coordinates to
the verification-ray input. Edge cases with old sampled states, smoke, dynamic
doors, breakables, or player occlusion must not be used to mark coordinate or
group verification complete.

For this project, the near/far perspective disadvantage itself（近大远小）is
called **“究极劣势枪位”**. The first recommendation is not to choose that
position for a duel. If crossing or challenging is necessary, use a full-speed
wide swing to shorten the one-way exposure window, or use an effective flash
to disrupt the opponent's stable hold first. Detection still requires
calibrated directional evidence; `all_blocked`, engine-spotted, or an
unverified sampled ray result alone is not enough.

## Runtime semantics

`rayCastSegment()` tests a finite segment against the BVH and returns the first
triangle hit. Intersections at the ray origin or exact target endpoint are
excluded to reduce self-occlusion. `createGeometryClear()` supplies the existing
multi-target-point Direct Visual interface.

Static LOS is only one input. Until a verified smoke-volume evaluator exists,
`DirectVisualEvaluation.available` and `candidate` remain false even when FOV
and static geometry are clear. Static geometry does not establish actual player
vision, attention, dynamic-door state, breakable state, player occlusion, or
smoke visibility.
