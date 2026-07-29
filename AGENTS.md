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
- `src/agent/tools.ts`
  - Generic `AgentTool<TInput, TOutput>` contract
  - Exposes `analyze_round`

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
  - Ignores warmup rounds
  - Handles nil players and world damage defensively
- `services/demo-parser-go/internal/model/model.go`
  - JSON DTOs matching the TypeScript domain contract

### Tests

- `test/tradeability.test.ts`
  - Tests first-death tradeability behavior
- `test/parser-contract.test.ts`
  - Checks representative Go JSON fields against the TypeScript contract
- `test/fixtures/parsed-match.json`
  - Representative parser output

Run TypeScript tests:

```bash
npm test
```

At handoff, all three Node tests pass.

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

The previous execution environment had Node 24 but no Go compiler and no real
CS2 `.dem` file.

Therefore:

- TypeScript tests were executed and passed.
- The Go code was written against the official demoinfocs-golang v5.2.0 API.
- The Go module has not yet been compiled locally.
- A real demo has not yet been parsed.
- `go.sum` has not yet been generated.

The first VSCode task must be to compile the Go service and fix any API or
formatting issue revealed by the real toolchain. Do not assume the parser is
production-ready until this succeeds.

## Immediate Next Tasks

1. Install or confirm Go 1.24+.
2. Run `go mod tidy`, `gofmt`, and `go test ./...` in
   `services/demo-parser-go`.
3. Run `go build ./cmd/demoparser`.
4. Parse one real CS2 demo with `-pretty` enabled.
5. Inspect round count, player IDs, states, event ticks, positions, and file size.
6. Add Go unit tests around collector helpers and malformed input handling.
7. Load the generated JSON in the TypeScript analyzer.
8. Replace hard-coded test data with a sanitized real-demo fixture where safe.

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

### Replay UI Development Diagnostics

The following Replay UI features are development and map-authoring aids, not
end-user product features:

- Tactical-area identification/debug panel
- Clickable coordinate probe and coordinate-copy controls
- Tactical-area polygon outlines, overlap highlighting, and unmatched markers
- Replay rendering/performance diagnostics

Keep these tools behind the build tool's development guard
(`import.meta.env.DEV`) and, where applicable, disabled by default behind an
explicit debug toggle. Production builds must not render visible entry points,
panels, polygon overlays, coordinate probes, or performance diagnostics for
these tools. The omniscient user replay should show replay facts without map
authoring/debug decoration.

A URL served by the Vite development server (for example,
`http://127.0.0.1:5173/?bundle=/@fs/...`) is a developer/test view. The `/@fs/`
bundle path is also a Vite-only local filesystem mechanism and is not an
end-user deployment URL. Validate the user-facing view through a production
build (`npm run build`) served from `dist/web` with a deployable bundle URL.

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

## Information and Auditory Engine Status

- `src/information/` implements observer-scoped spotted/damage evidence,
  last-known enemy state, direct-vs-possible-team knowledge, and a
  player-information replay scene. It never reads future ticks or exposes live
  enemy world truth in the normal information scene.
- `src/sound/` implements Sound Engine v0 as separate emission, XY reception,
  noticeability, and anonymous auditory-evidence layers.
- Canonical sound emissions may contain emitter identity and exact XYZ for
  deterministic server analysis. Public `auditory/round-NNN.json` files must
  exclude both.
- Sound radii and noticeability weights outside engine-provided `PlayerSound`
  radius are versioned provisional configuration, not official CS2 constants.
- The verified demo yielded 1,089 `Footstep` callbacks and zero `PlayerSound`
  callbacks, so engine-radius coverage and callback correlation remain
  unverified for real data.
- Player-information, auditory, polygon, coordinate-probe, and world-truth
  comparison controls remain development diagnostics. Omniscient replay must
  continue to render canonical/bundle facts without residual last-known marks.

## Known Provisional Choices

- The current trade-distance threshold of 900 game units is only an MVP value.
- `maxStateAgeTicks` is currently 16 and assumes approximately 200 ms sampling
  on a 64-tick match.
- Map ID is passed through `-map`; automatic map extraction is not implemented.
- Radar transforms, map assets, geometry, smoke volumes, and LOS are not yet
  implemented.
- No LLM provider is connected yet. Only the agent tool boundary exists.
