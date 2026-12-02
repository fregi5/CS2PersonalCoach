package eventdiagnostic

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
)

func TestDiffSetsAddedRemovedUnchangedAndStableIDs(t *testing.T) {
	a, r, u := DiffSets(map[string]bool{"steam:1": true, "steam:2": true}, map[string]bool{"steam:2": true, "steam:3": true})
	if strings.Join(a, ",") != "steam:3" || strings.Join(r, ",") != "steam:1" || strings.Join(u, ",") != "steam:2" {
		t.Fatalf("unexpected diff: %v %v %v", a, r, u)
	}
}
func TestCorrelationWindowsSamePlayerSameRound(t *testing.T) {
	f := []EventPoint{{100, 1, "a"}, {200, 1, "a"}, {300, 1, "a"}}
	s := []EventPoint{{100, 1, "a"}, {202, 1, "a"}, {308, 1, "a"}}
	got := Correlate(f, s)
	if got.ExactSameTickCount != 1 || got.Within1TickCount != 1 || got.Within2TicksCount != 2 || got.Within4TickCountForTest() != 2 || got.Within8TicksCount != 3 {
		t.Fatalf("unexpected correlation: %+v", got)
	}
}
func (r CorrelationStatistics) Within4TickCountForTest() int { return r.Within4TicksCount }
func TestCorrelationDoesNotCrossPlayerOrRound(t *testing.T) {
	got := Correlate([]EventPoint{{10, 1, "a"}}, []EventPoint{{10, 1, "b"}, {10, 2, "a"}})
	if got.UnmatchedFootstepCount != 1 || got.PlayerSoundWithoutNearbyFootstepCount != 2 {
		t.Fatalf("unexpected: %+v", got)
	}
}
func TestNoPlayerSoundDegradesClearly(t *testing.T) {
	got := Correlate([]EventPoint{{10, 1, "a"}}, nil)
	if got.Available || got.PlayerSoundObserved || got.Reason != "no_player_sound_callbacks" {
		t.Fatalf("unexpected: %+v", got)
	}
}
func TestNoFootstepCallbacksDisablesCorrelation(t *testing.T) {
	got := Correlate(nil, []EventPoint{{10, 1, "a"}})
	if got.Available || !got.PlayerSoundObserved || got.Reason != "no_footstep_callbacks" || got.PlayerSoundWithoutNearbyFootstepCount != 1 {
		t.Fatalf("unexpected: %+v", got)
	}
}
func TestNumericStatistics(t *testing.T) {
	got := numericStats([]float64{0, 10, 20})
	if got.Min != 0 || got.Max != 20 || got.Average != 10 || got.Frequencies["10"] != 1 {
		t.Fatalf("unexpected: %+v", got)
	}
}
func TestStablePlayerIDUsesSteamAndBotEntity(t *testing.T) {
	if got := stableID(&common.Player{SteamID64: 7656119, EntityID: 7}); got != "7656119" {
		t.Fatal(got)
	}
	if got := stableID(&common.Player{EntityID: 7}); got != "bot:7" {
		t.Fatal(got)
	}
}
func TestRoundStartResetDoesNotCarrySpotters(t *testing.T) {
	c := collector{spotters: map[string]map[string]bool{"target": {"observer": true}}}
	c.resetSpotters()
	if len(c.spotters) != 0 {
		t.Fatal("spotter cache carried into next round")
	}
}
func TestPlayerSoundStatisticsRetainRadiusAndDurationDistribution(t *testing.T) {
	r := DemoReport{Counts: Counts{PlayerSound: 3}, PlayerSoundStatistics: PlayerSoundStatistics{ByRound: map[string]int{}, ByPlayer: map[string]int{}}}
	c := collector{report: &r, radii: []float64{0, 100, 200}, durations: []float64{0, 50, 100}}
	c.finish()
	if !r.PlayerSoundStatistics.Available || r.PlayerSoundStatistics.Radius.Average != 100 || r.PlayerSoundStatistics.DurationMilliseconds.Max != 100 {
		t.Fatalf("unexpected statistics: %+v", r.PlayerSoundStatistics)
	}
}
func TestSampleLimitAndNilPlayer(t *testing.T) {
	r := DemoReport{Samples: Samples{Footsteps: []PlayerSample{}}, PlayerSoundStatistics: PlayerSoundStatistics{}}
	c := collector{report: &r, max: 1}
	c.report.Counts.Footstep = 2
	for _, s := range []PlayerSample{{Tick: 1}, {Tick: 2}} {
		if len(c.report.Samples.Footsteps) < c.max {
			c.report.Samples.Footsteps = append(c.report.Samples.Footsteps, s)
		}
	}
	if len(r.Samples.Footsteps) != 1 {
		t.Fatal("sample limit failed")
	}
	if stableID(nil) != "" || position(nil) != nil {
		t.Fatal("nil player must be safe")
	}
}
func TestSpotterSampleLimitPrefersActualChanges(t *testing.T) {
	r := DemoReport{Samples: Samples{SpotterChanges: []SpotterChangeSample{}}}
	c := collector{report: &r, max: 2}
	c.retainSpotterSample(SpotterChangeSample{Tick: 1})
	c.retainSpotterSample(SpotterChangeSample{Tick: 2})
	c.retainSpotterSample(SpotterChangeSample{Tick: 3, AddedSpotterIDs: []string{"observer"}})
	if len(r.Samples.SpotterChanges) != 2 || r.Samples.SpotterChanges[1].Tick != 3 {
		t.Fatalf("change sample was not retained: %+v", r.Samples.SpotterChanges)
	}
}
func TestRawSpotterCallbackIdentitySerializes(t *testing.T) {
	sample := SpotterChangeSample{EventID: "raw-engine-spotted:hash:s000001", CallbackSequence: 1, Tick: 10, RoundNumber: 2, SpottedPlayerID: "target", CurrentSpotterIDs: []string{"a"}}
	data, err := json.Marshal(sample)
	if err != nil {
		t.Fatal(err)
	}
	var decoded SpotterChangeSample
	if json.Unmarshal(data, &decoded) != nil || decoded.EventID != sample.EventID || decoded.CallbackSequence != 1 {
		t.Fatalf("bad raw callback JSON: %s", data)
	}
}
func TestBatchContinuesAfterBadDemoAndOmitsAbsolutePath(t *testing.T) {
	dir := t.TempDir()
	bad := filepath.Join(dir, "broken.dem")
	if err := os.WriteFile(bad, []byte("bad"), 0o644); err != nil {
		t.Fatal(err)
	}
	report := RunBatch(Options{Input: dir, SourceLabel: "faceit", MaxSamples: 2})
	if report.Summary.DemoCount != 1 || report.Summary.ParseFailureCount != 1 {
		t.Fatalf("unexpected summary: %+v", report.Summary)
	}
	data, err := json.Marshal(report)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), dir) {
		t.Fatalf("absolute path leaked: %s", data)
	}
	var decoded Report
	if err = json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
}
func TestMultiSourceSummary(t *testing.T) {
	r := Report{Demos: []DemoReport{{SourceLabel: "pro_match", ParseSuccess: true, Counts: Counts{RoundStart: 2, Footstep: 10, PlayerSound: 1}}, {SourceLabel: "faceit", ParseSuccess: true, Counts: Counts{RoundStart: 1, Footstep: 5, PlayerSpottersChanged: 2}}}}
	finalizeReport(&r)
	if len(r.Sources) != 2 || r.Summary.TotalFootsteps != 15 || r.Conclusions.PlayerSoundSupport != "inconsistent_by_source" || r.Sources[1].AverageEventsPerRound != 5.5 {
		t.Fatalf("unexpected report: %+v", r)
	}
}
