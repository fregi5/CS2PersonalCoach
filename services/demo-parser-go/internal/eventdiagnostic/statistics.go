package eventdiagnostic

import (
	"fmt"
	"sort"
	"strconv"
)

func DiffSets(previous, current map[string]bool) (added, removed, unchanged []string) {
	added, removed, unchanged = []string{}, []string{}, []string{}
	for id := range current {
		if previous[id] {
			unchanged = append(unchanged, id)
		} else {
			added = append(added, id)
		}
	}
	for id := range previous {
		if !current[id] {
			removed = append(removed, id)
		}
	}
	sort.Strings(added)
	sort.Strings(removed)
	sort.Strings(unchanged)
	return
}

func Correlate(footsteps, sounds []EventPoint) CorrelationStatistics {
	if len(sounds) == 0 {
		return CorrelationStatistics{PlayerSoundObserved: false, Reason: "no_player_sound_callbacks", UnmatchedFootstepCount: len(footsteps), TickDifferenceHistogram: map[string]int{}}
	}
	if len(footsteps) == 0 {
		return CorrelationStatistics{PlayerSoundObserved: true, Reason: "no_footstep_callbacks", PlayerSoundWithoutNearbyFootstepCount: len(sounds), TickDifferenceHistogram: map[string]int{}}
	}
	r := CorrelationStatistics{Available: true, PlayerSoundObserved: true, TickDifferenceHistogram: map[string]int{}}
	nearSound := make([]bool, len(sounds))
	for _, f := range footsteps {
		best, found := 1<<30, false
		for i, s := range sounds {
			if f.Round != s.Round || f.PlayerID == "" || f.PlayerID != s.PlayerID {
				continue
			}
			d := s.Tick - f.Tick
			ad := d
			if ad < 0 {
				ad = -ad
			}
			if ad <= 8 {
				nearSound[i] = true
			}
			if ad < best {
				best = ad
				found = true
			}
		}
		if !found || best > 8 {
			r.UnmatchedFootstepCount++
			continue
		}
		r.TickDifferenceHistogram[strconv.Itoa(best)]++
		if best == 0 {
			r.ExactSameTickCount++
		}
		if best <= 1 {
			r.Within1TickCount++
		}
		if best <= 2 {
			r.Within2TicksCount++
		}
		if best <= 4 {
			r.Within4TicksCount++
		}
		if best <= 8 {
			r.Within8TicksCount++
		}
	}
	for _, matched := range nearSound {
		if !matched {
			r.PlayerSoundWithoutNearbyFootstepCount++
		}
	}
	return r
}

func numericStats(values []float64) *NumericStatistics {
	if len(values) == 0 {
		return nil
	}
	min, max, sum := values[0], values[0], 0.0
	freq := map[string]int{}
	for _, v := range values {
		if v < min {
			min = v
		}
		if v > max {
			max = v
		}
		sum += v
		freq[fmt.Sprintf("%g", v)]++
	}
	return &NumericStatistics{Min: min, Max: max, Average: sum / float64(len(values)), Frequencies: freq}
}
