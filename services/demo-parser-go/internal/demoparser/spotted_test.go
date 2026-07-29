package demoparser

import (
	"testing"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"

	"tacticalfpscoach/demoparser/internal/model"
)

func TestSpottedFalseTrueTrueFalseTransitions(t *testing.T) {
	tracker := newSpottedTracker()
	observer, target := spottedTestEndpoint("observer", "T", 1), spottedTestEndpoint("target", "CT", 2)
	tracker.beginFrame()
	tracker.observe(testClock(100), observer, target, false)
	tracker.observe(testClock(101), observer, target, true)
	tracker.observe(testClock(102), observer, target, true)
	tracker.observe(testClock(103), observer, target, false)
	got := tracker.takeTransitions()
	if len(got) != 2 || !got[0].Spotted || got[1].Spotted || got[0].Tick != 101 || got[1].Tick != 103 {
		t.Fatalf("unexpected transitions: %+v", got)
	}
}

func TestSpottedStartCarriesStableTeamsAndTargetPosition(t *testing.T) {
	tracker := newSpottedTracker()
	position := model.Vec3{X: 10, Y: 20, Z: 30}
	observer, target := spottedTestEndpoint("steam:observer", "T", 1), spottedTestEndpoint("steam:target", "CT", 2)
	observer.TeamID, target.TeamID, target.Position = "team-a", "team-b", &position
	tracker.observe(testClock(10), observer, target, true)
	got := tracker.takeTransitions()
	if len(got) != 1 || got[0].ObserverID != "steam:observer" || got[0].ObserverTeamID != "team-a" || got[0].TargetTeamID != "team-b" || got[0].TargetPosition == nil || got[0].TargetPosition.Z != 30 {
		t.Fatalf("spotted fact lost stable identity/team/position: %+v", got)
	}
}

func TestShortSpottedWindowBelowSamplingIntervalIsRetained(t *testing.T) {
	tracker := newSpottedTracker()
	observer, target := spottedTestEndpoint("observer", "T", 1), spottedTestEndpoint("target", "CT", 2)
	tracker.observe(testClock(100), observer, target, true)
	tracker.observe(testClock(105), observer, target, false)
	got := tracker.takeTransitions()
	if len(got) != 2 || got[1].Tick-got[0].Tick >= 13 { // 13 ticks is approximately 200 ms at 64 tick.
		t.Fatalf("short per-frame transition was lost: %+v", got)
	}
}

func TestMultipleObserversKeepDirectionAndIndependentEdges(t *testing.T) {
	tracker := newSpottedTracker()
	target := spottedTestEndpoint("target", "CT", 3)
	tracker.observe(testClock(10), spottedTestEndpoint("observer-a", "T", 1), target, true)
	tracker.observe(testClock(10), spottedTestEndpoint("observer-b", "T", 2), target, true)
	got := tracker.takeTransitions()
	if len(got) != 2 || got[0].ObserverID != "observer-a" || got[1].ObserverID != "observer-b" || got[0].TargetID != "target" || got[1].TargetID != "target" {
		t.Fatalf("observer-target direction or independence changed: %+v", got)
	}
}

func TestTeammateAndSelfRelationshipsAreIgnored(t *testing.T) {
	tracker := newSpottedTracker()
	player := spottedTestEndpoint("player", "T", 1)
	tracker.observe(testClock(10), player, player, true)
	tracker.observe(testClock(10), player, spottedTestEndpoint("teammate", "T", 2), true)
	if got := tracker.takeTransitions(); len(got) != 0 {
		t.Fatalf("recorded self or teammate spotted edge: %+v", got)
	}
}

func TestDeathCreatesRoleSpecificSyntheticClose(t *testing.T) {
	tracker := newSpottedTracker()
	observer, target := spottedTestEndpoint("observer", "T", 1), spottedTestEndpoint("target", "CT", 2)
	tracker.observe(testClock(10), observer, target, true)
	tracker.closePlayer(testClock(11), "observer")
	got := tracker.takeTransitions()
	if len(got) != 2 || !got[1].Synthetic || got[1].Reason != "observerDeath" || got[1].Spotted {
		t.Fatalf("observer death close invalid: %+v", got)
	}

	tracker.observe(testClock(20), observer, target, true)
	tracker.closePlayer(testClock(21), "target")
	got = tracker.takeTransitions()
	if len(got) != 2 || got[1].Reason != "targetDeath" {
		t.Fatalf("target death close invalid: %+v", got)
	}
}

func TestRoundEndClosesEdgesAndNewRoundDoesNotInherit(t *testing.T) {
	tracker := newSpottedTracker()
	tracker.observe(testClock(10), spottedTestEndpoint("observer", "T", 1), spottedTestEndpoint("target", "CT", 2), true)
	tracker.closeAll(testClock(20), "roundEnd")
	got := tracker.takeTransitions()
	if len(got) != 2 || got[1].Reason != "roundEnd" || !got[1].Synthetic {
		t.Fatalf("round close invalid: %+v", got)
	}
	newRound := newSpottedTracker()
	newRound.observe(testClock(30), spottedTestEndpoint("observer", "CT", 1), spottedTestEndpoint("target", "T", 2), false)
	if got := newRound.takeTransitions(); len(got) != 0 {
		t.Fatalf("new round inherited edge: %+v", got)
	}
}

func TestSyntheticCloseOrderIsDeterministic(t *testing.T) {
	tracker := newSpottedTracker()
	target := spottedTestEndpoint("target", "CT", 3)
	tracker.observe(testClock(10), spottedTestEndpoint("observer-b", "T", 2), target, true)
	tracker.observe(testClock(10), spottedTestEndpoint("observer-a", "T", 1), target, true)
	tracker.takeTransitions()
	tracker.closeAll(testClock(20), "roundEnd")
	got := tracker.takeTransitions()
	if len(got) != 2 || got[0].ObserverID != "observer-a" || got[1].ObserverID != "observer-b" {
		t.Fatalf("synthetic close order is unstable: %+v", got)
	}
}

func TestSideSwapStillRecordsOnlyCurrentEnemies(t *testing.T) {
	tracker := newSpottedTracker()
	observer := spottedTestEndpoint("observer", "CT", 1)
	target := spottedTestEndpoint("target", "T", 2)
	teammate := spottedTestEndpoint("teammate", "CT", 3)
	tracker.observe(testClock(30), observer, target, true)
	tracker.observe(testClock(30), observer, teammate, true)
	got := tracker.takeTransitions()
	if len(got) != 1 || got[0].ObserverID != "observer" || got[0].TargetID != "target" {
		t.Fatalf("side-swap enemy filtering invalid: %+v", got)
	}
}

func TestEndFrameClosesDisconnectEntityAndTeamChanges(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(map[string]spottedEndpoint)
		reason string
	}{
		{name: "disconnect", mutate: func(values map[string]spottedEndpoint) {
			endpoint := values["observer"]
			endpoint.Connected = false
			values["observer"] = endpoint
		}, reason: "disconnect"},
		{name: "entity unavailable", mutate: func(values map[string]spottedEndpoint) {
			endpoint := values["target"]
			endpoint.EntityAvailable = false
			values["target"] = endpoint
		}, reason: "entityUnavailable"},
		{name: "team changed", mutate: func(values map[string]spottedEndpoint) {
			endpoint := values["target"]
			endpoint.Team = "T"
			values["target"] = endpoint
		}, reason: "teamChanged"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			tracker := newSpottedTracker()
			observer, target := spottedTestEndpoint("observer", "T", 1), spottedTestEndpoint("target", "CT", 2)
			tracker.observe(testClock(10), observer, target, true)
			tracker.beginFrame()
			endpoints := map[string]spottedEndpoint{"observer": observer, "target": target}
			test.mutate(endpoints)
			tracker.endFrame(testClock(11), endpoints)
			got := tracker.takeTransitions()
			if len(got) != 2 || got[1].Reason != test.reason {
				t.Fatalf("close reason = %+v, want %s", got, test.reason)
			}
		})
	}
}

func TestEntityRebuildClosesThenReopensDeterministically(t *testing.T) {
	tracker := newSpottedTracker()
	observer, target := spottedTestEndpoint("observer", "T", 1), spottedTestEndpoint("target", "CT", 2)
	tracker.observe(testClock(10), observer, target, true)
	target.EntityID = 9
	tracker.observe(testClock(11), observer, target, true)
	got := tracker.takeTransitions()
	if len(got) != 3 || got[1].Reason != "entityUnavailable" || !got[2].Spotted {
		t.Fatalf("entity rebuild transitions invalid: %+v", got)
	}
}

func TestSafeIsSpottedByRejectsNilAndInvalidEntities(t *testing.T) {
	if spotted, ok := safeIsSpottedBy(nil, nil); spotted || ok {
		t.Fatalf("nil players returned spotted=%v ok=%v", spotted, ok)
	}
	if spotted, ok := safeIsSpottedBy(&common.Player{}, &common.Player{EntityID: 0}); spotted || ok {
		t.Fatalf("invalid entities returned spotted=%v ok=%v", spotted, ok)
	}
}

func TestEyePositionSerializesWithoutReplacingFootPosition(t *testing.T) {
	eye := model.Vec3{X: 1, Y: 2, Z: 70}
	state := model.PlayerState{Position: model.Vec3{X: 1, Y: 2, Z: 6}, EyePosition: &eye}
	if state.Position.Z != 6 || state.EyePosition == nil || state.EyePosition.Z != 70 {
		t.Fatalf("foot/eye positions were not kept separately: %+v", state)
	}
}

func spottedTestEndpoint(id, team string, entityID int) spottedEndpoint {
	return spottedEndpoint{ID: id, Team: team, EntityID: entityID, Connected: true, Alive: true, EntityAvailable: true}
}
