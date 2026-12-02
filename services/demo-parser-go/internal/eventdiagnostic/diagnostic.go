package eventdiagnostic

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
)

type Options struct {
	Input, SourceLabel string
	Recursive          bool
	MaxSamples         int
	IncludeDebugNames  bool
}
type collector struct {
	report                      *DemoReport
	max                         int
	round                       int
	inRound                     bool
	warmup                      bool
	lastTick                    int
	firstTick                   int
	lastFrame                   int
	firstFrame                  int
	spotters                    map[string]map[string]bool
	spotterTick                 map[string]int
	footstepPoints, soundPoints []EventPoint
	radii, durations            []float64
	soundTickPlayer             map[string]int
	includeDebugNames           bool
	spotterSequence             int
}

func FindDemos(input string, recursive bool) ([]string, string, error) {
	info, err := os.Stat(input)
	if err != nil {
		return nil, "", err
	}
	if !info.IsDir() {
		if strings.EqualFold(filepath.Ext(input), ".dem") {
			return []string{input}, filepath.Dir(input), nil
		}
		return nil, "", fmt.Errorf("input file must have .dem extension")
	}
	var paths []string
	if recursive {
		err = filepath.WalkDir(input, func(path string, d os.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if !d.IsDir() && strings.EqualFold(filepath.Ext(path), ".dem") {
				paths = append(paths, path)
			}
			return nil
		})
	} else {
		entries, e := os.ReadDir(input)
		err = e
		if e == nil {
			for _, entry := range entries {
				if !entry.IsDir() && strings.EqualFold(filepath.Ext(entry.Name()), ".dem") {
					paths = append(paths, filepath.Join(input, entry.Name()))
				}
			}
		}
	}
	if err != nil {
		return nil, "", err
	}
	sort.Strings(paths)
	return paths, input, nil
}

func RunBatch(options Options) Report {
	if options.MaxSamples <= 0 {
		options.MaxSamples = 100
	}
	if options.SourceLabel == "" {
		options.SourceLabel = "unknown"
	}
	paths, root, err := FindDemos(options.Input, options.Recursive)
	r := Report{SchemaVersion: "1.0.0", DemoinfocsVersion: "v5.2.0", GeneratedAt: time.Now().UTC().Format(time.RFC3339), Configuration: Config{SourceLabel: options.SourceLabel, MaxSamplesPerEvent: options.MaxSamples, IncludeDebugNames: options.IncludeDebugNames}}
	if err != nil {
		r.Demos = []DemoReport{{FileName: filepath.Base(options.Input), SourceLabel: options.SourceLabel, Errors: []string{err.Error()}}}
		finalizeReport(&r)
		return r
	}
	for _, path := range paths {
		rel, _ := filepath.Rel(root, path)
		if rel == "." {
			rel = filepath.Base(path)
		}
		r.Demos = append(r.Demos, diagnoseFile(path, filepath.ToSlash(rel), options.SourceLabel, options.MaxSamples, options.IncludeDebugNames))
	}
	finalizeReport(&r)
	return r
}

func DiagnoseFile(path, reportName, sourceLabel string, maxSamples int) (out DemoReport) {
	return diagnoseFile(path, reportName, sourceLabel, maxSamples, false)
}

func diagnoseFile(path, reportName, sourceLabel string, maxSamples int, includeDebugNames bool) (out DemoReport) {
	started := time.Now()
	info, statErr := os.Stat(path)
	out = DemoReport{FileName: reportName, SourceLabel: sourceLabel, ParserWarnings: []string{}, Warnings: []string{}, Errors: []string{}, Samples: Samples{Footsteps: []PlayerSample{}, PlayerSounds: []PlayerSoundSample{}, SpotterChanges: []SpotterChangeSample{}}}
	if info != nil {
		out.FileSizeBytes = info.Size()
	}
	if statErr != nil {
		out.Errors = append(out.Errors, statErr.Error())
		return
	}
	f, err := os.Open(path)
	if err != nil {
		out.Errors = append(out.Errors, fmt.Sprintf("open demo: %v", err))
		return
	}
	h := sha256.New()
	if _, err = io.Copy(h, f); err == nil {
		out.DemoID = hex.EncodeToString(h.Sum(nil))
	}
	_, _ = f.Seek(0, io.SeekStart)
	defer func() {
		out.ParseDurationMS = time.Since(started).Milliseconds()
		if recovered := recover(); recovered != nil {
			out.PanicRecovered = fmt.Sprint(recovered)
			out.Errors = append(out.Errors, "parser panic recovered: "+out.PanicRecovered)
			out.TruncatedOrIncomplete = true
		}
		_ = f.Close()
	}()
	p := demoinfocs.NewParser(f)
	defer p.Close()
	c := &collector{report: &out, max: maxSamples, spotters: map[string]map[string]bool{}, spotterTick: map[string]int{}, soundTickPlayer: map[string]int{}, includeDebugNames: includeDebugNames}
	p.RegisterEventHandler(func(events.RoundStart) {
		out.Counts.RoundStart++
		c.round++
		c.inRound = true
		c.resetSpotters()
	})
	p.RegisterEventHandler(func(events.RoundEnd) { out.Counts.RoundEnd++; c.inRound = false })
	p.RegisterEventHandler(func(events.FrameDone) {
		tick := p.GameState().IngameTick()
		frame := p.CurrentFrame()
		if c.firstTick == 0 {
			c.firstTick = tick
			c.firstFrame = frame
		}
		c.lastTick = tick
		c.lastFrame = frame
		c.warmup = p.GameState().IsWarmupPeriod()
	})
	p.RegisterEventHandler(func(w events.ParserWarn) { out.ParserWarnings = append(out.ParserWarnings, w.Message) })
	p.RegisterEventHandler(func(e events.Footstep) { c.recordFootstep(p, e.Player) })
	p.RegisterEventHandler(func(e events.PlayerSound) { c.recordSound(p, e) })
	p.RegisterEventHandler(func(e events.PlayerSpottersChanged) { c.recordSpotters(p, e.Spotted) })
	err = p.ParseToEnd()
	if err != nil {
		out.Errors = append(out.Errors, fmt.Sprintf("parse demo: %v", err))
		out.TruncatedOrIncomplete = true
	} else {
		out.ParseSuccess = true
	}
	c.finish()
	return
}

func (c *collector) resetSpotters() { c.spotters = map[string]map[string]bool{} }

func (c *collector) tick(p demoinfocs.Parser) int {
	t := p.GameState().IngameTick()
	if c.lastTick != 0 && t < c.lastTick {
		c.report.Counts.TickRegression++
	}
	c.lastTick = t
	return t
}
func stableID(p *common.Player) string {
	if p == nil {
		return ""
	}
	if p.SteamID64 != 0 {
		return strconv.FormatUint(p.SteamID64, 10)
	}
	if p.EntityID > 0 {
		return fmt.Sprintf("bot:%d", p.EntityID)
	}
	return ""
}
func side(p *common.Player) string {
	if p == nil {
		return ""
	}
	switch p.Team {
	case common.TeamTerrorists:
		return "T"
	case common.TeamCounterTerrorists:
		return "CT"
	}
	return ""
}
func position(p *common.Player) *Position {
	if p == nil || p.PlayerPawnEntity() == nil {
		return nil
	}
	v := p.Position()
	if math.IsNaN(v.X) || math.IsNaN(v.Y) || math.IsNaN(v.Z) || math.IsInf(v.X, 0) || math.IsInf(v.Y, 0) || math.IsInf(v.Z, 0) {
		return nil
	}
	return &Position{X: v.X, Y: v.Y, Z: v.Z}
}
func (c *collector) classify() {
	if c.warmup {
		c.report.Counts.WarmupEvents++
	} else if c.inRound {
		c.report.Counts.FormalRoundEvents++
	} else {
		c.report.Counts.OutsideRoundEvents++
	}
}
func (c *collector) base(tick int, p *common.Player) PlayerSample {
	id := stableID(p)
	if id == "" {
		c.report.Counts.MissingStablePlayerID++
	}
	pos := position(p)
	if p != nil && pos == nil {
		c.report.Counts.InvalidPosition++
	}
	s := PlayerSample{Tick: tick, RoundNumber: c.round, PlayerID: id, Position: pos, Warmup: c.warmup}
	if p != nil {
		if c.includeDebugNames {
			s.PlayerName = p.Name
		}
		s.Team = side(p)
		s.Alive = p.IsAlive()
		s.Connected = p.IsConnected
	}
	return s
}
func (c *collector) recordFootstep(p demoinfocs.Parser, player *common.Player) {
	t := c.tick(p)
	c.classify()
	c.report.Counts.Footstep++
	if player == nil {
		c.report.Counts.NilPlayer++
	}
	s := c.base(t, player)
	c.footstepPoints = append(c.footstepPoints, EventPoint{Tick: t, Round: c.round, PlayerID: s.PlayerID})
	if len(c.report.Samples.Footsteps) < c.max {
		c.report.Samples.Footsteps = append(c.report.Samples.Footsteps, s)
	}
}
func (c *collector) recordSound(p demoinfocs.Parser, e events.PlayerSound) {
	t := c.tick(p)
	c.classify()
	c.report.Counts.PlayerSound++
	if e.Player == nil {
		c.report.Counts.NilPlayer++
		c.report.PlayerSoundStatistics.NilPlayerCount++
	}
	base := c.base(t, e.Player)
	if base.Position == nil {
		c.report.PlayerSoundStatistics.InvalidPositionCount++
	}
	if e.Radius <= 0 {
		c.report.PlayerSoundStatistics.RadiusNonPositiveCount++
	}
	if e.Duration <= 0 {
		c.report.PlayerSoundStatistics.DurationNonPositiveCount++
	}
	key := fmt.Sprintf("%d/%d/%s", c.round, t, base.PlayerID)
	if c.soundTickPlayer[key] > 0 {
		c.report.PlayerSoundStatistics.DuplicateSameTickPlayerCount++
	}
	c.soundTickPlayer[key]++
	c.radii = append(c.radii, float64(e.Radius))
	c.durations = append(c.durations, float64(e.Duration.Milliseconds()))
	c.soundPoints = append(c.soundPoints, EventPoint{Tick: t, Round: c.round, PlayerID: base.PlayerID})
	if c.report.PlayerSoundStatistics.ByRound == nil {
		c.report.PlayerSoundStatistics.ByRound = map[string]int{}
		c.report.PlayerSoundStatistics.ByPlayer = map[string]int{}
	}
	c.report.PlayerSoundStatistics.ByRound[strconv.Itoa(c.round)]++
	c.report.PlayerSoundStatistics.ByPlayer[base.PlayerID]++
	if len(c.report.Samples.PlayerSounds) < c.max {
		c.report.Samples.PlayerSounds = append(c.report.Samples.PlayerSounds, PlayerSoundSample{PlayerSample: base, Radius: e.Radius, DurationNanoseconds: e.Duration.Nanoseconds(), DurationMilliseconds: e.Duration.Milliseconds(), Duration: e.Duration.String()})
	}
}
func validObserver(p *common.Player) bool {
	return p != nil && p.IsConnected && p.EntityID > 0 && p.EntityID <= 64 && p.Entity != nil && p.PlayerPawnEntity() != nil
}
func (c *collector) recordSpotters(p demoinfocs.Parser, spotted *common.Player) {
	t := c.tick(p)
	c.classify()
	c.report.Counts.PlayerSpottersChanged++
	c.report.SpotterStatistics.RawCallbackCount++
	c.spotterSequence++
	if spotted == nil {
		c.report.Counts.NilPlayer++
		return
	}
	targetID := stableID(spotted)
	if targetID == "" {
		c.report.Counts.MissingStablePlayerID++
	}
	current := map[string]bool{}
	positions := []SpotterPosition{}
	sameTeam := false
	for _, observer := range p.GameState().Participants().Playing() {
		if observer == spotted || !validObserver(observer) {
			continue
		}
		is := false
		func() {
			defer func() {
				if recover() != nil {
					c.report.Warnings = append(c.report.Warnings, "IsSpottedBy unavailable for an observer entity")
				}
			}()
			is = spotted.IsSpottedBy(observer)
		}()
		if !is {
			continue
		}
		id := stableID(observer)
		if id == "" {
			c.report.Counts.MissingStablePlayerID++
			continue
		}
		current[id] = true
		rel := "enemy"
		if observer.Team == spotted.Team {
			rel = "same_team"
			sameTeam = true
		}
		positions = append(positions, SpotterPosition{PlayerID: id, Position: position(observer), TeamRelationship: rel})
	}
	sort.Slice(positions, func(i, j int) bool { return positions[i].PlayerID < positions[j].PlayerID })
	previous := c.spotters[targetID]
	if previous == nil {
		previous = map[string]bool{}
	}
	added, removed, unchanged := DiffSets(previous, current)
	if len(added) == 0 && len(removed) == 0 {
		c.report.SpotterStatistics.UnchangedCallbackCount++
	}
	if len(current) == 0 {
		c.report.SpotterStatistics.EmptyCurrentSetCount++
	}
	if len(current) > 1 {
		c.report.SpotterStatistics.MultipleSpottersCount++
	}
	if sameTeam {
		c.report.SpotterStatistics.SameTeamSpotterCount++
	}
	key := fmt.Sprintf("%d/%s", t, targetID)
	if c.spotterTick[key] > 0 {
		c.report.SpotterStatistics.DuplicateSameTickPlayerCount++
	}
	c.spotterTick[key]++
	c.report.Counts.SpottedAdded += len(added)
	c.report.Counts.SpottedRemoved += len(removed)
	ids := make([]string, 0, len(current))
	for id := range current {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	sample := SpotterChangeSample{EventID: fmt.Sprintf("raw-engine-spotted:%s:s%06d", c.report.DemoID, c.spotterSequence), CallbackSequence: c.spotterSequence, Tick: t, RoundNumber: c.round, SpottedPlayerID: targetID, CurrentSpotterIDs: ids, AddedSpotterIDs: added, RemovedSpotterIDs: removed, UnchangedSpotterIDs: unchanged, CurrentSpotterCount: len(ids), SpottedPlayerPosition: position(spotted), SpotterPositions: positions, HasSameTeamSpotter: sameTeam, HasMultipleSpotters: len(ids) > 1, Warmup: c.warmup}
	c.retainSpotterSample(sample)
	c.spotters[targetID] = current
}

func (c *collector) retainSpotterSample(sample SpotterChangeSample) {
	if len(c.report.Samples.SpotterChanges) < c.max {
		c.report.Samples.SpotterChanges = append(c.report.Samples.SpotterChanges, sample)
		return
	}
	if len(sample.AddedSpotterIDs) == 0 && len(sample.RemovedSpotterIDs) == 0 {
		return
	}
	for i := len(c.report.Samples.SpotterChanges) - 1; i >= 0; i-- {
		old := c.report.Samples.SpotterChanges[i]
		if len(old.AddedSpotterIDs) == 0 && len(old.RemovedSpotterIDs) == 0 {
			c.report.Samples.SpotterChanges[i] = sample
			return
		}
	}
}
func (c *collector) finish() {
	r := c.report
	r.EventCapabilities = EventCapabilities{r.Counts.Footstep > 0, r.Counts.PlayerSound > 0, r.Counts.PlayerSpottersChanged > 0}
	r.PlayerSoundStatistics.Available = r.Counts.PlayerSound > 0
	r.PlayerSoundStatistics.Radius = numericStats(c.radii)
	r.PlayerSoundStatistics.DurationMilliseconds = numericStats(c.durations)
	if r.PlayerSoundStatistics.ByRound == nil {
		r.PlayerSoundStatistics.ByRound = map[string]int{}
		r.PlayerSoundStatistics.ByPlayer = map[string]int{}
	}
	r.FootstepPlayerSoundCorrelation = Correlate(c.footstepPoints, c.soundPoints)
	if c.firstTick != 0 {
		r.ParsedTickRange = &TickRange{c.firstTick, c.lastTick}
		r.ParsedFrameRange = &FrameRange{c.firstFrame, c.lastFrame}
	}
}

func finalizeReport(r *Report) {
	sources := map[string]*SourceSummary{}
	sourceRounds := map[string]int{}
	soundLabels := map[string]bool{}
	spotLabels := map[string]bool{}
	for i := range r.Demos {
		d := &r.Demos[i]
		r.Summary.DemoCount++
		if d.ParseSuccess {
			r.Summary.ParseSuccessCount++
		} else {
			r.Summary.ParseFailureCount++
		}
		if d.Counts.Footstep > 0 {
			r.Summary.DemosWithFootstep++
		}
		if d.Counts.PlayerSound > 0 {
			r.Summary.DemosWithPlayerSound++
			soundLabels[d.SourceLabel] = true
		}
		if d.Counts.PlayerSpottersChanged > 0 {
			r.Summary.DemosWithPlayerSpottersChanged++
			spotLabels[d.SourceLabel] = true
		}
		r.Summary.TotalFootsteps += d.Counts.Footstep
		r.Summary.TotalPlayerSounds += d.Counts.PlayerSound
		r.Summary.TotalPlayerSpottersChanged += d.Counts.PlayerSpottersChanged
		s := sources[d.SourceLabel]
		if s == nil {
			s = &SourceSummary{SourceLabel: d.SourceLabel}
			sources[d.SourceLabel] = s
		}
		s.DemoCount++
		if d.ParseSuccess {
			s.ParseSuccessCount++
		}
		s.FootstepCount += d.Counts.Footstep
		s.PlayerSoundCount += d.Counts.PlayerSound
		s.PlayerSpottersChangedCount += d.Counts.PlayerSpottersChanged
		sourceRounds[d.SourceLabel] += d.Counts.RoundStart
	}
	labels := make([]string, 0, len(sources))
	for label := range sources {
		labels = append(labels, label)
	}
	sort.Strings(labels)
	for _, label := range labels {
		s := sources[label]
		s.PlayerSoundDemoRatio = float64(countDemos(r.Demos, label, func(d DemoReport) bool { return d.Counts.PlayerSound > 0 })) / float64(s.DemoCount)
		s.PlayerSpottersChangedDemoRatio = float64(countDemos(r.Demos, label, func(d DemoReport) bool { return d.Counts.PlayerSpottersChanged > 0 })) / float64(s.DemoCount)
		s.AverageEventsPerRound = float64(s.FootstepCount+s.PlayerSoundCount+s.PlayerSpottersChangedCount) / float64(max(1, sourceRounds[label]))
		r.Sources = append(r.Sources, *s)
	}
	r.Conclusions.PlayerSoundSupport = support(r.Summary.DemosWithPlayerSound, len(sources), len(soundLabels))
	r.Conclusions.PlayerSpottersChangedSupport = support(r.Summary.DemosWithPlayerSpottersChanged, len(sources), len(spotLabels))
	r.Conclusions.Notes = []string{}
	if r.Summary.TotalFootsteps > 0 && r.Summary.TotalPlayerSounds == 0 {
		r.Conclusions.Notes = append(r.Conclusions.Notes, "PlayerSound callback was not observed in the tested demos. The event type exists in demoinfocs, but it is not currently validated as an available CS2 demo data source.")
	}
}
func support(observed, sourceCount, observedSourceCount int) string {
	if observed == 0 {
		return "not_observed"
	}
	if sourceCount > 1 && observedSourceCount < sourceCount {
		return "inconsistent_by_source"
	}
	return "observed_in_some_demos"
}
func countDemos(ds []DemoReport, label string, p func(DemoReport) bool) int {
	n := 0
	for _, d := range ds {
		if d.SourceLabel == label && p(d) {
			n++
		}
	}
	return n
}
func WriteJSON(path string, r Report, pretty bool) error {
	var data []byte
	var err error
	if pretty {
		data, err = json.MarshalIndent(r, "", "  ")
	} else {
		data, err = json.Marshal(r)
	}
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o644)
}
