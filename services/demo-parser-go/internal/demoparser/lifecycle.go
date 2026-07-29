package demoparser

import (
	"fmt"

	"tacticalfpscoach/demoparser/internal/model"
)

// roundLifecycle records observed parser events without inventing or merging rounds.
// Complete is retained as a compatibility field and is true only for official
// rounds. result_only rounds still have a known winner and end reason.
type roundLifecycle struct {
	match        *model.MatchData
	current      *model.RoundData
	seenNumbers  map[int]bool
	resultSeen   bool
	officialSeen bool
	orderValid   bool
	finalized    bool
}

func newRoundLifecycle(match *model.MatchData) *roundLifecycle {
	return &roundLifecycle{match: match, seenNumbers: make(map[int]bool)}
}

func (l *roundLifecycle) ignoreWarmupRound() {
	if l.current != nil && !l.officialSeen {
		l.anomaly(fmt.Sprintf("round %d was interrupted by a warmup RoundStart; possible restart", l.current.Number))
		l.finishCurrent()
	}
	l.match.ParseQuality.WarmupRoundCountIgnored++
	l.current = nil
	l.resultSeen = false
	l.officialSeen = false
}

func (l *roundLifecycle) start(number int, at model.Clock, tickRate int) *model.RoundData {
	if l.current != nil && !l.officialSeen {
		l.anomaly(fmt.Sprintf("round %d was superseded by RoundStart at tick %d before RoundEndOfficial; possible restart", l.current.Number, at.Tick))
		l.finishCurrent()
	}
	if l.seenNumbers[number] {
		if !containsInt(l.match.ParseQuality.DuplicateRoundNumbers, number) {
			l.match.ParseQuality.DuplicateRoundNumbers = append(l.match.ParseQuality.DuplicateRoundNumbers, number)
		}
		l.anomaly(fmt.Sprintf("duplicate round number %d observed at tick %d; possible restart", number, at.Tick))
	}
	l.seenNumbers[number] = true
	l.match.Rounds = append(l.match.Rounds, model.RoundData{
		Number:                   number,
		TickRate:                 tickRate,
		StartTick:                at.Tick,
		StartDemoFrame:           at.DemoFrame,
		StartDemoTimeMS:          at.DemoTimeMS,
		EndTick:                  at.Tick,
		Status:                   "partial",
		Players:                  []model.PlayerRef{},
		States:                   []model.PlayerState{},
		Events:                   []any{},
		EngineSpottedTransitions: []model.EngineSpottedTransition{},
		SoundEmissions:           []model.SoundEmissionFact{},
		SoundDiagnostics:         model.SoundCorrelationDiagnostics{CorrelationWindowTicks: 2, Notes: []string{"Footstep/PlayerSound correlation is diagnostic and not assumed one-to-one."}},
	})
	l.current = &l.match.Rounds[len(l.match.Rounds)-1]
	l.resultSeen = false
	l.officialSeen = false
	l.orderValid = true
	return l.current
}

func (l *roundLifecycle) freezeEnd(at model.Clock) {
	if l.current == nil {
		l.anomaly(fmt.Sprintf("RoundFreezetimeEnd at tick %d has no active formal round", at.Tick))
		return
	}
	if at.Tick < l.current.StartTick {
		l.orderError(fmt.Sprintf("round %d freezeEndTick %d precedes startTick %d", l.current.Number, at.Tick, l.current.StartTick))
	}
	if l.current.FreezeEndTick != 0 {
		l.anomaly(fmt.Sprintf("round %d has duplicate RoundFreezetimeEnd at tick %d", l.current.Number, at.Tick))
		return
	}
	l.current.FreezeEndTick = at.Tick
	l.current.FreezeEndDemoFrame = at.DemoFrame
	l.current.FreezeEndDemoTimeMS = at.DemoTimeMS
}

func (l *roundLifecycle) result(at model.Clock, winnerTeamID string, endReason int) {
	l.match.ParseQuality.RoundEndCount++
	if l.current == nil {
		l.anomaly(fmt.Sprintf("RoundEnd at tick %d has no active formal round", at.Tick))
		return
	}
	if at.Tick < l.current.StartTick || (l.current.FreezeEndTick != 0 && at.Tick < l.current.FreezeEndTick) {
		l.orderError(fmt.Sprintf("round %d resultTick %d is out of lifecycle order", l.current.Number, at.Tick))
	}
	if l.resultSeen {
		l.anomaly(fmt.Sprintf("round %d has duplicate RoundEnd at tick %d", l.current.Number, at.Tick))
		return
	}
	l.current.ResultTick = at.Tick
	l.current.ResultDemoFrame = at.DemoFrame
	l.current.ResultDemoTimeMS = at.DemoTimeMS
	l.current.EndTick = at.Tick
	l.current.WinnerTeamID = winnerTeamID
	l.current.EndReason = endReason
	l.resultSeen = true
	l.finishCurrent()
}

func (l *roundLifecycle) officialEnd(at model.Clock) {
	l.match.ParseQuality.RoundEndOfficialCount++
	if l.current == nil {
		l.anomaly(fmt.Sprintf("RoundEndOfficial at tick %d has no active formal round", at.Tick))
		return
	}
	if at.Tick < l.current.StartTick || (l.resultSeen && at.Tick < l.current.ResultTick) {
		l.orderError(fmt.Sprintf("round %d officialEndTick %d is out of lifecycle order", l.current.Number, at.Tick))
	}
	if l.officialSeen {
		l.anomaly(fmt.Sprintf("round %d has duplicate RoundEndOfficial at tick %d", l.current.Number, at.Tick))
		return
	}
	l.current.OfficialEndTick = at.Tick
	l.current.OfficialEndDemoFrame = at.DemoFrame
	l.current.OfficialEndDemoTimeMS = at.DemoTimeMS
	l.current.EndTick = at.Tick
	l.officialSeen = true
	l.finishCurrent()
}

func (l *roundLifecycle) noteEvent(tick int) {
	if l.current == nil {
		return
	}
	if tick < l.current.StartTick || (l.current.OfficialEndTick != 0 && tick > l.current.OfficialEndTick) {
		l.anomaly(fmt.Sprintf("round %d contains event tick %d outside [%d,%d]", l.current.Number, tick, l.current.StartTick, l.current.OfficialEndTick))
	}
	if tick > l.current.EndTick {
		l.current.EndTick = tick
	}
}

func (l *roundLifecycle) finalize(finalTotalRoundsPlayed int) {
	if l.finalized {
		return
	}
	if l.current != nil && !l.current.Complete {
		l.finishCurrent()
	}
	for i := range l.match.Rounds {
		round := &l.match.Rounds[i]
		if round.FreezeEndTick == 0 {
			l.anomaly(fmt.Sprintf("round %d has no RoundFreezetimeEnd", round.Number))
		}
		if round.ResultTick == 0 {
			l.anomaly(fmt.Sprintf("round %d has no RoundEnd", round.Number))
		}
		for _, event := range round.Events {
			tick, ok := eventTick(event)
			if !ok || tick < round.StartTick || (round.OfficialEndTick != 0 && tick > round.OfficialEndTick) {
				l.match.ParseQuality.OutOfRangeEventCount++
			}
		}
	}
	l.match.ParseQuality.ParsedRoundCount = len(l.match.Rounds)
	l.match.ParseQuality.OfficialRoundCount = 0
	l.match.ParseQuality.ResultOnlyRoundCount = 0
	l.match.ParseQuality.PartialRoundCount = 0
	for i := range l.match.Rounds {
		switch l.match.Rounds[i].Status {
		case "official":
			l.match.ParseQuality.OfficialRoundCount++
		case "result_only":
			l.match.ParseQuality.ResultOnlyRoundCount++
		default:
			l.match.ParseQuality.PartialRoundCount++
		}
	}
	l.match.ParseQuality.CompleteRoundCount = l.match.ParseQuality.OfficialRoundCount
	l.match.ParseQuality.IncompleteRoundCount = l.match.ParseQuality.ResultOnlyRoundCount + l.match.ParseQuality.PartialRoundCount
	l.match.ParseQuality.FinalTotalRoundsPlayed = finalTotalRoundsPlayed
	l.finalized = true
}

func (l *roundLifecycle) finishCurrent() {
	if l.current == nil {
		return
	}
	switch {
	case l.resultSeen && l.officialSeen:
		l.current.Status = "official"
	case l.resultSeen:
		l.current.Status = "result_only"
	default:
		l.current.Status = "partial"
	}
	l.current.Complete = l.current.Status == "official"
}

func (l *roundLifecycle) orderError(message string) {
	l.orderValid = false
	l.anomaly(message)
}

func (l *roundLifecycle) anomaly(message string) {
	for _, existing := range l.match.ParseQuality.Anomalies {
		if existing == message {
			return
		}
	}
	l.match.ParseQuality.Anomalies = append(l.match.ParseQuality.Anomalies, message)
}

func containsInt(values []int, target int) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func eventTick(event any) (int, bool) {
	switch event := event.(type) {
	case model.EliminationEvent:
		return event.Tick, true
	case model.DamageEvent:
		return event.Tick, true
	case model.UtilityEvent:
		return event.Tick, true
	case model.ObjectiveEvent:
		return event.Tick, true
	case model.WeaponFireEvent:
		return event.Tick, true
	case model.FlashEvent:
		return event.Tick, true
	default:
		return 0, false
	}
}
