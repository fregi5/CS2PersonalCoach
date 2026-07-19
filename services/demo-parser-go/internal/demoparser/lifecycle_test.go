package demoparser

import (
	"strings"
	"testing"

	"tacticalfpscoach/demoparser/internal/model"
)

func TestRoundLifecycleNormalOrder(t *testing.T) {
	match := model.MatchData{}
	lifecycle := newRoundLifecycle(&match)
	round := lifecycle.start(1, testClock(100), 64)
	lifecycle.freezeEnd(testClock(120))
	lifecycle.result(testClock(500), "3", 8)
	lifecycle.officialEnd(testClock(520))
	lifecycle.finalize(1)

	if !round.Complete || round.Status != "official" {
		t.Fatalf("round should be official and complete: %+v", round)
	}
	if round.StartTick != 100 || round.FreezeEndTick != 120 || round.ResultTick != 500 || round.OfficialEndTick != 520 {
		t.Fatalf("unexpected lifecycle ticks: %+v", round)
	}
	if round.ResultDemoFrame != 1500 || round.ResultDemoTimeMS != 5000 {
		t.Fatalf("result clock not recorded: %+v", round)
	}
	if match.ParseQuality.OfficialRoundCount != 1 || match.ParseQuality.ResultOnlyRoundCount != 0 || match.ParseQuality.PartialRoundCount != 0 {
		t.Fatalf("unexpected quality: %+v", match.ParseQuality)
	}
}

func TestRoundLifecycleResultOnlyKeepsKnownResult(t *testing.T) {
	match := model.MatchData{}
	lifecycle := newRoundLifecycle(&match)
	round := lifecycle.start(1, testClock(100), 64)
	lifecycle.freezeEnd(testClock(120))
	lifecycle.result(testClock(500), "3", 8)
	lifecycle.finalize(1)

	if round.Complete || round.Status != "result_only" {
		t.Fatalf("round with result but no official end must be result_only: %+v", round)
	}
	if round.WinnerTeamID != "3" || round.EndReason != 8 {
		t.Fatalf("result_only lost known result: %+v", round)
	}
	if match.ParseQuality.ResultOnlyRoundCount != 1 || match.ParseQuality.PartialRoundCount != 0 {
		t.Fatalf("unexpected result-only quality: %+v", match.ParseQuality)
	}
}

func TestRoundLifecyclePartialHasNoResult(t *testing.T) {
	match := model.MatchData{}
	lifecycle := newRoundLifecycle(&match)
	round := lifecycle.start(1, testClock(100), 64)
	lifecycle.freezeEnd(testClock(120))
	lifecycle.finalize(0)

	if round.Status != "partial" || round.Complete {
		t.Fatalf("round without RoundEnd must be partial: %+v", round)
	}
	if match.ParseQuality.PartialRoundCount != 1 || !hasAnomaly(match, "no RoundEnd") {
		t.Fatalf("partial round quality missing: %+v", match.ParseQuality)
	}
}

func TestRoundLifecycleDuplicateStartSignalsPossibleRestart(t *testing.T) {
	match := model.MatchData{}
	lifecycle := newRoundLifecycle(&match)
	lifecycle.start(1, testClock(100), 64)
	lifecycle.start(1, testClock(150), 64)
	lifecycle.result(testClock(500), "3", 8)
	lifecycle.officialEnd(testClock(520))
	lifecycle.finalize(1)

	if len(match.Rounds) != 2 {
		t.Fatalf("rounds = %d, want both observations preserved", len(match.Rounds))
	}
	if len(match.ParseQuality.DuplicateRoundNumbers) != 1 || match.ParseQuality.DuplicateRoundNumbers[0] != 1 {
		t.Fatalf("duplicates not reported: %+v", match.ParseQuality)
	}
	if !hasAnomaly(match, "possible restart") {
		t.Fatalf("restart anomaly not reported: %+v", match.ParseQuality.Anomalies)
	}
}

func testClock(tick int) model.Clock {
	return model.Clock{Tick: tick, DemoFrame: tick + 1000, DemoTimeMS: int64(tick * 10)}
}

func hasAnomaly(match model.MatchData, substring string) bool {
	for _, anomaly := range match.ParseQuality.Anomalies {
		if strings.Contains(anomaly, substring) {
			return true
		}
	}
	return false
}
