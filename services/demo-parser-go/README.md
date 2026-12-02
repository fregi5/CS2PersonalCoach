# CS2 Demo Parser

This service converts a CS2 `.dem` binary into the canonical match JSON consumed
by the TypeScript analysis engine.

## Dependency

The parser is pinned to:

```text
github.com/markus-wa/demoinfocs-golang/v5 v5.2.0
```

## Output

Player states are sampled at a configurable interval. Tactical events retain
their original in-game ticks. The initial schema includes:

- 3D position, yaw, pitch, health, armor, flash duration, stance, and movement
- active weapon, ammunition, money, and equipment value
- damage, eliminations, shots, flashes, grenade path points, and bomb events
- round boundaries, winner, end reason, players, teams, and parser warnings

## Round lifecycle and utility phases

Round ticks are observations of public demoinfocs events: `startTick` is
`RoundStart`, `freezeEndTick` is `RoundFreezetimeEnd`, `resultTick` is
`RoundEnd`, and `officialEndTick` is `RoundEndOfficial`. `status` is `official`
when result and official-end exist, `result_only` when the winner/result exists
without an official-end event, and `partial` only when `RoundEnd` is missing.
The legacy `complete` field is true exactly for `official`. A `result_only`
round still has a known winner and end reason. `parseQuality` reports observed
status and anomalies; it is not a claim that the result was manually checked in
the game client.

Every sampled state and tactical event records three clocks. `tick` is
`GameState().IngameTick()` (the game-server tick, not a demo frame),
`demoFrame` is `Parser.CurrentFrame()`, and `demoTimeMs` is
`Parser.CurrentTime()` in milliseconds. Round start, result, and official end
record the same three coordinates.

`sourceDemoSha256` is the SHA-256 of the input bytes and is also used as the
content-based match `id`. Persistent `projectileId` values are deterministic
within the source demo, for example `grenade:r07:e428:t18352`. The random
demoinfocs `UniqueID()` is used only as an in-memory correlation key and is
never serialized as a persistent ID.

Utility phases have these literal meanings:

- `thrown`: the projectile entity was created.
- `bounce`: the projectile entity bounced; `bounceNumber` is the library's
  observed bounce count.
- `projectile_destroyed`: the projectile entity was removed. This is not
  labeled as an explosion and its position is not guaranteed to be the blast
  center.
- `flash_exploded` / `he_exploded`: a dedicated flash / HE explosion event.
- `smoke_started` / `smoke_expired`: the smoke popped / fully faded.
- `fire_started` / `fire_expired`: for Source 2, inferno entity creation and
  destruction are preferred (`eventSource: inferno_entity`). The older
  fire-grenade game events are supplemental and are de-duplicated when the
  inferno event exists.

Source 2 fire events may still be absent or incomplete. The parser cannot
promise a complete fire trajectory. If an inferno has no reliable entity
position, `position` is omitted and an anomaly is recorded.

Dedicated grenade events expose a grenade entity ID; the parser includes a
canonical projectile ID only when it can reliably associate that entity with a
previously observed projectile. Otherwise `correlationStatus` is `unlinked`
and no projectile ID is invented.

`mapIdSource` is `argument` for `-map`, `parser` for a map name received from
the demo header/server-info messages, and `unknown` otherwise. Filenames are
never used to infer a map.

## Run

```bash
go run ./cmd/demoparser \
  -input match.dem \
  -output match.json \
  -map de_mirage \
  -sample-ms 200 \
  -pretty
```

The CLI defaults the output path to the input filename with a `.json` extension.

## Raw engine spotted transitions

The production parser listens for `events.PlayerSpottersChanged` and reads the
target's complete current spotter set with `target.IsSpottedBy(observer)`. It
groups callbacks by round/tick/target and compares only the final set in a tick
with the previous committed tick. Identical sets do not create transitions;
multiple spotters and empty final sets remain explicit. RoundStart resets state
without synthetic removals, while RoundEnd and EOF flush pending groups.

Canonical `engineSpottedTransitions` contain sorted previous/current/added/
removed sets, raw callback count, deterministic event ID, source
`player_spotters_changed`, and semantics `engine_spotted_radar`. Raw callbacks
stay in eventdiagnostic reports rather than inflating canonical or browser JSON.
The capability distinguishes callback observation from transition availability.

Player `position` remains the pawn/feet position. Sampled states additionally
contain optional `eyePosition` when `Player.PositionEyes()` confirms that CS2
eye-offset fields were present. The parser does not perform ray casts; future
LOS work still requires map geometry, FOV, and smoke handling.

## Raw sound emission facts

The canonical parser records event-timed `soundEmissions` for footstep,
`PlayerSound`, weapon fire/reload, item drop, grenade throw/bounce/detonation,
and bomb actions. These are source facts for server-side analysis; recording an
emission does not prove that another player heard or noticed it.

When both callbacks exist, `Footstep` and `PlayerSound` are correlated only for
the same player, in the same round, within the documented two-tick diagnostic
window. A `PlayerSound` radius is retained as `engine_event`; all other missing
radii remain `unavailable` in canonical JSON. The parser never inserts guessed
CS2 radii. `soundDiagnostics` reports exact/near matches and unmatched events.

For the currently verified real demo, demoinfocs v5.2.0 produced 1,089
`Footstep` callbacks and no `PlayerSound` callbacks. All 1,089 footsteps were
therefore unmatched, and engine radius availability was zero. This is an
observed property of that demo/API path, not a statement that CS2 sound is
absent.

## Spotted timing diagnostic

The standalone diagnostic compares raw `m_bSpottedByMask.0000` / `.0001`
property callbacks, `events.PlayerSpottersChanged`, the `FrameDone` matrix, and
the transition the canonical collector would emit. It does not change the
canonical schema or perform FOV, LOS, smoke, or actual-vision inference.

```powershell
.\demoparser.exe `
  -input match.dem `
  -diagnose-spotted `
  -observer 76561198000000001 `
  -target 76561198000000002 `
  -tick-from 1000 `
  -tick-to 1100 `
  -output spotted-diagnostic.json `
  -diagnostic-csv spotted-diagnostic.csv `
  -pretty
```

Observer and target filters are optional. JSON contains timing comparisons and
missed/duplicate counters; CSV contains samples for manual review. `OnUpdate`
is public in demoinfocs v5.2.0. Handlers are attached when a pawn is first seen
at `FrameDone`; the immediate registration callback is suppressed because it
is not a Demo update. Entity-creation updates before first attachment cannot be
observed through this extra handler, although the library's internally attached
`PlayerSpottersChanged` handler may cover them.

A client radar marker, a rendered enemy model, and a raw spotted-mask bit are
distinct observations. The diagnostic never names the mask LOS or actual
vision.

## Batch event-capability diagnostic

`cmd/eventdiagnostic` is independent from canonical parsing. It measures real
`Footstep`, `PlayerSound`, and `PlayerSpottersChanged` callbacks across one or
many demos and writes one machine-readable JSON report. A failed or corrupt
demo is recorded and does not stop the remaining batch. Default reports contain
only relative filenames and omit player names; use `-include-debug-names` only
for a private local report.

Single file:

```powershell
go run ./cmd/eventdiagnostic `
  -input E:\demos\match.dem `
  -output E:\reports\match-events.json `
  -source-label official_matchmaking `
  -max-samples 100 `
  -pretty
```

Recursive directory batch:

```powershell
go run ./cmd/eventdiagnostic `
  -input E:\demos\pro `
  -output E:\reports\pro-events.json `
  -recursive `
  -source-label pro_match `
  -max-samples 100 `
  -pretty
```

Run different known sources separately. The tool accepts `pro_match`,
`official_matchmaking`, `faceit`, `public_matchmaking`, `local_pov`, and
`unknown`; it never infers provenance from filenames. Spotter results describe
only engine spotted/radar relationships, not LOS, FOV, visibility, or
perceivability. Footstep/PlayerSound matching is diagnostic correlation within
the same player and round, not causation or production sound association.

`-diagnose-fields` is a separate cross-parser export for optional pawn
properties. It safely probes `m_bSpotted`, both `m_bSpottedByMask` segments,
`m_flFlashDuration`, and `m_flFlashMaxAlpha`, records the actual property paths,
and inventories pawn properties containing `Spotted` or `Flash`. The default
is one exact snapshot every 16 ingame ticks; use `-field-sample-ticks 1` only
with a narrow `-tick-from` / `-tick-to` window. These diagnostics do not change
canonical output.

## Build from Git or a source snapshot

In a valid Git checkout, use the ordinary build command:

```bash
go build -o demoparser.exe ./cmd/demoparser
```

For a source ZIP/snapshot with no valid Git metadata, disable only Go's VCS
stamping step:

```bash
go build -buildvcs=false -o demoparser.exe ./cmd/demoparser
```

`-buildvcs=false` is not a permanent fix for broken metadata in a real Git
repository. Repair the repository metadata instead. The build process never
deletes or recreates `.git`.

## Optional integration tests

Set `CS2_TEST_DEMO` to exercise a real demo plus 4 KiB-tail, 75%, and 25%
truncations created in temporary directories. Set `CS2_POV_DEMO` to exercise a
POV demo. Tests skip when the corresponding variable is absent; the originals
are opened read-only and never modified.
