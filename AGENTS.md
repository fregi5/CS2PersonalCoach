# Tactical FPS Coach - Codex Handoff

## Product Goal

Build an evidence-first replay analysis and coaching platform for round-based
tactical FPS games.

The first supported game is CS2. The long-term architecture should support
other games through adapters, including Valorant if a legal and technically
supported replay-data path becomes available.

This is not only a 2D demo viewer. The product should explain why a round was
won or lost and help average players turn replay data into actionable advice.

Core product outcomes:

- Per-round 2D routes and playback
- Position heatmaps
- Utility trajectories and timing
- Damage, health, economy, and equipment timelines
- Tradeability, team synchronization, sightline, and decision analysis
- Player-centric replay based on what the selected player could know
- Evidence-backed coaching reports generated through interchangeable LLMs
- Shared PC and mobile data through a common backend

## Product Principle

LLMs explain verified findings. They must not invent match facts.

Every coaching conclusion should reference structured evidence such as:

- In-game tick and round number
- Player IDs and positions
- Timing windows and distances
- Visibility or information state
- Damage, utility, weapon, or objective events
- Confidence and unavailable context

Deterministic analyzers establish facts. Agent tools expose those facts. LLMs
turn them into understandable coaching language.

## Current Architecture

```text
CS2 .dem
  -> Go demo parser (demoinfocs-golang)
  -> canonical match JSON
  -> TypeScript deterministic analyzers
  -> evidence-backed findings
  -> agent tools
  -> selectable LLM provider
  -> Web / PC / mobile clients
```

The Go parser is isolated from the game-neutral TypeScript analysis layer.
Future game adapters should produce the same canonical model where possible and
use game-specific extensions where necessary.

## Implemented Code

### TypeScript domain and analysis

- `src/domain/model.ts`
  - Match, round, player, state, and event contracts
  - Supports CS2 and future Valorant adapters
  - Contains 3D position, view angles, health, armor, weapon, flash, movement,
    economy, damage, kill, utility, objective, weapon-fire, and flash types
- `src/analysis/tradeability.ts`
  - First deterministic analyzer
  - Reports a first death outside the configured trade-distance threshold
  - Emits tick, player IDs, distance, and threshold as evidence
- `src/analysis/flash-effectiveness.ts`
  - Flash Effectiveness Analyzer v1 (`flash-effectiveness-v1`)
  - Groups victim events by stable canonical projectile ID
  - Classifies effective, harmless teamflash, harmful, mistimed, unconverted,
    or uncertain outcomes with tags, scores, confidence, evidence IDs, and
    limitations
  - Produces versioned `RoundSceneFeatureV1` flash aggregates
- `src/agent/tools.ts`
  - Generic `AgentTool<TInput, TOutput>` contract
  - Exposes `analyze_round` with tradeability findings, ranked findings, flash
    evaluations, and round-scene flash features

### Browser replay

- Canonical JSON is converted into minified per-round Browser Replay Bundles.
- Stable numeric player slots, radar coordinates, gzip files, size reporting,
  and raw engine-spotted sidecars are implemented.
- A usable responsive omniscient player exists at `apps/web/src/App.tsx`.
- It loads metadata/players first and only the selected round, then pre-indexes
  player states, events, routes, and grenade intervals.
- One `PlaybackEngine` owns time/tick, play/pause, seek, sampled-frame and fixed
  time stepping, 0.25–4x speed, and round-end pause.
- An omniscient `ReplayScene` feeds Canvas players, facing, routes, utility,
  objective events, and highlights. Canvas owns no visibility inference.
- Player focus, dimming, and `all`/`selected`/`hidden` routes are independent and
  never claim POV knowledge.
- Missing radar/unknown maps degrade to a labeled debug grid. Only `de_mirage`
  has verified MapRegistry metadata.
- Player-information replay and flash-analysis UI cards are not yet connected.

### Go CS2 parser

- `services/demo-parser-go/go.mod`
  - Go 1.24 module
  - Pins `github.com/markus-wa/demoinfocs-golang/v5 v5.2.0`
- `services/demo-parser-go/cmd/demoparser/main.go`
  - CLI entry point
  - Accepts input demo, output JSON, map ID, sampling interval, and pretty JSON
- `services/demo-parser-go/internal/demoparser/parser.go`
  - Splits rounds with `RoundStart` and `RoundEnd`
  - Samples player state from `FrameDone`
  - Captures damage, kill, weapon fire, flash, grenade projectile, and bomb events
  - Handles explicit round lifecycle states and ignores warmup rounds
  - Handles nil players and world damage defensively
  - Emits stable canonical projectile IDs, three clock coordinates, eye
    positions, raw engine-spotted transitions, capabilities, and parse quality
- `services/demo-parser-go/internal/model/model.go`
  - JSON DTOs matching the TypeScript domain contract

### Tests

- `test/tradeability.test.ts`
  - Tests first-death tradeability behavior
- `test/parser-contract.test.ts`
  - Checks representative Go JSON fields against the TypeScript contract
- `test/fixtures/parsed-match.json`
  - Representative parser output
- `test/flash-effectiveness.test.ts`
  - Covers flash grouping, classification, evidence integrity, fallback IDs,
    incomplete rounds, deterministic output, scene features, and agent-tool
    integration

Run TypeScript tests:

```bash
npm test
```

Node, Web, Go, replay-bundle, parser-contract, and Flash Analyzer tests pass in
the current workspace.

### Replay UI operational notes

- Start with `npm run dev`; production output is created by `npm run build`.
- Load real data with `?bundle=/@fs/E:/cs2demobetter/output/<bundle>/` during
  local Vite development, or enter an HTTP bundle base URL in the page.
- Bundle v1 uses `manifest.json`, `players.json`, `maps/map-metadata.json`, and
  `rounds/round-NNN.json`; raw spotted facts remain separate sidecars.
- `de_mirage` is the only verified map. A bundle radar is optional; absent or
  unknown assets produce a debug grid and capability warning, not a blank page.
- The single ReplayClock is `PlaybackEngine`. Components derive tick/time from
  its snapshot. Player queries use ordered frames, binary search, bounded
  interpolation, shortest-path yaw, maximum state age, and teleport guards.
- Selecting a player highlights/details it without changing time. Route modes
  are `all`, `selected`, and `hidden`; no mode is called POV.
- Timeline supports exact-tick seek and type/player filters. Weapon fire,
  damage, kills, flash, utility phases, and objective events remain available.
- Smoke/fire active areas are approximate; Source 2 utility and C4 gaps are
  surfaced rather than synthesized.
- Canvas updates on requestAnimationFrame without React state on every frame.
  Routes/events are indexed once, timelines are bucketed, and event DOM is
  capped. Development-only metrics expose draw and round counts.
- Vitest covers clock, interpolation, indexing, race-safe round selection,
  focus/routes, missing radar/unknown maps, and responsive-safe controls.
- Complex analyzer additions are paused. Player Information Replay is not
  implemented; engine-spotted is retained only as raw future input.

## Parse Command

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

Player states are sampled, but tactical events retain their original in-game
ticks. The default sample interval is 200 ms.

## Verification Status

- demoinfocs-golang v5.2.0 is the compiled and tested production parser.
- Go 1.24+ tooling, `go.sum`, `gofmt`, unit/integration tests, and builds have
  been exercised locally.
- Real CS2 GOTV demos have been parsed into canonical JSON and manually checked
  at selected round, event, utility, flash, and spotted timings.
- Canonical JSON has been converted into deterministic Browser Replay Bundles;
  JSON/gzip integrity and count preservation are tested.
- The 2D omniscient Mirage replay player builds and its Web tests pass.
- Raw `m_bSpotted` / `m_bSpottedByMask`, flash duration, and flash max-alpha
  fields were cross-checked against demoparser2 0.41.4. demoparser2 remains a
  diagnostic tool only.
- Flash Effectiveness Analyzer v1 has synthetic coverage and has run against a
  real 21-round canonical match. Its labels still require targeted client QA.
- Current production map support is limited to `de_mirage` metadata.

## Immediate Next Tasks

1. Manually exercise full rounds on desktop/mobile, especially dense utility
   rounds and C4 sequences.
2. Add an explicit analysis sidecar before connecting Flash Analyzer cards.
3. Start **Player Information Replay v1** only after omniscient replay QA. That
   phase owns observer selection, engine-spotted information, independent
   knowledge state, age/confidence, known utility, last-known positions, FOV,
   map LOS, smoke edges, and flash influence.
4. Keep new complex analyzers paused while Replay UI behavior stabilizes.

## Player-Centric Replay Direction

The user wants to select a player and judge decisions from that player's actual
information, view direction, and route instead of only using an omniscient view.

The replay should eventually have two modes:

- Omniscient: all players, routes, utility, and events
- Player POV information mode: only information the selected player could know

The player-centric model should distinguish:

- `spotted`: CS2 spotted/radar information
- `inFov`: target lies inside the observer's view cone
- `lineOfSight`: map geometry does not block the target
- `blockedBySmoke`: an active smoke blocks the sightline
- `perceivable`: combined result after flash, smoke, FOV, and geometry
- `lastKnownPosition`: last valid information and its source

Do not treat `Player.IsSpottedBy()` as true line of sight. The library explicitly
documents it as spotted/radar state, not FOV or ray casting.

Suggested future contract:

```ts
interface PlayerPerceptionState {
  tick: number;
  playerId: string;
  visibleEnemyIds: string[];
  spottedEnemyIds: string[];
  audibleEnemyIds: string[];
  lastKnownEnemies: Array<{
    playerId: string;
    position: Vec3;
    lastKnownTick: number;
    source: "vision" | "radar" | "sound" | "teammate";
  }>;
}
```

## Flash State

Current parsing already stores:

- `PlayerState.flashedMs`: remaining flash duration at a sampled state
- `FlashEvent.attackerId`: player who threw the flash
- `FlashEvent.victimId`: flashed player
- `FlashEvent.durationMs`: flash duration

Consider adding `flashSourceId` and `flashProjectileId` to sampled perception
state so the frontend does not need to repeatedly correlate events.

## Visibility Work Required

Exact player visibility is not directly available from the demo alone.

Required stages:

1. Record the spotted relationship matrix with `IsSpottedBy` / `HasSpotted`.
2. Generate a basic FOV cone from position, yaw, pitch, and scoped state.
3. Record smoke start, active area, and expiration events.
4. Obtain CS2 map metadata and collision geometry.
5. Transform world coordinates to radar coordinates.
6. Ray cast from observer eye position to multiple target body points.
7. Intersect sightlines with walls, doors, and active smoke volumes.
8. Combine visibility with flash state into a confidence-aware perception model.

Do not label a player decision as definitively wrong when team voice, planned
roles, or tactical intent are unavailable. Findings should include confidence
and missing context.

## Analysis Roadmap

After real parsing and visibility foundations, prioritize analyzers that can be
supported by reliable evidence:

1. First death and tradeability
2. Entry/trader synchronization and spacing
3. Utility timing relative to team movement
4. Man-advantage conversion and unnecessary risk
5. Route exposure to multiple angles
6. Angle-clearing order and missed high-risk positions
7. Reaction time from first perceivable tick to action
8. Rotation timing based on available information
9. Crossfire and defensive sightline quality
10. Repeated player tendencies across matches

For each round, surface one primary issue and at most two secondary issues.

## UI Direction

Build the usable replay tool as the first screen, not a marketing landing page.

Expected first replay screen:

- Map canvas with player markers, direction, routes, and utility
- Round selector and scrubber timeline
- Play, pause, speed, and step controls
- Player selector and omniscient/player-POV toggle
- Event markers for kills, damage, utility, and bomb actions
- Analysis panel with evidence-linked findings
- Clicking a finding jumps to the relevant tick

Start as a responsive Web application so PC and mobile share the same backend
and data model. Desktop packaging can be added later with Tauri or Electron.

## Important Engineering Constraints

- Keep raw parsing facts separate from inferred tactical findings.
- Preserve original in-game ticks for all events.
- Sampling is acceptable for playback state but not for event timing.
- Avoid sending full raw demo data to an LLM.
- Keep LLM providers behind one adapter interface.
- Bind every generated coaching statement to evidence IDs.
- Use stable team IDs separately from current T/CT side.
- Treat parser warnings and partially corrupt demos as expected input cases.
- Large matches should be split by round for browser delivery.
- Keep a higher-fidelity server representation for analysis and a compact view
  model for browser playback.

## Known Provisional Choices

- The current trade-distance threshold of 900 game units is only an MVP value.
- `maxStateAgeTicks` is currently 16 and assumes approximately 200 ms sampling
  on a 64-tick match.
- Map ID is passed through `-map`; automatic map extraction is not implemented.
- Radar transforms, map assets, geometry, smoke volumes, and LOS are not yet
  implemented.
- No LLM provider is connected yet. Only the agent tool boundary exists.
- Flash Effectiveness Analyzer v1 uses provisional 5,000 ms contact horizon,
  500 ms material-duration threshold, 5,000 ms duration normalization, 400 ms
  weapon-fire follow-up, and 400 ms sampled-state age thresholds.

## Known Risks

- Flash duration is total engine-recorded affected time, not exact full-white
  time. It must not be presented as screen alpha.
- `m_flFlashMaxAlpha` was 255 for every active-flash row in the checked GOTV
  demo and often remained 255 after duration reached zero; it is not part of
  the canonical schema.
- Engine spotted is an engine/radar fact, not LOS, FOV, or actual vision.
- Flash classifications cannot observe voice communication, tactical intent,
  map geometry, or exact smoke-edge visibility. Timing overlap is described as
  overlap, not proof of causation.
- Missing projectile IDs, ambiguous concurrent flashes, old sampled states,
  and incomplete rounds reduce confidence.
- Only Mirage radar metadata and the omniscient replay mode are currently
  supported.
- Browser playback never parses canonical JSON. It loads the manifest, player
  slots, and one selected round; stale round responses cannot overwrite the
  latest selection.
- Smoke/fire circles are approximate 2D areas, not exact 3D volumes or
  visibility. Bomb UI displays only objective events emitted by the parser.
