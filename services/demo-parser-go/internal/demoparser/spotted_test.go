package demoparser

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
	"tacticalfpscoach/demoparser/internal/model"
)

func spotClock(tick int) model.Clock {
	return model.Clock{Tick: tick, DemoFrame: tick + 10, DemoTimeMS: int64(tick * 16)}
}
func transitions(t *spottedTracker) []model.EngineSpottedTransition {
	t.flush("tick")
	return t.takeTransitions()
}

func TestNormalizedSpotterAddedRemovedAndEmpty(t *testing.T) {
	s := newSpottedTracker("match", 1)
	s.observe(spotClock(10), "target", []string{"b", "a"}, false)
	got := transitions(s)
	if len(got) != 1 || !reflect.DeepEqual(got[0].AddedSpotterIDs, []string{"a", "b"}) || got[0].RawCallbackCount != 1 {
		t.Fatalf("bad add: %+v", got)
	}
	s.observe(spotClock(11), "target", []string{"b"}, false)
	got = transitions(s)
	if len(got) != 1 || !reflect.DeepEqual(got[0].RemovedSpotterIDs, []string{"a"}) {
		t.Fatalf("bad remove: %+v", got)
	}
	s.observe(spotClock(12), "target", nil, false)
	got = transitions(s)
	if len(got) != 1 || len(got[0].CurrentSpotterIDs) != 0 || !reflect.DeepEqual(got[0].RemovedSpotterIDs, []string{"b"}) {
		t.Fatalf("bad empty: %+v", got)
	}
}
func TestSameTickCallbacksUseOnlyFinalSet(t *testing.T) {
	s := newSpottedTracker("match", 1)
	s.observe(spotClock(10), "target", []string{"a"}, false)
	transitions(s)
	s.observe(spotClock(11), "target", []string{"a", "b"}, false)
	s.observe(spotClock(11), "target", []string{"a"}, false)
	if got := transitions(s); len(got) != 0 {
		t.Fatalf("intermediate set leaked: %+v", got)
	}
	if s.stats.sameTickDuplicates != 1 || s.stats.unchanged != 2 {
		t.Fatalf("bad stats: %+v", s.stats)
	}
}
func TestSameTickFinalChangeProducesOneTransition(t *testing.T) {
	s := newSpottedTracker("match", 1)
	s.observe(spotClock(10), "target", []string{"a"}, false)
	s.observe(spotClock(10), "target", []string{"a", "b"}, false)
	got := transitions(s)
	if len(got) != 1 || got[0].RawCallbackCount != 2 || !reflect.DeepEqual(got[0].CurrentSpotterIDs, []string{"a", "b"}) {
		t.Fatalf("bad aggregate: %+v", got)
	}
}
func TestUnchangedCallbackDoesNotTransition(t *testing.T) {
	s := newSpottedTracker("match", 1)
	s.observe(spotClock(1), "target", []string{"a"}, false)
	transitions(s)
	s.observe(spotClock(2), "target", []string{"a"}, false)
	if got := transitions(s); len(got) != 0 {
		t.Fatal(got)
	}
}
func TestNewRoundDoesNotInheritState(t *testing.T) {
	a := newSpottedTracker("match", 1)
	a.observe(spotClock(1), "target", []string{"a"}, false)
	transitions(a)
	b := newSpottedTracker("match", 2)
	b.observe(spotClock(2), "target", []string{"a"}, false)
	got := transitions(b)
	if len(got) != 1 || len(got[0].PreviousSpotterIDs) != 0 {
		t.Fatalf("round inherited: %+v", got)
	}
}
func TestRoundEndAndEOFFlush(t *testing.T) {
	for _, reason := range []string{"roundEnd", "eof"} {
		s := newSpottedTracker("match", 1)
		s.observe(spotClock(1), "target", []string{"a"}, false)
		s.flush(reason)
		if len(s.takeTransitions()) != 1 {
			t.Fatalf("%s lost pending", reason)
		}
	}
}
func TestMissingIDAndSameTeamArePreservedAsWarnings(t *testing.T) {
	s := newSpottedTracker("match", 1)
	s.observe(spotClock(1), "", nil, false)
	s.observe(spotClock(2), "target", []string{"teammate"}, true)
	got := transitions(s)
	if len(got) != 1 || got[0].CurrentSpotterIDs[0] != "teammate" || s.stats.missingID != 1 || s.stats.sameTeam != 1 || len(s.warnings) != 2 {
		t.Fatalf("unexpected: %+v %+v", got, s.stats)
	}
}
func TestOrderingEventIDAndJSONAreDeterministic(t *testing.T) {
	build := func(ids []string) model.EngineSpottedTransition {
		s := newSpottedTracker("hash", 7)
		s.observe(spotClock(42), "target", ids, false)
		return transitions(s)[0]
	}
	a, b := build([]string{"z", "a", "a"}), build([]string{"a", "z"})
	if !reflect.DeepEqual(a, b) || a.EventID != "engine-spotted:hash:r007:t42:ptarget" {
		t.Fatalf("unstable: %+v %+v", a, b)
	}
	data, err := json.Marshal(a)
	if err != nil {
		t.Fatal(err)
	}
	var decoded model.EngineSpottedTransition
	if json.Unmarshal(data, &decoded) != nil || decoded.EvidenceKind != "engine_spotted_radar" {
		t.Fatal(string(data))
	}
}
func TestTransitionSnapshotsAreSortedAndSerialized(t *testing.T) {
	s := newSpottedTracker("hash", 1)
	s.observeWithSnapshots(spotClock(42), "target", []string{"observer"}, false, []model.EngineSpottedPlayerSnapshot{{PlayerID: "target", Position: model.Vec3{X: 2}, Alive: true}, {PlayerID: "observer", Position: model.Vec3{X: 1}, EyePosition: &model.Vec3{Z: 64}, Yaw: 90, Pitch: -2, Alive: true, Crouching: true}})
	got := transitions(s)[0]
	if len(got.PlayerSnapshots) != 2 || got.PlayerSnapshots[0].PlayerID != "observer" || got.PlayerSnapshots[0].EyePosition == nil || got.PlayerSnapshots[0].EyePosition.Z != 64 {
		t.Fatalf("unexpected snapshots: %+v", got.PlayerSnapshots)
	}
	data, err := json.Marshal(got)
	if err != nil || !strings.Contains(string(data), `"playerSnapshots"`) || !strings.Contains(string(data), `"crouching":true`) {
		t.Fatalf("snapshot JSON missing: %s %v", data, err)
	}
}
func TestTickRegressionWarnsAndCannotOverwrite(t *testing.T) {
	s := newSpottedTracker("match", 1)
	s.observe(spotClock(10), "target", []string{"a"}, false)
	s.observe(spotClock(9), "target", []string{"b"}, false)
	got := transitions(s)
	if len(got) != 1 || got[0].CurrentSpotterIDs[0] != "a" || s.stats.tickRegressions != 1 || !strings.Contains(s.warnings[0], "regressed") {
		t.Fatalf("unexpected: %+v", got)
	}
}
func TestSafeIsSpottedByRejectsNilAndInvalidEntities(t *testing.T) {
	if spotted, ok := safeIsSpottedBy(nil, nil); spotted || ok {
		t.Fatal("nil accepted")
	}
	if spotted, ok := safeIsSpottedBy(&common.Player{}, &common.Player{EntityID: 0}); spotted || ok {
		t.Fatal("invalid accepted")
	}
}
func TestCapabilityUnavailableAndAvailable(t *testing.T) {
	c := collector{match: model.MatchData{Capabilities: model.MatchCapabilities{EngineSpotted: model.EngineSpottedCapability{Source: "unavailable", Semantics: "engine_spotted_radar"}}}}
	c.finalizeSpottedTracker()
	if c.match.Capabilities.EngineSpotted.TransitionsAvailable {
		t.Fatal("missing callbacks became available")
	}
	r := model.RoundData{}
	c.current = &r
	c.spotted = newSpottedTracker("m", 1)
	c.spotted.observe(spotClock(1), "target", []string{"a", "b"}, false)
	c.finalizeSpottedTracker()
	cap := c.match.Capabilities.EngineSpotted
	if !cap.PlayerSpottersChangedObserved || !cap.TransitionsAvailable || !cap.MultiSpotterObserved || cap.RawCallbackCount != 1 || cap.TransitionCount != 1 {
		t.Fatalf("bad capability: %+v", cap)
	}
}
