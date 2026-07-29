package demoparser

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"

	"tacticalfpscoach/demoparser/internal/model"
)

func soundTestTracker() (*soundTracker, *model.RoundData, *model.ParseQuality) {
	round := &model.RoundData{Number: 3, SoundEmissions: []model.SoundEmissionFact{}, SoundDiagnostics: model.SoundCorrelationDiagnostics{CorrelationWindowTicks: 2, Notes: []string{}}}
	quality := &model.ParseQuality{}
	return newSoundTracker(round, quality), round, quality
}

func TestFootstepAndPlayerSoundCorrelateWithoutDuplicateConsumption(t *testing.T) {
	tracker, round, _ := soundTestTracker()
	player := &common.Player{SteamID64: 42}
	position := &model.Vec3{X: 1, Y: 2, Z: 3}
	tracker.addFootstep(player, testClock(100), position)
	tracker.addPlayerSound(player, testClock(101), position, 900, 250)
	tracker.addFootstep(player, testClock(102), position)
	tracker.finalize()
	if len(round.SoundEmissions) != 2 || round.SoundEmissions[0].SoundType != "footstep" || round.SoundEmissions[0].EngineRadius == nil || *round.SoundEmissions[0].EngineRadius != 900 {
		t.Fatalf("correlated fact invalid: %+v", round.SoundEmissions)
	}
	if len(round.SoundEmissions[0].SourceEventIDs) != 2 || round.SoundDiagnostics.SamePlayerWithinOneTickCount != 1 || round.SoundDiagnostics.UnmatchedFootstepCount != 1 {
		t.Fatalf("correlation diagnostics invalid: %+v", round.SoundDiagnostics)
	}
}

func TestSoundCorrelationDoesNotCrossPlayersOrRounds(t *testing.T) {
	tracker, round, _ := soundTestTracker()
	a, b := &common.Player{SteamID64: 1}, &common.Player{SteamID64: 2}
	tracker.addFootstep(a, testClock(10), nil)
	tracker.addPlayerSound(b, testClock(10), nil, 700, 100)
	tracker.finalize()
	if len(round.SoundEmissions) != 2 || round.SoundDiagnostics.SamePlayerSameTickCount != 0 {
		t.Fatalf("cross-player correlation occurred: %+v", round)
	}
	next, nextRound, _ := soundTestTracker()
	next.addPlayerSound(a, testClock(10), nil, 700, 100)
	next.finalize()
	if len(nextRound.SoundEmissions) != 1 || nextRound.SoundEmissions[0].SoundType != "unknown_player_sound" {
		t.Fatalf("new round inherited correlation state: %+v", nextRound)
	}
}

func TestSoundFactPreservesTickStableIDAndXYZJSON(t *testing.T) {
	tracker, round, quality := soundTestTracker()
	player := &common.Player{SteamID64: 7656119}
	position := &model.Vec3{X: 11, Y: 22, Z: -33}
	tracker.addFootstep(player, testClock(123), position)
	data, err := json.Marshal(round.SoundEmissions[0])
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	for _, expected := range []string{`"tick":123`, `"emitterPlayerId":"7656119"`, `"position":{"x":11,"y":22,"z":-33}`, `"soundType":"footstep"`, `"radiusSource":"unavailable"`} {
		if !strings.Contains(text, expected) {
			t.Fatalf("sound JSON missing %s: %s", expected, text)
		}
	}
	if quality.SoundEmissionCount != 1 {
		t.Fatalf("quality count = %d", quality.SoundEmissionCount)
	}
}

func TestNilSoundPlayerDoesNotPanic(t *testing.T) {
	tracker, round, _ := soundTestTracker()
	tracker.addFootstep(nil, testClock(1), nil)
	tracker.addPlayerSound(nil, testClock(1), nil, 1, 1)
	if len(round.SoundEmissions) != 0 {
		t.Fatalf("nil player emitted facts: %+v", round.SoundEmissions)
	}
}
