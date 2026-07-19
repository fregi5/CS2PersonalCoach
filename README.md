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
```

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
