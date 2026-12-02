package demoparser

import (
	"fmt"
	"sort"
	"strings"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"

	"tacticalfpscoach/demoparser/internal/model"
)

var engineSpottedUnavailableContext = []string{"field_of_view", "map_geometry_line_of_sight", "smoke_occlusion", "flash_influence", "player_attention", "team_communication"}

// Shared only with the standalone spotted timing diagnostic.
type spottedEdgeKey struct {
	ObserverID string
	TargetID   string
}

type pendingSpotterGroup struct {
	at        model.Clock
	round     int
	targetID  string
	final     []string
	rawCount  int
	snapshots []model.EngineSpottedPlayerSnapshot
}
type normalizedSpottedStats struct{ rawCallbacks, transitions, unchanged, sameTickDuplicates, groups, maxCallbacks, multiple, empty, sameTeam, missingID, tickRegressions, flushedRoundEnd, flushedEOF, warmup, outsideRound int }

// spottedTracker keeps raw callback observations pending until the tick is
// flushed. Only the last set observed for a target in a tick becomes canonical.
type spottedTracker struct {
	matchID     string
	round       int
	previous    map[string][]string
	pending     map[string]*pendingSpotterGroup
	lastTick    int
	transitions []model.EngineSpottedTransition
	warnings    []string
	stats       normalizedSpottedStats
}

func newSpottedTracker(matchID string, round int) *spottedTracker {
	return &spottedTracker{matchID: matchID, round: round, previous: map[string][]string{}, pending: map[string]*pendingSpotterGroup{}}
}

func normalizeIDs(ids []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id != "" && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	sort.Strings(out)
	return out
}
func diffIDs(previous, current []string) (added, removed []string) {
	added, removed = []string{}, []string{}
	p, c := map[string]bool{}, map[string]bool{}
	for _, id := range previous {
		p[id] = true
	}
	for _, id := range current {
		c[id] = true
		if !p[id] {
			added = append(added, id)
		}
	}
	for _, id := range previous {
		if !c[id] {
			removed = append(removed, id)
		}
	}
	sort.Strings(added)
	sort.Strings(removed)
	return
}
func sameIDs(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func (t *spottedTracker) observe(at model.Clock, targetID string, current []string, sameTeam bool) {
	t.observeWithSnapshots(at, targetID, current, sameTeam, nil)
}
func (t *spottedTracker) observeWithSnapshots(at model.Clock, targetID string, current []string, sameTeam bool, snapshots []model.EngineSpottedPlayerSnapshot) {
	t.stats.rawCallbacks++
	if targetID == "" {
		t.stats.missingID++
		t.warnings = append(t.warnings, fmt.Sprintf("PlayerSpottersChanged at tick %d had no stable spotted player ID", at.Tick))
		return
	}
	if sameTeam {
		t.stats.sameTeam++
		t.warnings = append(t.warnings, fmt.Sprintf("engine spotted callback at round %d tick %d for %s included a same-team spotter", t.round, at.Tick, targetID))
	}
	if t.lastTick > 0 && at.Tick < t.lastTick {
		t.stats.tickRegressions++
		t.warnings = append(t.warnings, fmt.Sprintf("engine spotted callback tick regressed from %d to %d", t.lastTick, at.Tick))
		return
	}
	if t.lastTick > 0 && at.Tick > t.lastTick {
		t.flush("tick")
	}
	if at.Tick > t.lastTick {
		t.lastTick = at.Tick
	}
	key := fmt.Sprintf("%d/%d/%s", t.round, at.Tick, targetID)
	ids := normalizeIDs(current)
	if group := t.pending[key]; group != nil {
		group.rawCount++
		group.final = ids
		group.snapshots = append([]model.EngineSpottedPlayerSnapshot{}, snapshots...)
		t.stats.sameTickDuplicates++
		if group.rawCount > t.stats.maxCallbacks {
			t.stats.maxCallbacks = group.rawCount
		}
		return
	}
	t.pending[key] = &pendingSpotterGroup{at: at, round: t.round, targetID: targetID, final: ids, rawCount: 1, snapshots: append([]model.EngineSpottedPlayerSnapshot{}, snapshots...)}
	if t.stats.maxCallbacks < 1 {
		t.stats.maxCallbacks = 1
	}
}

func (t *spottedTracker) flush(reason string) {
	keys := make([]string, 0, len(t.pending))
	for key := range t.pending {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		g := t.pending[key]
		t.stats.groups++
		previous := append([]string{}, t.previous[g.targetID]...)
		current := normalizeIDs(g.final)
		added, removed := diffIDs(previous, current)
		if sameIDs(previous, current) {
			t.stats.unchanged += g.rawCount
			continue
		}
		wanted := map[string]bool{g.targetID: true}
		for _, id := range previous {
			wanted[id] = true
		}
		for _, id := range current {
			wanted[id] = true
		}
		filteredSnapshots := make([]model.EngineSpottedPlayerSnapshot, 0, len(wanted))
		for _, snapshot := range g.snapshots {
			if wanted[snapshot.PlayerID] {
				filteredSnapshots = append(filteredSnapshots, snapshot)
			}
		}
		g.snapshots = filteredSnapshots
		eventID := fmt.Sprintf("engine-spotted:%s:r%03d:t%d:p%s", t.matchID, g.round, g.at.Tick, g.targetID)
		sort.Slice(g.snapshots, func(i, j int) bool { return g.snapshots[i].PlayerID < g.snapshots[j].PlayerID })
		t.transitions = append(t.transitions, model.EngineSpottedTransition{Clock: g.at, EventID: eventID, RoundNumber: g.round, SpottedPlayerID: g.targetID, PreviousSpotterIDs: previous, CurrentSpotterIDs: current, AddedSpotterIDs: added, RemovedSpotterIDs: removed, RawCallbackCount: g.rawCount, Source: "player_spotters_changed", EvidenceKind: "engine_spotted_radar", Confidence: 1, UnavailableContext: append([]string{}, engineSpottedUnavailableContext...), PlayerSnapshots: g.snapshots})
		t.previous[g.targetID] = current
		t.stats.transitions++
		if len(current) > 1 {
			t.stats.multiple++
		}
		if len(current) == 0 {
			t.stats.empty++
		}
	}
	if reason == "roundEnd" {
		t.stats.flushedRoundEnd += len(keys)
	} else if reason == "eof" {
		t.stats.flushedEOF += len(keys)
	}
	t.pending = map[string]*pendingSpotterGroup{}
}
func (t *spottedTracker) takeTransitions() []model.EngineSpottedTransition {
	out := t.transitions
	t.transitions = nil
	return out
}

func safeIsSpottedBy(target, observer *common.Player) (spotted bool, ok bool) {
	if target == nil || observer == nil || target.Entity == nil || target.PlayerPawnEntity() == nil || observer.Entity == nil || observer.PlayerPawnEntity() == nil || observer.EntityID <= 0 || observer.EntityID > 64 {
		return false, false
	}
	defer func() {
		if recover() != nil {
			spotted = false
			ok = false
		}
	}()
	return target.IsSpottedBy(observer), true
}

func (c *collector) recordSpottersCallback(spotted *common.Player) {
	if c.current == nil {
		return
	}
	if spotted == nil {
		c.spottedReadFailures++
		c.match.Warnings = append(c.match.Warnings, "PlayerSpottersChanged contained nil spotted player")
		return
	}
	targetID := playerID(spotted)
	ids := []string{}
	snapshots := []model.EngineSpottedPlayerSnapshot{}
	sameTeam := false
	for _, observer := range c.parser.GameState().Participants().Playing() {
		if observer == nil || observer == spotted {
			continue
		}
		if snapshot, ok := spottedPlayerSnapshot(observer); ok {
			snapshots = append(snapshots, snapshot)
		}
		value, ok := safeIsSpottedBy(spotted, observer)
		if !ok {
			c.spottedReadFailures++
			continue
		}
		c.spottedReadSuccesses++
		if !value {
			continue
		}
		id := playerID(observer)
		if id == "" {
			continue
		}
		ids = append(ids, id)
		if observer.Team == spotted.Team {
			sameTeam = true
		}
	}
	if snapshot, ok := spottedPlayerSnapshot(spotted); ok {
		snapshots = append(snapshots, snapshot)
	}
	c.spotted.observeWithSnapshots(c.clock(), targetID, ids, sameTeam, snapshots)
}

func spottedPlayerSnapshot(player *common.Player) (snapshot model.EngineSpottedPlayerSnapshot, ok bool) {
	if player == nil || !player.IsConnected || player.Entity == nil || player.PlayerPawnEntity() == nil || player.EntityID <= 0 || player.EntityID > 64 {
		return snapshot, false
	}
	id := playerID(player)
	if id == "" {
		return snapshot, false
	}
	snapshot = model.EngineSpottedPlayerSnapshot{PlayerID: id, Position: vec3(player.Position()), Yaw: player.ViewDirectionX(), Pitch: player.ViewDirectionY(), Alive: player.IsAlive(), Crouching: player.IsDucking()}
	if eyes, available := player.PositionEyes(); available {
		snapshot.EyePosition = vec3Ptr(eyes)
	}
	return snapshot, true
}
func (c *collector) flushSpotted(reason string) {
	if c.spotted == nil || c.current == nil {
		return
	}
	c.spotted.flush(reason)
	for _, transition := range c.spotted.takeTransitions() {
		c.current.EngineSpottedTransitions = append(c.current.EngineSpottedTransitions, transition)
		c.match.ParseQuality.EngineSpottedTransitionCount++
	}
}
func (c *collector) finalizeSpottedTracker() {
	if c.spotted == nil {
		return
	}
	tracker := c.spotted
	c.flushSpotted("eof")
	s := tracker.stats
	c.match.ParseQuality.EngineSpottedUnchangedCallbackCount += s.unchanged
	c.match.ParseQuality.EngineSpottedSameTickDuplicateCount += s.sameTickDuplicates
	c.match.ParseQuality.EngineSpottedSameTickGroupCount += s.groups
	if s.maxCallbacks > c.match.ParseQuality.EngineSpottedMaxCallbacksInGroup {
		c.match.ParseQuality.EngineSpottedMaxCallbacksInGroup = s.maxCallbacks
	}
	c.match.ParseQuality.EngineSpottedMultipleSpotterTransitionCount += s.multiple
	c.match.ParseQuality.EngineSpottedEmptySetTransitionCount += s.empty
	c.match.ParseQuality.EngineSpottedSameTeamSpotterCount += s.sameTeam
	c.match.ParseQuality.EngineSpottedMissingStablePlayerIDCount += s.missingID
	c.match.ParseQuality.EngineSpottedTickRegressionCount += s.tickRegressions
	c.match.ParseQuality.EngineSpottedPendingFlushedRoundEnd += s.flushedRoundEnd
	c.match.ParseQuality.EngineSpottedPendingFlushedEOF += s.flushedEOF
	c.match.Warnings = append(c.match.Warnings, tracker.warnings...)
	cap := &c.match.Capabilities.EngineSpotted
	cap.PlayerSpottersChangedObserved = s.rawCallbacks > 0
	cap.TransitionsAvailable = s.transitions > 0
	cap.MultiSpotterObserved = s.multiple > 0
	cap.EmptySetTransitionsObserved = s.empty > 0
	cap.RawCallbackCount += s.rawCallbacks
	cap.TransitionCount += s.transitions
	if s.rawCallbacks > 0 {
		cap.Source = "player_spotters_changed"
	} else {
		cap.Source = "unavailable"
	}
	cap.Semantics = "engine_spotted_radar"
	c.spotted = nil
}
