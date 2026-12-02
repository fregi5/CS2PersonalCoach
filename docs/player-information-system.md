# Player Information System v1

The information pipeline keeps four layers separate:

1. parser and replay-bundle facts;
2. positive information evidence (`engine_spotted_radar` and future
   `direct_visual_candidate`);
3. a deterministic `PlayerInformationState` rebuilt at the requested tick;
4. a Canvas-independent `PlayerInformationSceneBuilder`.

`engine_spotted_radar` is the Source 2 spotted-mask relationship. It is not
field of view, line of sight, visibility, attention, or proof that a player saw
the model. A removal only closes this source. The state then freezes its last
reliable sampled position; it never follows later world truth. An enemy that
has never acquired evidence has no position in the information state.

Direct visual evaluation runs alive/valid-state and configurable 3D FOV checks
before geometry, twelve body-silhouette rays, smoke occlusion, and experimental flash
classification. Normal and scoped horizontal/vertical FOV values live in
`direct-visual.ts`. Flash thresholds are centralized but provisional:
`flashedMs` is remaining effect time, not exact screen alpha, and a partial
flash does not automatically negate a candidate.

The repository currently contains radar images, tactical polygons, and a small
area-connection graph. None is collision geometry. It also lacks a verified
Source 2 smoke volume model. Therefore production direct-visual evaluation is
currently unavailable. Interfaces accept explicit ray evaluators for isolated
tests and a future map adapter, but production must not default missing LOS or
smoke results to clear.

### Experimental smoke occlusion boundary

`src/information/smoke-occlusion.ts` now reconstructs smoke lifetimes from the
canonical `smoke_started` and `smoke_expired` events. Lifetimes are half-open:
the start tick is active and the expiry tick is inactive. Matching uses only a
canonical projectile ID or grenade entity ID; missing starts, missing expiry,
duplicate starts, missing 3D positions, and unlinked events remain explicit
anomalies instead of being guessed.

The geometric evaluator intersects finite eye-to-target segments with a
configurable axis-aligned ellipsoid. This is deliberately an experimental
adapter, not a claim that Source 2 adaptive voxel smoke is ellipsoidal. It does
not yet model density, expansion, dissipation, HE-created gaps, or dynamic smoke
deformation. A local Valve resource named `models/dev/adaptive_smoke_bounds`
was found, but its name alone is not sufficient evidence for gameplay-visible
bounds. No radius or height is hard-coded from that asset.

`SmokeVolumeConfig.calibrated` is the production safety gate. Test fixtures use
synthetic dimensions with `calibrated: false`; in that state ray diagnostics may
run, while `smokeOcclusionCapability().available` remains false and Direct
Visual Candidate must remain unavailable. Enabling it requires a documented,
version-matched parameter source plus real-demo/client calibration.

`SmokeVisionAsymmetryAnalyzer` provides a simpler QA path that does not pretend
to reconstruct the irregular smoke boundary. At the same tick it requires both
directions to be in FOV, both static-geometry results to be at least partially
clear, an explicit `engineSpotted` true/false asymmetry, and an active smoke near
the eye-to-target segment. Heavy flash and static `all_blocked` cases are
rejected as alternative explanations. A subsequent shot or damage upgrades the
label from `smoke_edge_asymmetry_candidate` to
`one_way_smoke_advantage_candidate`; neither label is a confirmed one-way smoke.
The association radius is only a conservative smoke-proximity broad phase, not
a smoke-radius or visibility claim. Every result remains pending client review.

Export real-bundle QA candidates with:

```bash
npm run qa:smoke-asymmetry -- \
  --bundle output/<replay-bundle> \
  --asset maps/mirage/collision-generated/<version>/collision.json \
  --output output/smoke-vision-asymmetry-qa.json
```

The paired CSV includes round, ingame tick, demo frame/time, player IDs and
names, both directional static-geometry results, nearby smoke IDs/distance, and
subsequent weapon-fire or damage evidence. It is a QA export, not a finding.

Production scope is intentionally narrower: bullet-created smoke holes and a
full irregular smoke simulation are not planned. `HeSmokeDisruptionAnalyzer`
selects only explicit `he_exploded` events near an active canonical smoke and
attaches combat events from an explicitly configured post-HE window. Both the
association distance and duration are uncalibrated QA parameters; proximity and
temporal overlap never assert that a visible gap or causal conversion occurred.

```bash
npm run qa:he-smoke -- \
  --input output/canonical.json \
  --output output/he-smoke-disruption-qa.json \
  --smoke-core-radius 75 \
  --duration-ticks 192
```

### Visibility v1 decision semantics

Smoke ray evaluation is tri-state. A ray through the conservative smoke core is
`blocked`; a ray near the possible irregular outer volume is `unknown`; only a
ray clearly outside every active smoke broad phase is `clear`. One statically
clear body point with a smoke result of `clear` can form a direct-visual
candidate. If every potentially visible point is `unknown`, the evaluation is
unavailable and cannot close a prior visual source or move its last-known
position. If every point is blocked by static geometry or the smoke core, the
negative evaluation is conclusive.

HE core hits remain separate `HeSmokeDisruptionCandidate` evidence. They do not
turn the entire smoke clear and do not bypass tri-state smoke evaluation. This
keeps the deterministic information system usable without inventing an
irregular boundary or a guaranteed HE sight corridor.

Required next data is a legally obtained, version-matched CS2 collision mesh
with doors/dynamic blockers represented, plus a measured smoke lifecycle and
3D density/volume model. Only after real-demo/client QA should visual candidates
enter non-debug player-information replay.

`VisualExposureWindow` preserves even a single positive sample. Duration may
later influence attention confidence, but does not delete geometric evidence.
Confidence describes evidence/model reliability only; it never means the human
player certainly noticed the target.
