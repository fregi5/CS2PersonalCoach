# Tactical FPS Coach - Codex Handoff

## Product Goal

Build an evidence-first replay analysis and coaching platform for round-based
tactical FPS games.

The first supported game is CS2. The long-term architecture should support
other games through adapters, including Valorant if a legal and technically
supported replay-data path becomes available.

This is not only a 2D demo viewer. The product should explain why a round was
won or lost and help average players turn replay data into actionable advice.

The current MVP is specifically composed of two layers:

1. Deterministic, rule-based personal replay analysis.
2. Retrieval and comparison against structurally similar high-level reference rounds.

Training an end-to-end coaching model is not required for the MVP. The system
must first produce reliable structured facts, findings, labels, and high-level
reference cases that may later become training data.

Core product outcomes:

- Per-round 2D routes and playback
- Position heatmaps
- Utility trajectories and timing
- Damage, health, economy, and equipment timelines
- Tradeability, team synchronization, sightline, and decision analysis
- Player-centric replay based on what the selected player could know
- Evidence-backed coaching reports generated through interchangeable LLMs
- Retrieval of multiple similar high-level rounds as contextual references
- Reference sources including professional matches, professional matchmaking,
  and verified elite-ranked public matchmaking
- Side-by-side comparison of routes, spacing, utility timing, and decision timing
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

## Current Product Scope

### Phase 1: Deterministic Personal Review

The first deliverable is a useful replay-analysis product without requiring a
trained tactical model.

Priority analysis areas:

- 2D replay, routes, positions, view direction, and event timeline
- First death, tradeability, and trade timing
- Entry/trader spacing and synchronization
- Flash effectiveness and whether its useful window was exploited
- Utility timing relative to teammate movement
- Damage, health, equipment, and economy changes
- Man-advantage conversion and unnecessary risk
- Route exposure, angle-clearing order, and repeated tendencies
- Confidence-aware death and mistake classification
- One primary issue and at most two secondary issues per round

### Phase 2: High-Level Reference Case Retrieval

The reference library should not be limited to professional tournament matches.
Tournament play, professional matchmaking, and elite public matchmaking have
different communication, coordination, role stability, risk tolerance, and
tactical structure.

Initial reference sources may include:

- Professional tournament matches
- Professional players' Faceit, Premier, or other supported matchmaking demos
- Verified elite-ranked public players and high-Elo specialists
- Curated team-practice or scrim data when legally and technically available
- Strong ordinary-player examples that match the target user's skill bracket

Reference rounds are searchable examples, not unquestionable ground truth and
not an immediate end-to-end training set.

Every reference match should include source and environment metadata such as:

- `sourceType`: `pro_match`, `pro_matchmaking`, `elite_matchmaking`,
  `curated_scrim`, or `skill_bracket_reference`
- Player identity verification status and ranking or competition level
- Queue, platform, region, team-party size, and solo/stack context when known
- Game version, map version, event date, and data provenance
- Whether team voice, fixed roles, or pre-planned tactics are likely available

Each round should also be indexed by tactical and state features such as:

- Map, side, score, round time, alive count, economy, and equipment
- Bomb state, controlled regions, inferred roles, and team formation
- Active utility, recent information, contact timing, and engagement location
- Route shape, spacing, rotation timing, and objective timing

Retrieval should prefer cases from the most comparable environment. For a solo
matchmaking player, elite matchmaking examples may be more relevant than a fully
coordinated professional tournament execute. Professional match cases may still
be useful for utility design, spacing ideals, angle coverage, and team concepts,
but the report must disclose the environment mismatch.

The retrieval layer should return several relevant cases and distributions,
rather than one supposedly correct high-level answer. Comparisons must explain
which observable conditions are similar, which important conditions differ, and
why the selected reference environment is appropriate.

## AI and Agent Boundaries

The Agent is an orchestration and explanation layer, not the source of match
facts.

The Agent may:

- Query parsed match facts and deterministic analyzer results
- Retrieve similar high-level reference cases
- Compare structured timing, position, route, and utility evidence
- Rank existing findings
- Generate player-facing explanations and answer follow-up questions

The Agent and LLM must not:

- Parse raw `.dem` files directly
- Recalculate distances, timing, visibility, or utility effects from prose
- Treat a single professional action as the unique correct decision
- Infer voice communication, planned roles, or tactical intent as known facts
- Label a decision definitively wrong when required context is unavailable
- Judge decision quality only from whether the round was won or lost
- overwrite deterministic evidence returned by analyzers

## Future Model Training

Model training is a later enhancement, not a prerequisite for the current
product.

Possible future work includes:

- Tactical-scene classification
- Round-state value or win-probability estimation
- Action-distribution prediction from structured temporal state
- Repeated tendency detection across many matches
- Offline imitation learning or offline reinforcement learning

Any future model must consume versioned structured state and evidence labels.
An end-to-end `demo -> LLM -> coaching report` pipeline is explicitly out of
scope.

## Current Architecture

```text
CS2 player / professional .dem
  -> Go demo parser (demoinfocs-golang)
  -> canonical match JSON
  -> TypeScript deterministic analyzers
  -> evidence-backed findings and scene features
  -> high-level reference-case index and similarity retrieval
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
9. Define a versioned `RoundSceneFeature` contract for similarity retrieval.
10. Define `ReferenceSourceMetadata` for tournament, professional matchmaking,
    elite matchmaking, scrim, and skill-bracket reference data.
11. Import a small mixed reference corpus and generate round-level metadata.
12. Implement a transparent baseline similarity search before using embeddings.
13. Weight environment compatibility separately from tactical-state similarity.
14. Add a comparison response containing matched features, differing context,
    environment mismatch, and evidence links into both the player round and
    reference cases.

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

## High-Level Reference Case Retrieval Requirements

Start with interpretable retrieval rather than opaque semantic embeddings.

A baseline retrieval score should contain at least two separately inspectable
components:

1. Environment compatibility: tournament or matchmaking context, skill level,
   solo/stack status, queue, region, and likely coordination level.
2. Tactical-state similarity: observable round state, positions, timing, utility,
   formation, and objective conditions.

The final ranking may combine both components, but the API and UI must expose
them separately.

Tactical-state similarity may combine normalized differences and categorical
matches for:

- Map, side, region, and tactical phase
- Round time and alive-count state
- Team and opponent equipment value
- Bomb state and objective progress
- Utility coverage and recent utility usage
- Teammate spacing and formation
- Contact location and first-engagement timing
- Selected player's inferred role and route segment

Every retrieval result should return:

```ts
type ReferenceSourceType =
  | "pro_match"
  | "pro_matchmaking"
  | "elite_matchmaking"
  | "curated_scrim"
  | "skill_bracket_reference";

interface ReferenceSourceMetadata {
  sourceType: ReferenceSourceType;
  verifiedIdentity: boolean;
  playerLevel?: string;
  platform?: string;
  queue?: string;
  region?: string;
  partySize?: number;
  provenance: string;
}

interface ReferenceCaseMatch {
  matchId: string;
  roundNumber: number;
  selectedPlayerId?: string;
  source: ReferenceSourceMetadata;
  environmentCompatibilityScore: number;
  tacticalSimilarityScore: number;
  overallScore: number;
  matchedFeatures: string[];
  differingContext: string[];
  environmentWarnings: string[];
  evidenceIds: string[];
}
```

Never present the highest-scoring reference case as a mandatory solution.
The UI and coaching report should describe it as a comparable example and name
its source environment.

When multiple source types are available, the UI should allow filtering by:

- Closest matchmaking context
- Professional tournament concepts
- Professional-player matchmaking
- Elite public matchmaking
- Similar skill bracket

A report may intentionally show both a context-matched example and a
professional ideal, but it must explain the different purposes of those two
references.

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
- Bind every high-level comparison to both player and reference evidence IDs.
- Preserve game version, map version, event date, source type, queue context,
  ranking level, party size, region, and provenance when available.
- Keep all reference cases separate from normative labels.
- Prefer references from comparable play environments before comparing raw skill.
- Explicitly disclose tournament-versus-matchmaking context mismatches.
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
- No mixed high-level reference corpus or case index is implemented yet.
- The first retrieval implementation should be deterministic and explainable;
  vector embeddings may be added only after the feature contract is validated.
- No end-to-end tactical coaching model is part of the current MVP.
