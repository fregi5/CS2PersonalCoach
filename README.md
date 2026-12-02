# Tactical FPS Coach

An evidence-first analysis engine for tactical FPS replays. The first target is
CS2, while the domain model and agent tools are designed to support additional
round-based FPS games.

## Product rule

The language model explains verified findings. It does not invent match facts.
Every coaching conclusion must point to structured evidence such as a tick,
position, timing window, or event.

## Current vertical slice

- Game-neutral match, round, player state, and event types
- CS2 `.dem` to JSON CLI powered by demoinfocs-golang v5.2.0
- Round splitting and configurable player-state sampling
- Damage, kill, weapon fire, flash, grenade, and bomb events
- A first-death tradeability analyzer
- Agent-facing tool contracts
- Node-native tests with no runtime dependencies

## Run

```bash
npm test
npm run build
```

## Canonical data and Browser Replay Bundle v1

Canonical match JSON is the high-fidelity server representation. It retains
world coordinates, sampled player facts, exact event clocks, parser quality,
and all raw supported events for deterministic analysis. It is never replaced
or modified by the bundle builder and is not intended to be sent directly to a
browser.

Browser Replay Bundle v1 (`tactical-fps-replay/1.0`) is a minified, per-round
JSON view model for Web and mobile playback. Player IDs are replaced by stable
numeric slots wherever they can be mapped, while `players.json` provides the
reverse mapping. Unknown/world identities remain explicit and are never mapped
to a normal player. Each JSON file is retained and also emitted as `.json.gz`.

```bash
npm run build:replay -- \
  --input /path/to/canonical-match.json \
  --output /path/to/replay-bundle \
  --map-data /path/to/map-data.json \
  --radar-image /optional/local/radar.png
```

Production output is minified by default. Add `--pretty` only for debugging.
The optional radar image is copied locally; no radar image is embedded in this
repository or required to build the data bundle.

Output structure:

```text
replay-bundle/
  manifest.json(.gz)
  players.json(.gz)
  rounds/round-001.json(.gz) ...
  maps/map-metadata.json(.gz)
  size-report.json(.gz)
```

Map metadata must state `mapId`, `posX`, `posY`, positive `scale`, zero
`rotate`, radar dimensions, source, and attribution. Non-zero rotation is
rejected until it can be implemented and verified. An optional
`lowerLevelMaxUnits` selects lower/upper radar level. Coordinates are not
clamped; `outOfBounds` reports points outside the configured radar dimensions.
An unknown map or mismatched metadata fails the build. Currently the repository
contains `maps/mirage/de_mirage.json`; its translation values are attributed to
the Valve overview metadata exposed by demoinfocs and should be rechecked
against the installed CS2 VPK after map asset updates.

The builder currently uses whole-file `JSON.parse`. Streaming canonical input
is a future optimization for larger matches. The bundle does not infer FOV,
LOS, smoke occlusion, communication, or last-known positions. Future knowledge
state belongs in per-observer `perception/round-NNN.json` sidecars referencing
the same stable player slots; multiple observers are not automatically treated
as shared team knowledge. Canonical data now includes same-tick-normalized
engine spotted/radar set transitions from `PlayerSpottersChanged` plus
`IsSpottedBy`. Replay bundles preserve compatible edge transitions in
`raw-perception/round-NNN.json`; these raw bits are not LOS, FOV, visibility, or
last-known-position inference.

`size-report.json` records canonical input bytes, total bundle JSON/gzip bytes,
and per-round sizes. The verified local `de_mirage` build from the 24-round
canonical v1 JSON measured 36,923,083 input bytes, 38,179,900 bundle JSON bytes,
and 2,698,786 gzip bytes (the totals exclude `size-report.json` itself). The
readable bundle is slightly larger because it retains world coordinates and
adds radar coordinates; per-round splitting plus gzip provides the delivery
reduction.

## Parse a CS2 demo

Install Go 1.24 or newer, then run:

```bash
cd services/demo-parser-go
go mod download
go run ./cmd/demoparser \
  -input /path/to/match.dem \
  -output /path/to/match.json \
  -map de_mirage \
  -sample-ms 200 \
  -pretty
```

`-sample-ms` controls player-state density. Events are not sampled: kills,
damage, utility, flash, weapon fire, and bomb events keep their actual in-game
tick. The map is currently supplied explicitly because it is needed later for
world-to-radar coordinate conversion.

## Planned boundaries

```text
demo adapter -> canonical match model -> deterministic analyzers
             -> evidence store -> agent tools -> LLM explanation
```

The parser is isolated from analyzers, agent tools, and clients. Additional game
adapters can produce the same canonical JSON contract.

## Omniscient 2D Replay Player v1

The first Web client is a replay tool, not a landing page. Its architecture is
split into platform-neutral layers:

- `packages/replay-types`: manifest, player, round, frame, state, event, and
  future perception-sidecar contracts plus runtime validation.
- `packages/replay-core`: `ReplayDataSource`, bounded HTTP round caching, one
  DOM-free `PlaybackEngine`, per-round indexes, and an omniscient scene builder.
- `apps/web`: React controls and a device-pixel-ratio-aware Canvas renderer.

Start development:

```bash
npm install
npm run dev
```

The client reads the bundle URL from `VITE_REPLAY_BASE_URL`, the `bundle` query
parameter, or the editable field at the top of the player. For example, when
Vite is running from this repository and the private output remains outside
`public/`:

```text
http://127.0.0.1:5173/?bundle=/@fs/E:/cs2demobetter/output/<bundle>/
```

For a deployed client, serve the bundle from an HTTP endpoint and enter its
base URL. The source loads only `manifest.json`, `players.json`, and the selected
round; the bounded LRU cache retains at most four visited rounds. Responses from
an older selection are ignored when the user switches rounds again.
The 36+ MB canonical JSON is never requested by the Web app.

If `manifest.radarImage` is null, use “选择本地 Mirage 雷达图” to select a
legally obtained local image. It stays in the browser session as an object URL,
is never uploaded, and is revoked when replaced or on unmount. No unlicensed
radar image is bundled. Without one, the Canvas draws a debug grid and boundary;
players, routes, events, and controls continue to work, while visual map
alignment remains unavailable for verification.

Controls include round navigation, play/pause, sampled-frame and ±1 second
steps, seek, 0.25–4× speed, player selection, exact-tick event jumps, event
filters, and `all`/`selected`/`hidden` route modes. Player selection is only an
omniscient focus and never enters POV. Routes are pre-indexed, stop at the
current tick, and split across death, long gaps, teleports, and level changes.
Dense timelines and event lists are capped. Smoke/fire circles are approximate
2D areas, not 3D occlusion. Available C4 events are shown without inventing
missing state. Desktop uses a map/sidebar layout; below 900 px panels stack and
touch targets expand.

Verification commands:

```bash
npm run typecheck  # strict tsc --noEmit
npm test           # Node bundle tests + Vitest core/data/UI tests
npm run build      # typecheck followed by the Vite production build
```

Only `de_mirage` has verified MapRegistry metadata in v1. Unknown maps use the
debug grid with an explicit warning instead of aborting. Omniscient mode remains
a direct replay of bundle facts. Development builds additionally expose an
experimental Player Information mode backed by per-round `raw-perception/` and
`auditory/` sidecars. It reconstructs observer-scoped spotted/damage knowledge,
last-known positions, and anonymous auditory contacts; it does not claim FOV,
geometry LOS, smoke occlusion, or voice communication.
The `PlaybackEngine` has no React, DOM, Canvas, fetch, or Node file-system
dependency; `ReplayDataSource` keeps transport behind an interface. This allows
future Tauri and React Native renderers to reuse the core. Those clients and
perception inference are not implemented yet.

Development mode reports loaded round bytes, state/event/route counts, draw
time, tick, player selection, and route mode. Production hides this panel.
Interpolation is bounded by sample gap, state age, and teleport distance; yaw
uses the shortest angular path and is mirrored after radar Y-axis inversion.
Pitch remains an unmodified detail field rather than affecting the top-down
arrow. Dead players leave no residual position marker in omniscient mode. The
Canvas consumes a prepared `ReplayScene`,
leaving future observer knowledge logic outside rendering.

### Player information and auditory engines v0

`src/information/` builds evidence and player/team knowledge without reading
future ticks. Direct observer knowledge and possible team sharing remain
separate. Missing Mirage connection data is represented as unavailable and
therefore does not cause invented area propagation. `PlayerInformationScene`
never renders live enemy world truth; a development-only comparison switch is
explicitly labelled as world truth.

`src/sound/` keeps four layers separate:

1. canonical `SoundEmissionFact` (server truth, including emitter and XYZ);
2. XY radius reception for a particular listener;
3. provisional noticeability scoring;
4. public anonymous auditory evidence and short footstep tracks.

The public `auditory/round-NNN.json` sidecar deliberately omits emitter identity
and exact source position. Distance, repetition, duration, masking, and listener
state weights are centralized, versioned provisional values—not CS2 official
constants. Z is retained for tactical-area lookup but is not used as acoustic
distance. No wall, floor, portal, occlusion, HRTF, or teammate voice model is
implemented.

The unified information-state work is documented in
`docs/player-information-system.md`. Engine-spotted open and close transitions
now drive current-source state; after close, last-known position freezes.
Unknown enemies never receive world-truth coordinates. Direct visual FOV,
multi-body-point LOS/smoke interfaces, experimental flash classification, and
single-sample exposure windows exist as deterministic TypeScript components.
Mirage tactical polygons are not collision geometry, so real LOS and smoke
evaluation remain unavailable and the experimental UI reports that capability
gap explicitly.

Static collision tooling is documented in `docs/map-collision.md`. It provides
provenance-required offline OBJ and external-BIN glTF 2.0 importers, normalized
collision JSON, deterministic AABB BVH, finite-segment triangle ray casts, and
a verification CLI. A local Mirage `world_physics` export can now be imported
for diagnostics, while production map-geometry capability remains unavailable
until coordinate alignment and visual-obstruction groups are manually verified.
Raw/generated map geometry stays out of Replay Bundles and Git until
redistribution rights are reviewed.

In the verified real demo, demoinfocs emitted 1,089 `Footstep` events but zero
`PlayerSound` events. Consequently the parser could not recover engine sound
radius or validate `Footstep`/`PlayerSound` timing correlation for that file.
It preserves this absence in diagnostics and the TypeScript layer falls back to
clearly labelled provisional radii.

Export a single audibility QA record with:

```bash
npx tsx tools/export-auditory-diagnostic.ts \
  --input output/sound-v0-canonical.json \
  --output diagnostics/auditory-v0-sample.json
```

### Raw engine-spotted facts

The Go parser listens for `PlayerSpottersChanged`, reads the current Source 2
spotter set through `target.IsSpottedBy(observer)`, groups duplicate callbacks
by round/tick/target, and commits only the final changed set in that tick.
Unchanged callbacks remain diagnostic counts. Round boundaries reset state
without inventing synthetic removed edges. This event timing is independent of
the 200 ms player-position sample.

`engineSpotted` means only that the engine spotted-mask bit was set for that
observer/target ordering. demoinfocs explicitly documents that it is not LOS or
FOV and may behave unexpectedly with multiple spotters. Demo type and Source 2
network-property completeness can make the capability partial or unavailable.
The parser reports callback and transition availability separately in
`match.capabilities.engineSpotted`. An unavailable capability is distinct from
an available query whose current spotter set is empty. Full semantics and the
old edge-field migration are documented in
`docs/engine-spotted-normalization.md`.

For timing investigations, the Go CLI provides a separate
`-diagnose-spotted` mode. It compares raw property callbacks,
`PlayerSpottersChanged`, `FrameDone`, and canonical-transition timing and writes
JSON plus a QA CSV. See `services/demo-parser-go/README.md`; diagnostic mode
does not alter normal canonical output.

Sampled player states retain `position` at the pawn/feet and add optional
`eyePosition` from `Player.PositionEyes()` only when the CS2 eye-offset fields
were available. No ray tracing is performed. Future visibility work still
requires three-dimensional map geometry, FOV, smoke volumes, and separate
per-observer inference.

## Flash Effectiveness Analyzer v1

`src/analysis/flash-effectiveness.ts` deterministically groups per-victim flash
events by canonical projectile ID and evaluates enemy impact, teammate cost,
and verified conversion. Results retain raw victim durations, contact evidence,
stable evidence IDs, confidence, tags, and limitations. `analyze_round` returns
the flash evaluations plus `RoundSceneFeatureV1` alongside existing
tradeability findings.

Version `flash-effectiveness-v1` uses provisional, centralized MVP parameters:

- 5,000 ms post-pop contact horizon;
- 500 ms material-impact threshold;
- 5,000 ms duration normalization ceiling;
- 400 ms weapon-fire follow-up window;
- 400 ms maximum sampled-state age.

Flash duration is engine-recorded total affected time, not exact full-white
duration. `flashMaxAlpha` is absent from the canonical input and is not inferred;
diagnostics found it unsuitable as current screen opacity. Engine spotted is
medium-reliability engine/radar evidence, never LOS or actual vision. The
analyzer does not infer voice plans, tactical intent, map geometry, smoke
visibility, or causation from timing overlap alone.
