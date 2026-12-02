package demoparser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"

	"tacticalfpscoach/demoparser/internal/model"
)

func TestSampleTicks(t *testing.T) {
	tests := []struct {
		name           string
		tickRate       int
		sampleInterval int
		want           int
	}{
		{name: "64 tick", tickRate: 64, sampleInterval: 200, want: 13},
		{name: "128 tick", tickRate: 128, sampleInterval: 200, want: 26},
		{name: "zero tick rate clamps to one", tickRate: 0, sampleInterval: 200, want: 1},
		{name: "sub-tick interval clamps to one", tickRate: 64, sampleInterval: 1, want: 1},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			collector := collector{sampleInterval: test.sampleInterval}
			if got := collector.sampleTicks(test.tickRate); got != test.want {
				t.Fatalf("sampleTicks(%d) = %d, want %d", test.tickRate, got, test.want)
			}
		})
	}
}

func TestPlayerID(t *testing.T) {
	if got := playerID(nil); got != "" {
		t.Fatalf("playerID(nil) = %q, want empty", got)
	}
	if got := playerID(&common.Player{SteamID64: 76561198000000001, EntityID: 7}); got != "76561198000000001" {
		t.Fatalf("Steam player ID = %q", got)
	}
	if got := playerID(&common.Player{EntityID: 42, IsBot: true}); got != "bot:42" {
		t.Fatalf("bot ID = %q", got)
	}
}

func TestFlashEventWithNilProjectile(t *testing.T) {
	event := events.PlayerFlashed{Player: &common.Player{SteamID64: 2}, Attacker: &common.Player{SteamID64: 1}}
	collector := collector{projectileIDsByLibrary: make(map[int64]string)}
	collector.lifecycle = newRoundLifecycle(&collector.match)
	collector.lifecycle.start(1, model.Clock{Tick: 100}, 64)

	got := collector.makeFlashEvent(event, model.Clock{Tick: 100, DemoFrame: 80, DemoTimeMS: 1562}, 1500)
	if got.ProjectileID != "" {
		t.Fatalf("ProjectileID = %q, want omitted", got.ProjectileID)
	}
	if got.AttackerID != "1" || got.VictimID != "2" || got.DurationMS != 1500 {
		t.Fatalf("unexpected flash event: %+v", got)
	}
	if got.CorrelationStatus != "unlinked" || got.DemoFrame != 80 || got.DemoTimeMS != 1562 {
		t.Fatalf("unexpected correlation/clock: %+v", got)
	}

	data, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "projectileId") {
		t.Fatalf("nil projectile serialized projectileId: %s", data)
	}
}

func TestParseFileRejectsCorruptDemoWithReadableError(t *testing.T) {
	path := filepath.Join(t.TempDir(), "corrupt.dem")
	if err := os.WriteFile(path, []byte("not a demo"), 0o600); err != nil {
		t.Fatal(err)
	}

	match, err := ParseFile(path, Options{SampleIntervalMS: 200})
	if err == nil {
		t.Fatal("ParseFile() returned nil error for corrupt demo")
	}
	if !strings.Contains(err.Error(), "parse demo") {
		t.Fatalf("error %q does not provide parser context", err)
	}
	if len(match.SourceDemoSHA256) != 64 || match.ID != match.SourceDemoSHA256 {
		t.Fatalf("partial metadata did not retain source identity: %+v", match)
	}
}

func TestJSONSerializationContract(t *testing.T) {
	sha := strings.Repeat("a", 64)
	match := model.MatchData{
		SchemaVersion:    canonicalSchemaVersion,
		ID:               sha,
		SourceDemoSHA256: sha,
		Game:             "cs2",
		MapID:            "de_test",
		MapIDSource:      "parser",
		Rounds: []model.RoundData{{
			Number:                1,
			StartTick:             10,
			StartDemoFrame:        5,
			StartDemoTimeMS:       100,
			FreezeEndTick:         20,
			ResultTick:            30,
			ResultDemoFrame:       25,
			ResultDemoTimeMS:      300,
			OfficialEndTick:       40,
			OfficialEndDemoFrame:  35,
			OfficialEndDemoTimeMS: 400,
			EndTick:               40,
			Status:                "official",
			Complete:              true,
			Players:               []model.PlayerRef{},
			States: []model.PlayerState{{
				Clock: model.Clock{Tick: 20, DemoFrame: 15, DemoTimeMS: 200}, PlayerID: "observer",
				Position: model.Vec3{X: 1, Y: 2, Z: 3}, EyePosition: &model.Vec3{X: 1, Y: 2, Z: 67},
			}},
			Events: []any{model.FlashEvent{
				Clock:             model.Clock{Tick: 25, DemoFrame: 20, DemoTimeMS: 250},
				Type:              "flash",
				VictimID:          "victim",
				DurationMS:        1000,
				ProjectileID:      "grenade:r01:e42:t20",
				CorrelationStatus: "linked",
			}},
			EngineSpottedTransitions: []model.EngineSpottedTransition{{
				Clock: model.Clock{Tick: 26, DemoFrame: 21, DemoTimeMS: 260}, EventID: "engine-spotted:match:r001:t26:pvictim", RoundNumber: 1,
				SpottedPlayerID: "victim", PreviousSpotterIDs: []string{}, CurrentSpotterIDs: []string{"observer"}, AddedSpotterIDs: []string{"observer"}, RemovedSpotterIDs: []string{}, RawCallbackCount: 1, Source: "player_spotters_changed", EvidenceKind: "engine_spotted_radar", Confidence: 1, UnavailableContext: engineSpottedUnavailableContext,
			}},
		}},
		ParseQuality: model.ParseQuality{
			ParsedRoundCount:      1,
			CompleteRoundCount:    1,
			OfficialRoundCount:    1,
			DuplicateRoundNumbers: []int{},
			Anomalies:             []string{},
		},
		Capabilities: model.MatchCapabilities{EngineSpotted: model.EngineSpottedCapability{
			PlayerSpottersChangedObserved: true, TransitionsAvailable: true, RawCallbackCount: 1, TransitionCount: 1, Source: "player_spotters_changed", Semantics: "engine_spotted_radar",
		}},
	}

	data, err := json.Marshal(match)
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{
		`"schemaVersion":"tactical-fps-canonical/1.0"`,
		`"sourceDemoSha256":"` + sha + `"`,
		`"mapIdSource":"parser"`,
		`"resultDemoFrame":25`,
		`"officialEndDemoTimeMs":400`,
		`"status":"official"`,
		`"complete":true`,
		`"demoFrame":20`,
		`"demoTimeMs":250`,
		`"projectileId":"grenade:r01:e42:t20"`,
		`"eyePosition":{"x":1,"y":2,"z":67}`,
		`"spottedPlayerId":"victim"`,
		`"source":"player_spotters_changed"`,
		`"semantics":"engine_spotted_radar"`,
		`"parseQuality"`,
	} {
		if !strings.Contains(string(data), field) {
			t.Errorf("serialized JSON missing %s: %s", field, data)
		}
	}
}

func TestCanonicalProjectileIDIsStable(t *testing.T) {
	want := "grenade:r07:e428:t18352"
	if got := canonicalProjectileID(7, 428, 18352); got != want {
		t.Fatalf("canonicalProjectileID() = %q, want %q", got, want)
	}
	if got := canonicalProjectileID(7, 428, 18352); got != want {
		t.Fatalf("canonicalProjectileID() changed: %q", got)
	}
}

func TestFileSHA256(t *testing.T) {
	path := filepath.Join(t.TempDir(), "source.dem")
	if err := os.WriteFile(path, []byte("stable demo content"), 0o600); err != nil {
		t.Fatal(err)
	}
	const want = "3dd716f2152c5e7a45c8d50a95b5e58bbbfd81f371b0062a19af7d39bd0c4c60"
	got, err := fileSHA256(path)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("fileSHA256() = %q, want %q", got, want)
	}
}

func TestInfernoEventsReplaceSupplementalFireEvents(t *testing.T) {
	collector := collector{match: model.MatchData{
		Rounds: []model.RoundData{{
			Events: []any{
				model.UtilityEvent{Clock: model.Clock{Tick: 10}, Type: "utility", Phase: "fire_started", EventSource: "game_event", CorrelationStatus: "linked"},
				model.UtilityEvent{Clock: model.Clock{Tick: 11}, Type: "utility", Phase: "fire_started", EventSource: "inferno_entity", CorrelationStatus: "unlinked"},
				model.UtilityEvent{Clock: model.Clock{Tick: 20}, Type: "utility", Phase: "fire_expired", EventSource: "game_event", CorrelationStatus: "linked"},
				model.UtilityEvent{Clock: model.Clock{Tick: 22}, Type: "utility", Phase: "fire_expired", EventSource: "inferno_entity", CorrelationStatus: "unlinked"},
			},
		}},
	}}
	collector.lifecycle = newRoundLifecycle(&collector.match)
	collector.finalizeFireEvents()
	collector.recalculateEventQuality()

	if got := len(collector.match.Rounds[0].Events); got != 2 {
		t.Fatalf("events after dedup = %d, want 2 inferno events", got)
	}
	if collector.match.ParseQuality.DeduplicatedFireEventCount != 2 || collector.match.ParseQuality.SupplementalFireEventCount != 0 {
		t.Fatalf("unexpected fire quality: %+v", collector.match.ParseQuality)
	}
}
