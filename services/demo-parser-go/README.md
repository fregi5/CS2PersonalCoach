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
