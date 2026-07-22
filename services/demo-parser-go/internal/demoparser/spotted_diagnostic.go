package demoparser

import (
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"

	demoinfocs "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	st "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/sendtables"
)

const (
	diagnosticPropertyUpdate        = "propertyUpdate"
	diagnosticPlayerSpottersChanged = "playerSpottersChanged"
	diagnosticFrameDone             = "frameDone"
	diagnosticCanonicalTransition   = "canonicalTransition"
	spottedMask0Property            = "m_bSpottedByMask.0000"
	spottedMask1Property            = "m_bSpottedByMask.0001"
)

type SpottedDiagnosticOptions struct {
	ObserverID string
	TargetID   string
	TickFrom   int
	TickTo     int
}

type SpottedDiagnosticTickRange struct {
	From int `json:"from"`
	To   int `json:"to"`
}

type SpottedDiagnosticSample struct {
	CaptureSequence int    `json:"captureSequence"`
	IngameTick      int    `json:"ingameTick"`
	DemoFrame       int    `json:"demoFrame"`
	DemoTimeMS      int64  `json:"demoTimeMs"`
	Trigger         string `json:"trigger"`
	ObserverID      string `json:"observerId"`
	TargetID        string `json:"targetId"`
	RawMask0        uint64 `json:"rawMask0"`
	RawMask1        uint64 `json:"rawMask1"`
	Spotted         bool   `json:"isSpottedBy"`
	Synthetic       bool   `json:"synthetic,omitempty"`
	Reason          string `json:"reason,omitempty"`
}

type SpottedDiagnosticComparison struct {
	ObserverID                       string `json:"observerId"`
	TargetID                         string `json:"targetId"`
	PropertyUpdateTick               int    `json:"propertyUpdateTick"`
	Spotted                          bool   `json:"spotted"`
	PlayerSpottersChangedTickDelta   *int   `json:"playerSpottersChangedTickDelta,omitempty"`
	FrameDoneTickDelta               *int   `json:"frameDoneTickDelta,omitempty"`
	CanonicalTransitionTickDelta     *int   `json:"canonicalTransitionTickDelta,omitempty"`
	PlayerSpottersChangedFrameDelta  *int   `json:"playerSpottersChangedFrameDelta,omitempty"`
	FrameDoneFrameDelta              *int   `json:"frameDoneFrameDelta,omitempty"`
	CanonicalTransitionFrameDelta    *int   `json:"canonicalTransitionFrameDelta,omitempty"`
	PlayerSpottersChangedTimeMsDelta *int64 `json:"playerSpottersChangedTimeMsDelta,omitempty"`
	FrameDoneTimeMsDelta             *int64 `json:"frameDoneTimeMsDelta,omitempty"`
	CanonicalTransitionTimeMsDelta   *int64 `json:"canonicalTransitionTimeMsDelta,omitempty"`
	MissedByFrameDone                bool   `json:"missedByFrameDone"`
	MissedByCanonicalTransition      bool   `json:"missedByCanonicalTransition"`
}

type SpottedDiagnosticSummary struct {
	PropertyUpdates               int `json:"propertyUpdates"`
	PlayerSpottersChangedSamples  int `json:"playerSpottersChangedSamples"`
	FrameDoneChanges              int `json:"frameDoneChanges"`
	CanonicalTransitions          int `json:"canonicalTransitions"`
	DuplicateSamples              int `json:"duplicateSamples"`
	FramesWithMultipleIngameTicks int `json:"framesWithMultipleIngameTicks"`
}

type SpottedDiagnostic struct {
	ObserverID              string                        `json:"observerId,omitempty"`
	TargetID                string                        `json:"targetId,omitempty"`
	TickRange               SpottedDiagnosticTickRange    `json:"tickRange"`
	PropertyListeningStatus string                        `json:"propertyListeningStatus"`
	PropertyListeningNotes  []string                      `json:"propertyListeningNotes"`
	Samples                 []SpottedDiagnosticSample     `json:"samples"`
	Comparisons             []SpottedDiagnosticComparison `json:"comparisons"`
	Summary                 SpottedDiagnosticSummary      `json:"summary"`
}

type spottedDiagnosticRecorder struct {
	options           SpottedDiagnosticOptions
	samples           []SpottedDiagnosticSample
	lastFrame         map[spottedEdgeKey]bool
	lastByTrigger     map[string]map[spottedEdgeKey]bool
	canonicalActive   map[spottedEdgeKey]bool
	attached          map[st.Entity]bool
	frameTicks        map[int]map[int]bool
	propertySupported bool
	propertyMissing   bool
	nextSequence      int
}

func newSpottedDiagnosticRecorder(options SpottedDiagnosticOptions) *spottedDiagnosticRecorder {
	return &spottedDiagnosticRecorder{options: options, lastFrame: make(map[spottedEdgeKey]bool), lastByTrigger: map[string]map[spottedEdgeKey]bool{diagnosticPropertyUpdate: {}, diagnosticPlayerSpottersChanged: {}}, canonicalActive: make(map[spottedEdgeKey]bool), attached: make(map[st.Entity]bool), frameTicks: make(map[int]map[int]bool)}
}

func (r *spottedDiagnosticRecorder) accepts(sample SpottedDiagnosticSample) bool {
	return (r.options.TickFrom <= 0 || sample.IngameTick >= r.options.TickFrom) &&
		(r.options.TickTo <= 0 || sample.IngameTick <= r.options.TickTo) &&
		(r.options.ObserverID == "" || sample.ObserverID == r.options.ObserverID) &&
		(r.options.TargetID == "" || sample.TargetID == r.options.TargetID)
}

func (r *spottedDiagnosticRecorder) record(sample SpottedDiagnosticSample) {
	if !r.accepts(sample) {
		return
	}
	r.nextSequence++
	sample.CaptureSequence = r.nextSequence
	r.samples = append(r.samples, sample)
	if r.frameTicks[sample.DemoFrame] == nil {
		r.frameTicks[sample.DemoFrame] = make(map[int]bool)
	}
	r.frameTicks[sample.DemoFrame][sample.IngameTick] = true
}

func diagnosticClock(p demoinfocs.Parser) (int, int, int64) {
	return p.GameState().IngameTick(), p.CurrentFrame(), p.CurrentTime().Milliseconds()
}

func rawSpottedMasks(target *common.Player) (uint64, uint64, bool) {
	if target == nil || target.PlayerPawnEntity() == nil {
		return 0, 0, false
	}
	pawn := target.PlayerPawnEntity()
	v0, ok0 := pawn.PropertyValue(spottedMask0Property)
	v1, ok1 := pawn.PropertyValue(spottedMask1Property)
	if !ok0 || !ok1 {
		return 0, 0, false
	}
	return v0.UInt64(), v1.UInt64(), true
}

func spottedFromMasks(mask0, mask1 uint64, observerEntityID int) (bool, bool) {
	if observerEntityID <= 0 || observerEntityID > 64 {
		return false, false
	}
	bit := observerEntityID - 1
	if bit < 32 {
		return mask0&(uint64(1)<<bit) != 0, true
	}
	return mask1&(uint64(1)<<(bit-32)) != 0, true
}

func (r *spottedDiagnosticRecorder) sampleFor(p demoinfocs.Parser, trigger string, observer, target *common.Player) (SpottedDiagnosticSample, bool) {
	if observer == nil || target == nil || observer == target || observer.EntityID <= 0 || observer.EntityID > 64 {
		return SpottedDiagnosticSample{}, false
	}
	mask0, mask1, ok := rawSpottedMasks(target)
	if !ok {
		return SpottedDiagnosticSample{}, false
	}
	spotted, ok := spottedFromMasks(mask0, mask1, observer.EntityID)
	if !ok {
		return SpottedDiagnosticSample{}, false
	}
	tick, frame, timeMS := diagnosticClock(p)
	return SpottedDiagnosticSample{IngameTick: tick, DemoFrame: frame, DemoTimeMS: timeMS, Trigger: trigger, ObserverID: playerID(observer), TargetID: playerID(target), RawMask0: mask0, RawMask1: mask1, Spotted: spotted}, true
}

func (r *spottedDiagnosticRecorder) observers(p demoinfocs.Parser) []*common.Player {
	players := p.GameState().Participants().All()
	sort.SliceStable(players, func(i, j int) bool { return playerID(players[i]) < playerID(players[j]) })
	return players
}

func (r *spottedDiagnosticRecorder) recordTarget(p demoinfocs.Parser, trigger string, target *common.Player) {
	for _, observer := range r.observers(p) {
		if sample, ok := r.sampleFor(p, trigger, observer, target); ok {
			key := spottedEdgeKey{ObserverID: sample.ObserverID, TargetID: sample.TargetID}
			states := r.lastByTrigger[trigger]
			old, seen := states[key]
			states[key] = sample.Spotted
			if (!seen && sample.Spotted) || (seen && old != sample.Spotted) {
				r.record(sample)
			}
		}
	}
}

func (r *spottedDiagnosticRecorder) attachPawn(p demoinfocs.Parser, target *common.Player) {
	if target == nil {
		return
	}
	pawn := target.PlayerPawnEntity()
	if pawn == nil || r.attached[pawn] {
		return
	}
	r.attached[pawn] = true
	p0, p1 := pawn.Property(spottedMask0Property), pawn.Property(spottedMask1Property)
	if p0 == nil || p1 == nil {
		r.propertyMissing = true
		return
	}
	r.propertySupported = true
	// Establish a per-edge baseline before installing callbacks. Without this,
	// the first later update of the other mask segment could be misreported as
	// a change for an observer whose bit was already set at attachment time.
	for _, observer := range r.observers(p) {
		if sample, ok := r.sampleFor(p, diagnosticPropertyUpdate, observer, target); ok {
			r.lastByTrigger[diagnosticPropertyUpdate][spottedEdgeKey{ObserverID: sample.ObserverID, TargetID: sample.TargetID}] = sample.Spotted
		}
	}
	attach := func(prop st.Property) {
		initial := true
		prop.OnUpdate(func(st.PropertyValue) {
			// demoinfocs invokes OnUpdate immediately at registration; that callback
			// is an attachment snapshot, not an update from the Demo stream.
			if initial {
				initial = false
				return
			}
			r.recordTarget(p, diagnosticPropertyUpdate, target)
		})
	}
	attach(p0)
	attach(p1)
}

func (r *spottedDiagnosticRecorder) frameDone(p demoinfocs.Parser) {
	players := r.observers(p)
	for _, target := range players {
		r.attachPawn(p, target)
	}
	for _, observer := range players {
		for _, target := range players {
			sample, ok := r.sampleFor(p, diagnosticFrameDone, observer, target)
			if !ok {
				continue
			}
			key := spottedEdgeKey{ObserverID: sample.ObserverID, TargetID: sample.TargetID}
			old, seen := r.lastFrame[key]
			if (!seen && sample.Spotted) || (seen && old != sample.Spotted) {
				r.record(sample)
			}
			r.lastFrame[key] = sample.Spotted
		}
	}
	r.scanCanonical(p, players)
}

func validCanonicalDiagnosticPlayer(player *common.Player) bool {
	return player != nil && player.IsConnected && isPlayingSide(player.Team) && player.Entity != nil && player.PlayerPawnEntity() != nil && player.EntityID > 0 && player.EntityID <= 64 && player.IsAlive()
}

func (r *spottedDiagnosticRecorder) scanCanonical(p demoinfocs.Parser, players []*common.Player) {
	seen := make(map[spottedEdgeKey]bool)
	for _, observer := range players {
		if !validCanonicalDiagnosticPlayer(observer) {
			continue
		}
		for _, target := range players {
			if !validCanonicalDiagnosticPlayer(target) || observer == target || observer.Team == target.Team {
				continue
			}
			sample, ok := r.sampleFor(p, diagnosticCanonicalTransition, observer, target)
			if !ok {
				continue
			}
			key := spottedEdgeKey{ObserverID: sample.ObserverID, TargetID: sample.TargetID}
			seen[key] = true
			active := r.canonicalActive[key]
			if sample.Spotted && !active {
				r.record(sample)
				r.canonicalActive[key] = true
			} else if !sample.Spotted && active {
				r.record(sample)
				delete(r.canonicalActive, key)
			}
		}
	}
	for key := range r.canonicalActive {
		if !seen[key] {
			r.canonicalClose(p, key, "entityUnavailable")
		}
	}
}

func (r *spottedDiagnosticRecorder) canonicalClose(p demoinfocs.Parser, key spottedEdgeKey, reason string) {
	if !r.canonicalActive[key] {
		return
	}
	tick, frame, timeMS := diagnosticClock(p)
	r.record(SpottedDiagnosticSample{IngameTick: tick, DemoFrame: frame, DemoTimeMS: timeMS, Trigger: diagnosticCanonicalTransition, ObserverID: key.ObserverID, TargetID: key.TargetID, Spotted: false, Synthetic: true, Reason: reason})
	delete(r.canonicalActive, key)
}

func (r *spottedDiagnosticRecorder) closeCanonicalPlayer(p demoinfocs.Parser, playerID, observerReason, targetReason string) {
	keys := make([]spottedEdgeKey, 0, len(r.canonicalActive))
	for key := range r.canonicalActive {
		keys = append(keys, key)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].ObserverID == keys[j].ObserverID {
			return keys[i].TargetID < keys[j].TargetID
		}
		return keys[i].ObserverID < keys[j].ObserverID
	})
	for _, key := range keys {
		if key.ObserverID == playerID {
			r.canonicalClose(p, key, observerReason)
		} else if key.TargetID == playerID {
			r.canonicalClose(p, key, targetReason)
		}
	}
}

func (r *spottedDiagnosticRecorder) closeCanonicalAll(p demoinfocs.Parser, reason string) {
	keys := make([]spottedEdgeKey, 0, len(r.canonicalActive))
	for key := range r.canonicalActive {
		keys = append(keys, key)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].ObserverID == keys[j].ObserverID {
			return keys[i].TargetID < keys[j].TargetID
		}
		return keys[i].ObserverID < keys[j].ObserverID
	})
	for _, key := range keys {
		r.canonicalClose(p, key, reason)
	}
}

func (r *spottedDiagnosticRecorder) result() SpottedDiagnostic {
	sort.SliceStable(r.samples, func(i, j int) bool {
		a, b := r.samples[i], r.samples[j]
		if a.DemoFrame != b.DemoFrame {
			return a.DemoFrame < b.DemoFrame
		}
		if a.IngameTick != b.IngameTick {
			return a.IngameTick < b.IngameTick
		}
		if a.ObserverID != b.ObserverID {
			return a.ObserverID < b.ObserverID
		}
		if a.TargetID != b.TargetID {
			return a.TargetID < b.TargetID
		}
		return a.CaptureSequence < b.CaptureSequence
	})
	status := "available"
	notes := []string{"OnUpdate is public in demoinfocs v5.2.0; handlers are attached to each observed pawn at FrameDone.", "The immediate callback made by OnUpdate registration is suppressed because it is not a Demo property update."}
	if !r.propertySupported {
		status = "unavailable"
		notes = append(notes, "No pawn exposing both spotted mask properties was observed.")
	} else if r.propertyMissing {
		status = "partial"
		notes = append(notes, "At least one pawn did not expose both spotted mask properties.")
	}
	result := SpottedDiagnostic{ObserverID: r.options.ObserverID, TargetID: r.options.TargetID, TickRange: SpottedDiagnosticTickRange{From: r.options.TickFrom, To: r.options.TickTo}, PropertyListeningStatus: status, PropertyListeningNotes: notes, Samples: r.samples}
	result.Comparisons = compareDiagnosticSamples(r.samples)
	seen := make(map[string]bool)
	for _, s := range r.samples {
		switch s.Trigger {
		case diagnosticPropertyUpdate:
			result.Summary.PropertyUpdates++
		case diagnosticPlayerSpottersChanged:
			result.Summary.PlayerSpottersChangedSamples++
		case diagnosticFrameDone:
			result.Summary.FrameDoneChanges++
		case diagnosticCanonicalTransition:
			result.Summary.CanonicalTransitions++
		}
		key := fmt.Sprintf("%d/%d/%s/%s/%s/%t", s.IngameTick, s.DemoFrame, s.Trigger, s.ObserverID, s.TargetID, s.Spotted)
		if seen[key] {
			result.Summary.DuplicateSamples++
		}
		seen[key] = true
	}
	for _, ticks := range r.frameTicks {
		if len(ticks) > 1 {
			result.Summary.FramesWithMultipleIngameTicks++
		}
	}
	return result
}

func triggerOrder(trigger string) int {
	switch trigger {
	case diagnosticPropertyUpdate:
		return 0
	case diagnosticPlayerSpottersChanged:
		return 1
	case diagnosticFrameDone:
		return 2
	default:
		return 3
	}
}

func compareDiagnosticSamples(samples []SpottedDiagnosticSample) []SpottedDiagnosticComparison {
	var out []SpottedDiagnosticComparison
	for index, base := range samples {
		if base.Trigger != diagnosticPropertyUpdate {
			continue
		}
		var nextPropertyTick *int
		for next := index + 1; next < len(samples); next++ {
			candidate := samples[next]
			if candidate.Trigger == diagnosticPropertyUpdate && candidate.ObserverID == base.ObserverID && candidate.TargetID == base.TargetID {
				tick := candidate.IngameTick
				nextPropertyTick = &tick
				break
			}
		}
		c := SpottedDiagnosticComparison{ObserverID: base.ObserverID, TargetID: base.TargetID, PropertyUpdateTick: base.IngameTick, Spotted: base.Spotted}
		c.PlayerSpottersChangedTickDelta = findDiagnosticDelta(samples, base, diagnosticPlayerSpottersChanged, nextPropertyTick)
		c.FrameDoneTickDelta = findDiagnosticDelta(samples, base, diagnosticFrameDone, nextPropertyTick)
		c.CanonicalTransitionTickDelta = findDiagnosticDelta(samples, base, diagnosticCanonicalTransition, nextPropertyTick)
		c.PlayerSpottersChangedFrameDelta, c.PlayerSpottersChangedTimeMsDelta = findDiagnosticFrameTimeDelta(samples, base, diagnosticPlayerSpottersChanged, nextPropertyTick)
		c.FrameDoneFrameDelta, c.FrameDoneTimeMsDelta = findDiagnosticFrameTimeDelta(samples, base, diagnosticFrameDone, nextPropertyTick)
		c.CanonicalTransitionFrameDelta, c.CanonicalTransitionTimeMsDelta = findDiagnosticFrameTimeDelta(samples, base, diagnosticCanonicalTransition, nextPropertyTick)
		c.MissedByFrameDone = c.FrameDoneTickDelta == nil
		c.MissedByCanonicalTransition = c.CanonicalTransitionTickDelta == nil
		out = append(out, c)
	}
	return out
}

func findDiagnosticFrameTimeDelta(samples []SpottedDiagnosticSample, base SpottedDiagnosticSample, trigger string, throughTick *int) (*int, *int64) {
	for _, s := range samples {
		if throughTick != nil && s.IngameTick > *throughTick {
			continue
		}
		if s.Trigger == trigger && s.ObserverID == base.ObserverID && s.TargetID == base.TargetID && s.Spotted == base.Spotted && s.IngameTick >= base.IngameTick {
			frameDelta, timeDelta := s.DemoFrame-base.DemoFrame, s.DemoTimeMS-base.DemoTimeMS
			return &frameDelta, &timeDelta
		}
	}
	return nil, nil
}

func findDiagnosticDelta(samples []SpottedDiagnosticSample, base SpottedDiagnosticSample, trigger string, throughTick *int) *int {
	for _, s := range samples {
		if throughTick != nil && s.IngameTick > *throughTick {
			continue
		}
		if s.Trigger == trigger && s.ObserverID == base.ObserverID && s.TargetID == base.TargetID && s.Spotted == base.Spotted && s.IngameTick >= base.IngameTick {
			d := s.IngameTick - base.IngameTick
			return &d
		}
	}
	return nil
}

func DiagnoseSpottedFile(path string, options SpottedDiagnosticOptions) (SpottedDiagnostic, error) {
	f, err := os.Open(path)
	if err != nil {
		return SpottedDiagnostic{}, fmt.Errorf("open demo: %w", err)
	}
	defer f.Close()
	p := demoinfocs.NewParser(f)
	defer p.Close()
	r := newSpottedDiagnosticRecorder(options)
	p.RegisterEventHandler(func(e events.PlayerSpottersChanged) {
		if e.Spotted != nil {
			r.recordTarget(p, diagnosticPlayerSpottersChanged, e.Spotted)
		}
	})
	p.RegisterEventHandler(func(events.FrameDone) { r.frameDone(p) })
	p.RegisterEventHandler(func(e events.Kill) {
		if e.Victim != nil {
			r.closeCanonicalPlayer(p, playerID(e.Victim), "observerDeath", "targetDeath")
		}
	})
	p.RegisterEventHandler(func(events.RoundEnd) { r.closeCanonicalAll(p, "roundEnd") })
	p.RegisterEventHandler(func(events.RoundStart) {
		r.closeCanonicalAll(p, "roundEnd")
		r.canonicalActive = make(map[spottedEdgeKey]bool)
	})
	if err := p.ParseToEnd(); err != nil {
		return r.result(), fmt.Errorf("parse demo for spotted diagnostic: %w", err)
	}
	return r.result(), nil
}

func WriteSpottedDiagnosticJSON(path string, result SpottedDiagnostic, pretty bool) error {
	var data []byte
	var err error
	if pretty {
		data, err = json.MarshalIndent(result, "", "  ")
	} else {
		data, err = json.Marshal(result)
	}
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o644)
}

func WriteSpottedDiagnosticCSV(path string, result SpottedDiagnostic) error {
	var out strings.Builder
	out.WriteString("ingameTick,demoFrame,demoTimeMs,trigger,observerId,targetId,rawMask0,rawMask1,spotted\n")
	for _, s := range result.Samples {
		fields := []string{strconv.Itoa(s.IngameTick), strconv.Itoa(s.DemoFrame), strconv.FormatInt(s.DemoTimeMS, 10), s.Trigger, s.ObserverID, s.TargetID, strconv.FormatUint(s.RawMask0, 10), strconv.FormatUint(s.RawMask1, 10), strconv.FormatBool(s.Spotted)}
		for i, field := range fields {
			if i > 0 {
				out.WriteByte(',')
			}
			out.WriteString(csvField(field))
		}
		out.WriteByte('\n')
	}
	return os.WriteFile(path, []byte(out.String()), 0o644)
}

func csvField(value string) string {
	if !strings.ContainsAny(value, ",\"\r\n") {
		return value
	}
	return "\"" + strings.ReplaceAll(value, "\"", "\"\"") + "\""
}
