package demoparser

import (
	"fmt"
	"math"
	"sort"
	"time"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"

	"tacticalfpscoach/demoparser/internal/model"
)

const soundCorrelationWindowTicks = 2

type soundCandidate struct {
	factIndex int
	tick      int
	playerID  string
	kind      string
	consumed  bool
}

type soundTracker struct {
	round      *model.RoundData
	quality    *model.ParseQuality
	candidates []soundCandidate
	sequence   int
}

func newSoundTracker(round *model.RoundData, quality *model.ParseQuality) *soundTracker {
	return &soundTracker{round: round, quality: quality}
}

func (t *soundTracker) sourceID(kind string, at model.Clock) string {
	return fmt.Sprintf("source:%s:r%02d:t%d:i%04d", kind, t.round.Number, at.Tick, t.sequence)
}

func (t *soundTracker) appendFact(player *common.Player, soundType, source string, at model.Clock, position *model.Vec3, radius, duration *float64) int {
	t.sequence++
	radiusSource := "unavailable"
	if radius != nil {
		radiusSource = "engine_event"
	}
	fact := model.SoundEmissionFact{
		EventID: fmt.Sprintf("sound:r%02d:t%d:i%04d", t.round.Number, at.Tick, t.sequence),
		Clock:   at, RoundNumber: t.round.Number, EmitterPlayerID: playerID(player), EmitterTeamID: playerTeamID(player),
		Position: position, SoundType: soundType, EngineRadius: radius, DurationMS: duration,
		Source: source, SourceEventIDs: []string{t.sourceID(source, at)}, RadiusSource: radiusSource, TimingPrecision: "event_tick",
	}
	t.round.SoundEmissions = append(t.round.SoundEmissions, fact)
	t.quality.SoundEmissionCount++
	return len(t.round.SoundEmissions) - 1
}

func (t *soundTracker) addFootstep(player *common.Player, at model.Clock, position *model.Vec3) {
	if player == nil {
		return
	}
	t.round.SoundDiagnostics.FootstepCount++
	playerID := playerID(player)
	if candidate := t.bestCandidate(playerID, at.Tick, "player_sound"); candidate != nil {
		fact := &t.round.SoundEmissions[candidate.factIndex]
		delta := absInt(candidate.tick - at.Tick)
		fact.Tick, fact.DemoFrame, fact.DemoTimeMS = at.Tick, at.DemoFrame, at.DemoTimeMS
		fact.SoundType, fact.Source, fact.TimingPrecision = "footstep", "footstep_event", "correlated_event"
		fact.SourceEventIDs = append(fact.SourceEventIDs, t.sourceID("footstep_event", at))
		candidate.consumed = true
		t.noteMatch(delta)
		return
	}
	index := t.appendFact(player, "footstep", "footstep_event", at, position, nil, nil)
	t.candidates = append(t.candidates, soundCandidate{factIndex: index, tick: at.Tick, playerID: playerID, kind: "footstep"})
}

func (t *soundTracker) addPlayerSound(player *common.Player, at model.Clock, position *model.Vec3, radius, duration float64) {
	if player == nil {
		return
	}
	t.round.SoundDiagnostics.PlayerSoundCount++
	playerID := playerID(player)
	if candidate := t.bestCandidate(playerID, at.Tick, "footstep"); candidate != nil {
		fact := &t.round.SoundEmissions[candidate.factIndex]
		fact.EngineRadius, fact.DurationMS, fact.RadiusSource, fact.TimingPrecision = &radius, &duration, "engine_event", "correlated_event"
		fact.SourceEventIDs = append(fact.SourceEventIDs, t.sourceID("player_sound_event", at))
		candidate.consumed = true
		t.noteMatch(absInt(candidate.tick - at.Tick))
		return
	}
	index := t.appendFact(player, "unknown_player_sound", "player_sound_event", at, position, &radius, &duration)
	t.candidates = append(t.candidates, soundCandidate{factIndex: index, tick: at.Tick, playerID: playerID, kind: "player_sound"})
}

func (t *soundTracker) bestCandidate(playerID string, tick int, kind string) *soundCandidate {
	var matches []*soundCandidate
	for index := range t.candidates {
		candidate := &t.candidates[index]
		if candidate.consumed || candidate.playerID != playerID || candidate.kind != kind || absInt(candidate.tick-tick) > soundCorrelationWindowTicks {
			continue
		}
		matches = append(matches, candidate)
	}
	sort.SliceStable(matches, func(i, j int) bool {
		left, right := absInt(matches[i].tick-tick), absInt(matches[j].tick-tick)
		if left == right {
			return matches[i].factIndex < matches[j].factIndex
		}
		return left < right
	})
	if len(matches) == 0 {
		return nil
	}
	return matches[0]
}

func (t *soundTracker) noteMatch(delta int) {
	if delta == 0 {
		t.round.SoundDiagnostics.SamePlayerSameTickCount++
	}
	if delta <= 1 {
		t.round.SoundDiagnostics.SamePlayerWithinOneTickCount++
	}
	if delta <= 2 {
		t.round.SoundDiagnostics.SamePlayerWithinTwoTicksCount++
	}
}

func (t *soundTracker) finalize() {
	for _, candidate := range t.candidates {
		if candidate.consumed {
			continue
		}
		if candidate.kind == "footstep" {
			t.round.SoundDiagnostics.UnmatchedFootstepCount++
		} else {
			t.round.SoundDiagnostics.UnmatchedPlayerSoundCount++
		}
	}
}

func (c *collector) soundPosition(player *common.Player) *model.Vec3 {
	if player == nil || player.PlayerPawnEntity() == nil {
		return nil
	}
	value := vec3(player.Position())
	return &value
}

func (c *collector) noteNilSoundPlayer(source string) {
	if c.soundWarningEmitted {
		return
	}
	c.soundWarningEmitted = true
	c.match.Warnings = append(c.match.Warnings, fmt.Sprintf("%s had a nil player; one or more sound facts were skipped", source))
}

func (c *collector) addFootstep(player *common.Player) {
	if c.current == nil || c.sound == nil {
		return
	}
	if player == nil {
		c.noteNilSoundPlayer("Footstep")
		return
	}
	c.ensurePlayer(player)
	c.sound.addFootstep(player, c.clock(), c.soundPosition(player))
}

func (c *collector) addPlayerSound(player *common.Player, radius int, duration time.Duration) {
	if c.current == nil || c.sound == nil {
		return
	}
	if player == nil {
		c.noteNilSoundPlayer("PlayerSound")
		return
	}
	c.ensurePlayer(player)
	c.sound.addPlayerSound(player, c.clock(), c.soundPosition(player), float64(radius), float64(duration.Milliseconds()))
}

func (c *collector) addSoundEmission(player *common.Player, soundType, source string, at model.Clock, position *model.Vec3, radius, duration *float64) {
	if c.current == nil || c.sound == nil {
		return
	}
	if player == nil && position == nil {
		c.noteNilSoundPlayer(source)
		return
	}
	c.ensurePlayer(player)
	if position == nil {
		position = c.soundPosition(player)
	}
	c.sound.appendFact(player, soundType, source, at, position, radius, duration)
}

func (c *collector) finalizeSoundDiagnostics() {
	if c.sound != nil {
		c.sound.finalize()
		c.sound = nil
	}
}

func absInt(value int) int {
	return int(math.Abs(float64(value)))
}
