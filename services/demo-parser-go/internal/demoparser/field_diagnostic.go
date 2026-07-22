package demoparser

import (
	"fmt"
	"sort"
	"strings"

	demoinfocs "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	st "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/sendtables"
)

var fieldDiagnosticCandidates = map[string][]string{
	"spotted": {
		"m_bSpotted",
		"m_entitySpottedState.m_bSpotted",
	},
	"mask0": {
		"m_bSpottedByMask.0000",
		"m_entitySpottedState.m_bSpottedByMask.0000",
	},
	"mask1": {
		"m_bSpottedByMask.0001",
		"m_entitySpottedState.m_bSpottedByMask.0001",
	},
	"flashDuration": {"m_flFlashDuration"},
	"flashMaxAlpha": {"m_flFlashMaxAlpha"},
}

type propertyValueReader interface {
	PropertyValue(name string) (st.PropertyValue, bool)
}

type FieldDiagnosticOptions struct {
	TickFrom    int
	TickTo      int
	SampleTicks int
}

type FieldDiagnosticRow struct {
	Tick          int      `json:"tick"`
	DemoFrame     int      `json:"demoFrame"`
	DemoTimeMS    int64    `json:"demoTimeMs"`
	PlayerID      string   `json:"playerId"`
	PlayerName    string   `json:"playerName"`
	EntityID      int      `json:"entityId"`
	Spotted       *bool    `json:"spotted,omitempty"`
	Mask0         *uint64  `json:"mask0,omitempty"`
	Mask1         *uint64  `json:"mask1,omitempty"`
	FlashDuration *float64 `json:"flashDuration,omitempty"`
	FlashMaxAlpha *float64 `json:"flashMaxAlpha,omitempty"`
	X             float64  `json:"x"`
	Y             float64  `json:"y"`
	Z             float64  `json:"z"`
	Yaw           float32  `json:"yaw"`
	Pitch         float32  `json:"pitch"`
}

type FieldDiagnostic struct {
	ParserVersion  string                     `json:"parserVersion"`
	TickRange      SpottedDiagnosticTickRange `json:"tickRange"`
	PropertyPaths  map[string]string          `json:"propertyPaths"`
	Unavailable    map[string][]string        `json:"unavailableCandidates"`
	PawnProperties []string                   `json:"pawnProperties"`
	Rows           []FieldDiagnosticRow       `json:"rows"`
}

func safeProperty(reader propertyValueReader, candidates []string) (st.PropertyValue, string, bool) {
	if reader == nil {
		return st.PropertyValue{}, "", false
	}
	for _, path := range candidates {
		if value, ok := reader.PropertyValue(path); ok {
			return value, path, true
		}
	}
	return st.PropertyValue{}, "", false
}

func boolProperty(reader propertyValueReader, candidates []string) (value *bool, path string) {
	defer func() {
		if recover() != nil {
			value, path = nil, ""
		}
	}()
	v, path, ok := safeProperty(reader, candidates)
	if !ok {
		return nil, ""
	}
	result := v.BoolVal()
	return &result, path
}

func uintProperty(reader propertyValueReader, candidates []string) (value *uint64, path string) {
	defer func() {
		if recover() != nil {
			value, path = nil, ""
		}
	}()
	v, path, ok := safeProperty(reader, candidates)
	if !ok {
		return nil, ""
	}
	result := v.UInt64()
	return &result, path
}

func floatProperty(reader propertyValueReader, candidates []string) (value *float64, path string) {
	defer func() {
		if recover() != nil {
			value, path = nil, ""
		}
	}()
	v, path, ok := safeProperty(reader, candidates)
	if !ok {
		return nil, ""
	}
	result := float64(v.Float())
	return &result, path
}

func DiagnoseFieldsFile(path string, options FieldDiagnosticOptions) (FieldDiagnostic, error) {
	if options.SampleTicks <= 0 {
		options.SampleTicks = 16
	}
	result := FieldDiagnostic{ParserVersion: parserVersion, TickRange: SpottedDiagnosticTickRange{From: options.TickFrom, To: options.TickTo}, PropertyPaths: make(map[string]string), Unavailable: make(map[string][]string), Rows: []FieldDiagnosticRow{}}
	inventory := make(map[string]bool)
	var handlerErr error
	err := demoinfocs.ParseFile(path, func(p demoinfocs.Parser) error {
		p.RegisterEventHandler(func(events.FrameDone) {
			if handlerErr != nil {
				return
			}
			defer func() {
				if recovered := recover(); recovered != nil {
					handlerErr = fmt.Errorf("field diagnostic FrameDone: %v", recovered)
				}
			}()
			tick := p.GameState().IngameTick()
			if (options.TickFrom > 0 && tick < options.TickFrom) || (options.TickTo > 0 && tick > options.TickTo) {
				return
			}
			if tick%options.SampleTicks != 0 {
				return
			}
			players := p.GameState().Participants().Playing()
			sort.SliceStable(players, func(i, j int) bool { return playerID(players[i]) < playerID(players[j]) })
			for _, player := range players {
				if player == nil || !player.IsConnected || !isPlayingSide(player.Team) || player.PlayerPawnEntity() == nil {
					continue
				}
				pawn := player.PlayerPawnEntity()
				for _, prop := range pawn.Properties() {
					name := prop.Name()
					lower := strings.ToLower(name)
					if strings.Contains(lower, "spotted") || strings.Contains(lower, "flash") {
						inventory[name] = true
					}
				}
				spotted, spottedPath := boolProperty(pawn, fieldDiagnosticCandidates["spotted"])
				mask0, mask0Path := uintProperty(pawn, fieldDiagnosticCandidates["mask0"])
				mask1, mask1Path := uintProperty(pawn, fieldDiagnosticCandidates["mask1"])
				duration, durationPath := floatProperty(pawn, fieldDiagnosticCandidates["flashDuration"])
				alpha, alphaPath := floatProperty(pawn, fieldDiagnosticCandidates["flashMaxAlpha"])
				for key, value := range map[string]string{"engineSpotted": spottedPath, "engineSpottedByMask0": mask0Path, "engineSpottedByMask1": mask1Path, "flashDuration": durationPath, "flashMaxAlpha": alphaPath} {
					if value != "" && result.PropertyPaths[key] == "" {
						result.PropertyPaths[key] = value
					}
				}
				pos := player.Position()
				result.Rows = append(result.Rows, FieldDiagnosticRow{Tick: tick, DemoFrame: p.CurrentFrame(), DemoTimeMS: p.CurrentTime().Milliseconds(), PlayerID: playerID(player), PlayerName: player.Name, EntityID: player.EntityID, Spotted: spotted, Mask0: mask0, Mask1: mask1, FlashDuration: duration, FlashMaxAlpha: alpha, X: pos.X, Y: pos.Y, Z: pos.Z, Yaw: player.ViewDirectionX(), Pitch: player.ViewDirectionY()})
			}
		})
		return nil
	})
	if handlerErr != nil {
		return result, handlerErr
	}
	if err != nil {
		return result, fmt.Errorf("parse demo field diagnostic: %w", err)
	}
	for name := range inventory {
		result.PawnProperties = append(result.PawnProperties, name)
	}
	sort.Strings(result.PawnProperties)
	for key, candidates := range fieldDiagnosticCandidates {
		lookup := key
		if key == "mask0" {
			lookup = "engineSpottedByMask0"
		} else if key == "mask1" {
			lookup = "engineSpottedByMask1"
		} else if key == "spotted" {
			lookup = "engineSpotted"
		}
		if result.PropertyPaths[lookup] == "" {
			result.Unavailable[lookup] = candidates
		}
	}
	return result, nil
}
