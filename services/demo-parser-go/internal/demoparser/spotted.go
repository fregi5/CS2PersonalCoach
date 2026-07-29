package demoparser

import (
	"sort"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"

	"tacticalfpscoach/demoparser/internal/model"
)

type spottedEdgeKey struct {
	ObserverID string
	TargetID   string
}

type spottedEndpoint struct {
	ID              string
	Team            string
	TeamID          string
	EntityID        int
	Connected       bool
	Alive           bool
	EntityAvailable bool
	Position        *model.Vec3
}

type spottedEdgeState struct {
	ObserverEntityID int
	TargetEntityID   int
}

// spottedTracker stores only active true edges. False transitions observed from
// IsSpottedBy are raw engine facts; closes caused by lifecycle changes are
// explicitly synthetic and carry a reason.
type spottedTracker struct {
	active      map[spottedEdgeKey]spottedEdgeState
	seen        map[spottedEdgeKey]bool
	transitions []model.EngineSpottedTransition
}

func newSpottedTracker() *spottedTracker {
	return &spottedTracker{active: make(map[spottedEdgeKey]spottedEdgeState)}
}

func (t *spottedTracker) beginFrame() {
	t.seen = make(map[spottedEdgeKey]bool)
}

func (t *spottedTracker) observe(at model.Clock, observer, target spottedEndpoint, spotted bool) {
	if observer.ID == "" || target.ID == "" || observer.ID == target.ID || observer.Team == target.Team {
		return
	}
	if t.seen == nil {
		t.beginFrame()
	}
	key := spottedEdgeKey{ObserverID: observer.ID, TargetID: target.ID}
	t.seen[key] = true
	state, active := t.active[key]
	if active && (state.ObserverEntityID != observer.EntityID || state.TargetEntityID != target.EntityID) {
		t.syntheticClose(key, at, "entityUnavailable")
		active = false
	}
	if spotted && !active {
		t.transitions = append(t.transitions, model.EngineSpottedTransition{
			Clock: at, ObserverID: observer.ID, TargetID: target.ID,
			ObserverTeamID: observer.TeamID, TargetTeamID: target.TeamID, TargetPosition: target.Position,
			Spotted: true, Source: "engineSpotted",
		})
		t.active[key] = spottedEdgeState{ObserverEntityID: observer.EntityID, TargetEntityID: target.EntityID}
	} else if !spotted && active {
		t.transitions = append(t.transitions, model.EngineSpottedTransition{
			Clock: at, ObserverID: observer.ID, TargetID: target.ID,
			ObserverTeamID: observer.TeamID, TargetTeamID: target.TeamID, TargetPosition: target.Position,
			Spotted: false, Source: "engineSpotted",
		})
		delete(t.active, key)
	}
}

func (t *spottedTracker) endFrame(at model.Clock, endpoints map[string]spottedEndpoint) {
	for _, key := range t.activeKeys() {
		if t.seen[key] {
			continue
		}
		reason := invalidEdgeReason(key, endpoints)
		if reason != "" {
			t.syntheticClose(key, at, reason)
		}
	}
}

func invalidEdgeReason(key spottedEdgeKey, endpoints map[string]spottedEndpoint) string {
	observer, observerKnown := endpoints[key.ObserverID]
	target, targetKnown := endpoints[key.TargetID]
	if !observerKnown || !observer.Connected || !targetKnown || !target.Connected {
		return "disconnect"
	}
	if !observer.Alive {
		return "observerDeath"
	}
	if !target.Alive {
		return "targetDeath"
	}
	if observer.Team == target.Team {
		return "teamChanged"
	}
	if !observer.EntityAvailable || !target.EntityAvailable {
		return "entityUnavailable"
	}
	return ""
}

func (t *spottedTracker) closePlayer(at model.Clock, playerID string) {
	for _, key := range t.activeKeys() {
		switch {
		case key.ObserverID == playerID:
			t.syntheticClose(key, at, "observerDeath")
		case key.TargetID == playerID:
			t.syntheticClose(key, at, "targetDeath")
		}
	}
}

func (t *spottedTracker) closeAll(at model.Clock, reason string) {
	for _, key := range t.activeKeys() {
		t.syntheticClose(key, at, reason)
	}
}

func (t *spottedTracker) activeKeys() []spottedEdgeKey {
	keys := make([]spottedEdgeKey, 0, len(t.active))
	for key := range t.active {
		keys = append(keys, key)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].ObserverID == keys[j].ObserverID {
			return keys[i].TargetID < keys[j].TargetID
		}
		return keys[i].ObserverID < keys[j].ObserverID
	})
	return keys
}

func (t *spottedTracker) syntheticClose(key spottedEdgeKey, at model.Clock, reason string) {
	if _, ok := t.active[key]; !ok {
		return
	}
	t.transitions = append(t.transitions, model.EngineSpottedTransition{
		Clock: at, ObserverID: key.ObserverID, TargetID: key.TargetID, Spotted: false,
		Source: "engineSpotted", Synthetic: true, Reason: reason,
	})
	delete(t.active, key)
}

func (t *spottedTracker) takeTransitions() []model.EngineSpottedTransition {
	transitions := t.transitions
	t.transitions = nil
	return transitions
}

func (c *collector) scanEngineSpotted(players []*common.Player, at model.Clock) {
	if c.spotted == nil || c.current == nil {
		return
	}
	sort.SliceStable(players, func(i, j int) bool {
		left, right := playerID(players[i]), playerID(players[j])
		if left == right {
			return playerEntityID(players[i]) < playerEntityID(players[j])
		}
		return left < right
	})

	endpoints := make(map[string]spottedEndpoint)
	validPlayers := make([]*common.Player, 0, len(players))
	for _, player := range players {
		if player == nil {
			continue
		}
		id := playerID(player)
		playingSide := isPlayingSide(player.Team)
		entityAvailable := player.Entity != nil && player.EntityID > 0 && player.EntityID <= 64 && player.PlayerPawnEntity() != nil
		alive := false
		var position *model.Vec3
		if entityAvailable {
			alive = player.IsAlive()
			value := vec3(player.Position())
			position = &value
		}
		endpoint := spottedEndpoint{
			ID: id, Team: sideName(player.Team), TeamID: playerTeamID(player), EntityID: player.EntityID, Connected: player.IsConnected,
			Alive: alive, EntityAvailable: entityAvailable, Position: position,
		}
		endpoints[id] = endpoint
		if id != "" && playingSide && player.IsConnected && alive && entityAvailable {
			validPlayers = append(validPlayers, player)
		}
	}

	c.spotted.beginFrame()
	for _, observer := range validPlayers {
		observerEndpoint := endpoints[playerID(observer)]
		for _, target := range validPlayers {
			targetEndpoint := endpoints[playerID(target)]
			if observerEndpoint.ID == targetEndpoint.ID || observerEndpoint.Team == targetEndpoint.Team {
				continue
			}
			spotted, ok := safeIsSpottedBy(target, observer)
			if !ok {
				c.spottedReadFailures++
				continue
			}
			c.spottedReadSuccesses++
			c.spotted.observe(at, observerEndpoint, targetEndpoint, spotted)
		}
	}
	c.spotted.endFrame(at, endpoints)
	c.appendSpottedTransitions()
}

func playerEntityID(player *common.Player) int {
	if player == nil {
		return 0
	}
	return player.EntityID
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

func (c *collector) appendSpottedTransitions() {
	if c.spotted == nil || c.current == nil {
		return
	}
	for _, transition := range c.spotted.takeTransitions() {
		c.current.EngineSpottedTransitions = append(c.current.EngineSpottedTransitions, transition)
		c.match.ParseQuality.EngineSpottedTransitionCount++
		if transition.Synthetic {
			c.match.ParseQuality.EngineSpottedSyntheticCount++
		}
	}
}

func (c *collector) finalizeSpottedCapability() {
	c.match.ParseQuality.EngineSpottedReadFailureCount = c.spottedReadFailures
	switch {
	case c.spottedReadSuccesses == 0:
		c.match.Capabilities.EngineSpotted.Status = "unavailable"
	case c.spottedReadFailures > 0:
		c.match.Capabilities.EngineSpotted.Status = "partial"
	default:
		c.match.Capabilities.EngineSpotted.Status = "available"
	}
}
