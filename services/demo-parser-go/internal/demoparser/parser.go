package demoparser

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"math"
	"os"
	"strconv"
	"strings"

	"github.com/golang/geo/r3"
	demoinfocs "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/msg"

	"tacticalfpscoach/demoparser/internal/model"
)

const (
	parserVersion          = "demoinfocs-golang/v5.2.0"
	canonicalSchemaVersion = "tactical-fps-canonical/1.0"
)

type Options struct {
	SampleIntervalMS int
	MapID            string
}

type collector struct {
	parser                 demoinfocs.Parser
	match                  model.MatchData
	current                *model.RoundData
	currentPlayers         map[string]bool
	lastPositions          map[string]model.Vec3
	lastSampleTick         int
	roundEnded             bool
	sampleInterval         int
	lifecycle              *roundLifecycle
	projectileIDsByLibrary map[int64]string
	projectileIDsByEntity  map[int]string
	spotted                *spottedTracker
	spottedReadSuccesses   int
	spottedReadFailures    int
	sound                  *soundTracker
	soundWarningEmitted    bool
}

func ParseFile(path string, options Options) (model.MatchData, error) {
	if options.SampleIntervalMS <= 0 {
		return model.MatchData{}, fmt.Errorf("sample interval must be greater than zero")
	}
	sourceDemoSHA256, err := fileSHA256(path)
	if err != nil {
		return model.MatchData{}, fmt.Errorf("hash demo: %w", err)
	}

	mapID := strings.TrimSpace(options.MapID)
	mapIDSource := "argument"
	if mapID == "" {
		mapID = "unknown"
		mapIDSource = "unknown"
	}

	match := model.MatchData{
		SchemaVersion:    canonicalSchemaVersion,
		ID:               sourceDemoSHA256,
		SourceDemoSHA256: sourceDemoSHA256,
		Game:             "cs2",
		MapID:            mapID,
		MapIDSource:      mapIDSource,
		ParserVersion:    parserVersion,
		SampleIntervalMS: options.SampleIntervalMS,
		Rounds:           []model.RoundData{},
		ParseQuality: model.ParseQuality{
			DuplicateRoundNumbers: []int{},
			Anomalies:             []string{},
		},
		Capabilities: model.MatchCapabilities{EngineSpotted: model.Capability{
			Status: "unavailable", Precision: "per-frame", Source: "demoinfocs:IsSpottedBy",
		}},
	}

	config := demoinfocs.DefaultParserConfig
	config.IgnoreErrBombsiteIndexNotFound = true

	var c *collector
	err = demoinfocs.ParseFileWithConfig(path, config, func(parser demoinfocs.Parser) error {
		c = &collector{
			parser:                 parser,
			match:                  match,
			lastPositions:          make(map[string]model.Vec3),
			sampleInterval:         options.SampleIntervalMS,
			projectileIDsByLibrary: make(map[int64]string),
			projectileIDsByEntity:  make(map[int]string),
		}
		c.lifecycle = newRoundLifecycle(&c.match)
		c.registerHandlers()
		return nil
	})
	if c != nil {
		c.finalizeSoundDiagnostics()
		if c.spotted != nil && c.current != nil {
			c.spotted.closeAll(c.clock(), "demoEnd")
			c.appendSpottedTransitions()
		}
		c.finalizeSpottedCapability()
		c.finalizeFireEvents()
		c.recalculateEventQuality()
		finalRounds := 0
		if c.parser.GameState() != nil {
			finalRounds = c.parser.GameState().TotalRoundsPlayed()
		}
		c.lifecycle.finalize(finalRounds)
		if c.match.MapIDSource == "unknown" {
			c.match.Warnings = append(c.match.Warnings, "map name was not available from the parser and no -map argument was supplied; mapId remains unknown")
		}
		c.match.ParseQuality.ParserWarningCount = len(c.match.Warnings)
		match = c.match
	}
	if err != nil {
		return match, fmt.Errorf("parse demo: %w", err)
	}

	return match, nil
}

func (c *collector) registerHandlers() {
	c.parser.RegisterNetMessageHandler(func(message *msg.CDemoFileHeader) {
		c.setParserMapID(message.GetMapName())
	})
	c.parser.RegisterNetMessageHandler(func(message *msg.CSVCMsg_ServerInfo) {
		c.setParserMapID(message.GetMapName())
	})

	c.parser.RegisterEventHandler(func(events.RoundStart) {
		state := c.parser.GameState()
		c.finalizeSoundDiagnostics()
		if c.spotted != nil && c.current != nil {
			c.spotted.closeAll(c.clock(), "roundEnd")
			c.appendSpottedTransitions()
		}
		if state.IsWarmupPeriod() {
			c.lifecycle.ignoreWarmupRound()
			c.current = nil
			return
		}

		at := c.clock()
		tickRate := int(math.Round(c.parser.TickRate()))
		if tickRate <= 0 {
			tickRate = 64
		}

		c.current = c.lifecycle.start(state.TotalRoundsPlayed()+1, at, tickRate)
		c.currentPlayers = make(map[string]bool)
		c.projectileIDsByLibrary = make(map[int64]string)
		c.projectileIDsByEntity = make(map[int]string)
		c.lastSampleTick = at.Tick - c.sampleTicks(tickRate)
		c.roundEnded = false
		c.spotted = newSpottedTracker()
		c.sound = newSoundTracker(c.current, &c.match.ParseQuality)
	})

	c.parser.RegisterEventHandler(func(events.RoundFreezetimeEnd) {
		if c.current == nil {
			return
		}
		c.lifecycle.freezeEnd(c.clock())
	})

	c.parser.RegisterEventHandler(func(events.FrameDone) {
		if c.current == nil || c.roundEnded {
			return
		}
		state := c.parser.GameState()
		at := c.clock()
		c.scanEngineSpotted(state.Participants().All(), at)
		if at.Tick < c.lastSampleTick+c.sampleTicks(c.current.TickRate) {
			return
		}

		for _, player := range state.Participants().Playing() {
			if !isPlayingSide(player.Team) {
				continue
			}
			c.addPlayerState(player, at)
		}
		c.current.EndTick = at.Tick
		c.lastSampleTick = at.Tick
	})

	c.parser.RegisterEventHandler(func(event events.PlayerHurt) {
		if c.current == nil || event.Player == nil {
			return
		}
		c.ensurePlayer(event.Player)
		c.ensurePlayer(event.Attacker)
		at := c.clock()
		c.addEvent(model.DamageEvent{
			Clock:           at,
			Type:            "damage",
			AttackerID:      playerID(event.Attacker),
			VictimID:        playerID(event.Player),
			Amount:          event.HealthDamageTaken,
			ArmorDamage:     event.ArmorDamageTaken,
			HealthRemaining: event.Health,
			Weapon:          equipmentName(event.Weapon),
			HitGroup:        int(event.HitGroup),
		})
	})

	c.parser.RegisterEventHandler(func(event events.Kill) {
		if c.current == nil || event.Victim == nil {
			return
		}
		c.ensurePlayer(event.Victim)
		c.ensurePlayer(event.Killer)
		c.ensurePlayer(event.Assister)
		at := c.clock()
		if c.spotted != nil {
			c.spotted.closePlayer(at, playerID(event.Victim))
			c.appendSpottedTransitions()
		}
		c.addEvent(model.EliminationEvent{
			Clock:        at,
			Type:         "elimination",
			AttackerID:   playerID(event.Killer),
			VictimID:     playerID(event.Victim),
			AssisterID:   playerID(event.Assister),
			Position:     c.positionOf(event.Victim),
			Weapon:       equipmentName(event.Weapon),
			Headshot:     event.IsHeadshot,
			Wallbang:     event.IsWallBang(),
			ThroughSmoke: event.ThroughSmoke,
			NoScope:      event.NoScope,
		})
	})

	c.parser.RegisterEventHandler(func(event events.WeaponFire) {
		if c.current == nil || event.Shooter == nil {
			return
		}
		c.ensurePlayer(event.Shooter)
		at := c.clock()
		c.addEvent(model.WeaponFireEvent{
			Clock:    at,
			Type:     "weapon_fire",
			PlayerID: playerID(event.Shooter),
			Weapon:   equipmentName(event.Weapon),
		})
		c.addSoundEmission(event.Shooter, "weapon_fire", "weapon_fire_event", at, nil, nil, nil)
	})
	c.parser.RegisterEventHandler(func(event events.Footstep) { c.addFootstep(event.Player) })
	c.parser.RegisterEventHandler(func(event events.PlayerSound) { c.addPlayerSound(event.Player, event.Radius, event.Duration) })
	c.parser.RegisterEventHandler(func(event events.WeaponReload) {
		c.addSoundEmission(event.Player, "weapon_reload", "weapon_reload_event", c.clock(), nil, nil, nil)
	})
	c.parser.RegisterEventHandler(func(event events.ItemDrop) {
		c.addSoundEmission(event.Player, "item_drop", "item_drop_event", c.clock(), nil, nil, nil)
	})

	c.parser.RegisterEventHandler(func(event events.PlayerFlashed) {
		if c.current == nil || event.Player == nil {
			return
		}
		c.ensurePlayer(event.Player)
		c.ensurePlayer(event.Attacker)
		c.addEvent(c.makeFlashEvent(event, c.clock(), event.FlashDuration().Milliseconds()))
	})

	// Trajectory phases describe projectile entity observations only. In
	// particular projectile_destroyed is not an explosion or an accurate blast
	// position; dedicated events below carry activation / expiry semantics.
	c.parser.RegisterEventHandler(func(event events.GrenadeProjectileThrow) {
		c.addProjectileEvent(event.Projectile, "thrown", 0)
	})
	c.parser.RegisterEventHandler(func(event events.GrenadeProjectileBounce) {
		c.addProjectileEvent(event.Projectile, "bounce", event.BounceNr)
	})
	c.parser.RegisterEventHandler(func(event events.GrenadeProjectileDestroy) {
		c.addProjectileEvent(event.Projectile, "projectile_destroyed", 0)
	})

	c.parser.RegisterEventHandler(func(event events.FlashExplode) {
		c.addGrenadeEvent(event.GrenadeEvent, "flash_exploded")
	})
	c.parser.RegisterEventHandler(func(event events.HeExplode) {
		c.addGrenadeEvent(event.GrenadeEvent, "he_exploded")
	})
	c.parser.RegisterEventHandler(func(event events.SmokeStart) {
		c.addGrenadeEvent(event.GrenadeEvent, "smoke_started")
	})
	c.parser.RegisterEventHandler(func(event events.SmokeExpired) {
		c.addGrenadeEvent(event.GrenadeEvent, "smoke_expired")
	})
	c.parser.RegisterEventHandler(func(event events.FireGrenadeStart) {
		c.addSupplementalFireEvent(event.GrenadeEvent, "fire_started")
	})
	c.parser.RegisterEventHandler(func(event events.FireGrenadeExpired) {
		c.addSupplementalFireEvent(event.GrenadeEvent, "fire_expired")
	})
	c.parser.RegisterEventHandler(func(event events.InfernoStart) {
		c.addInfernoEvent(event.Inferno, "fire_started")
	})
	c.parser.RegisterEventHandler(func(event events.InfernoExpired) {
		c.addInfernoEvent(event.Inferno, "fire_expired")
	})

	c.parser.RegisterEventHandler(func(event events.BombPlanted) {
		c.addObjective("bomb_planted", event.Player, string(event.Site))
	})
	c.parser.RegisterEventHandler(func(event events.BombDefused) {
		c.addObjective("bomb_defused", event.Player, string(event.Site))
	})
	c.parser.RegisterEventHandler(func(event events.BombExplode) {
		c.addObjective("bomb_exploded", event.Player, string(event.Site))
	})

	c.parser.RegisterEventHandler(func(event events.RoundEnd) {
		if c.current == nil {
			return
		}
		at := c.clock()
		if c.spotted != nil {
			c.spotted.closeAll(at, "roundEnd")
			c.appendSpottedTransitions()
		}
		c.lifecycle.result(at, teamIDFromState(event.WinnerState, event.Winner), int(event.Reason))
		c.finalizeSoundDiagnostics()
		c.roundEnded = true
	})
	c.parser.RegisterEventHandler(func(events.RoundEndOfficial) {
		if c.current == nil {
			return
		}
		c.lifecycle.officialEnd(c.clock())
	})

	c.parser.RegisterEventHandler(func(event events.ParserWarn) {
		c.match.Warnings = append(c.match.Warnings, event.Message)
	})
}

func (c *collector) sampleTicks(tickRate int) int {
	ticks := int(math.Round(float64(tickRate*c.sampleInterval) / 1000.0))
	if ticks < 1 {
		return 1
	}
	return ticks
}

func (c *collector) addPlayerState(player *common.Player, at model.Clock) {
	c.ensurePlayer(player)
	position := vec3(player.Position())
	c.lastPositions[playerID(player)] = position

	state := model.PlayerState{
		Clock:          at,
		PlayerID:       playerID(player),
		Position:       position,
		Yaw:            player.ViewDirectionX(),
		Pitch:          player.ViewDirectionY(),
		Health:         player.Health(),
		Armor:          player.Armor(),
		Alive:          player.IsAlive(),
		FlashedMS:      player.FlashDurationTimeRemaining().Milliseconds(),
		Reloading:      player.IsReloading,
		Money:          player.Money(),
		EquipmentValue: player.EquipmentValueCurrent(),
	}

	if player.PlayerPawnEntity() != nil {
		state.Walking = player.IsWalking()
		state.Crouching = player.IsDucking()
		state.Airborne = player.IsAirborne()
		state.Scoped = player.IsScoped()
	}
	if weapon := player.ActiveWeapon(); weapon != nil {
		state.Weapon = &model.WeaponState{
			Name:        weapon.String(),
			Ammo:        weapon.AmmoInMagazine(),
			ReserveAmmo: weapon.AmmoReserve(),
		}
	}
	if eyePosition, ok := player.PositionEyes(); ok {
		state.EyePosition = vec3Ptr(eyePosition)
		c.match.ParseQuality.EyePositionStateCount++
	} else {
		c.match.ParseQuality.EyePositionUnavailableCount++
	}
	c.current.States = append(c.current.States, state)
}

func (c *collector) addProjectileEvent(projectile *common.GrenadeProjectile, phase string, bounce int) {
	if c.current == nil || projectile == nil {
		return
	}
	c.ensurePlayer(projectile.Thrower)
	at := c.clock()
	grenadeEntityID := 0
	if projectile.Entity != nil {
		grenadeEntityID = projectile.Entity.ID()
	}
	projectileID := c.projectileIDsByLibrary[projectile.UniqueID()]
	if phase == "thrown" && grenadeEntityID != 0 {
		projectileID = canonicalProjectileID(len(c.match.Rounds), grenadeEntityID, at.Tick)
		c.projectileIDsByLibrary[projectile.UniqueID()] = projectileID
		c.projectileIDsByEntity[grenadeEntityID] = projectileID
	}
	correlationStatus := correlationStatus(projectileID)
	if correlationStatus == "unlinked" {
		c.noteUnlinkedProjectile(phase, at, grenadeEntityID)
	}
	throwerID := playerID(projectile.Thrower)
	c.addEvent(model.UtilityEvent{
		Clock:             at,
		Type:              "utility",
		PlayerID:          throwerID,
		ThrowerID:         throwerID,
		UtilityKind:       equipmentName(projectile.WeaponInstance),
		Phase:             phase,
		Position:          vec3Ptr(projectile.Position()),
		ProjectileID:      projectileID,
		GrenadeEntityID:   grenadeEntityID,
		BounceNumber:      bounce,
		CorrelationStatus: correlationStatus,
		EventSource:       "projectile",
	})
	if phase == "thrown" || phase == "bounce" {
		soundType := "grenade_throw"
		if phase == "bounce" {
			soundType = "grenade_bounce"
		}
		c.addSoundEmission(projectile.Thrower, soundType, "projectile_event", at, vec3Ptr(projectile.Position()), nil, nil)
	}
}

func (c *collector) addGrenadeEvent(event events.GrenadeEvent, phase string) {
	if c.current == nil {
		return
	}
	c.ensurePlayer(event.Thrower)
	utilityKind := equipmentName(event.Grenade)
	if utilityKind == "" {
		utilityKind = event.GrenadeType.String()
	}
	at := c.clock()
	projectileID := c.projectileIDsByEntity[event.GrenadeEntityID]
	status := correlationStatus(projectileID)
	if status == "unlinked" {
		c.noteUnlinkedProjectile(phase, at, event.GrenadeEntityID)
	}
	c.addEvent(model.UtilityEvent{
		Clock:             at,
		Type:              "utility",
		ThrowerID:         playerID(event.Thrower),
		UtilityKind:       utilityKind,
		Phase:             phase,
		Position:          vec3Ptr(event.Position),
		ProjectileID:      projectileID,
		GrenadeEntityID:   event.GrenadeEntityID,
		CorrelationStatus: status,
		EventSource:       "game_event",
	})
	if phase == "flash_exploded" || phase == "he_exploded" || phase == "smoke_started" || phase == "fire_started" {
		c.addSoundEmission(event.Thrower, "grenade_detonation", "grenade_event", at, vec3Ptr(event.Position), nil, nil)
	}
}

func (c *collector) addSupplementalFireEvent(event events.GrenadeEvent, phase string) {
	at := c.clock()
	utilityKind := equipmentName(event.Grenade)
	if utilityKind == "" {
		utilityKind = event.GrenadeType.String()
	}
	projectileID := c.projectileIDsByEntity[event.GrenadeEntityID]
	c.addEvent(model.UtilityEvent{
		Clock:             at,
		Type:              "utility",
		ThrowerID:         playerID(event.Thrower),
		UtilityKind:       utilityKind,
		Phase:             phase,
		Position:          vec3Ptr(event.Position),
		ProjectileID:      projectileID,
		GrenadeEntityID:   event.GrenadeEntityID,
		CorrelationStatus: correlationStatus(projectileID),
		EventSource:       "game_event",
	})
}

func (c *collector) addInfernoEvent(inferno *common.Inferno, phase string) {
	if c.current == nil || inferno == nil {
		return
	}
	at := c.clock()

	var position *model.Vec3
	infernoEntityID := 0
	throwerID := ""
	if inferno.Entity != nil {
		infernoEntityID = inferno.Entity.ID()
		position = vec3Ptr(inferno.Entity.Position())
		thrower := inferno.Thrower()
		c.ensurePlayer(thrower)
		throwerID = playerID(thrower)
	} else {
		c.lifecycle.anomaly(fmt.Sprintf("%s at tick %d has no inferno entity; position unavailable", phase, at.Tick))
	}
	c.lifecycle.anomaly("one or more inferno entity events could not be linked to a grenade projectile")
	c.addEvent(model.UtilityEvent{
		Clock:             at,
		Type:              "utility",
		ThrowerID:         throwerID,
		UtilityKind:       "Incendiary Grenade",
		Phase:             phase,
		Position:          position,
		InfernoEntityID:   infernoEntityID,
		CorrelationStatus: "unlinked",
		EventSource:       "inferno_entity",
	})
}

func (c *collector) addObjective(action string, player *common.Player, site string) {
	if c.current == nil {
		return
	}
	c.ensurePlayer(player)
	at := c.clock()
	c.addEvent(model.ObjectiveEvent{
		Clock:    at,
		Type:     "objective",
		Action:   action,
		PlayerID: playerID(player),
		Site:     site,
	})
	c.addSoundEmission(player, "bomb_action", "bomb_event", at, nil, nil, nil)
}

func (c *collector) addEvent(event any) {
	if c.current == nil {
		return
	}
	if tick, ok := eventTick(event); ok {
		c.lifecycle.noteEvent(tick)
	}
	c.current.Events = append(c.current.Events, event)
}

func (c *collector) setParserMapID(mapID string) {
	mapID = strings.TrimSpace(mapID)
	if mapID == "" || c.match.MapIDSource == "argument" {
		return
	}
	c.match.MapID = mapID
	c.match.MapIDSource = "parser"
}

func (c *collector) ensurePlayer(player *common.Player) {
	if c.current == nil || player == nil {
		return
	}
	id := playerID(player)
	if c.currentPlayers[id] {
		return
	}
	c.currentPlayers[id] = true
	c.current.Players = append(c.current.Players, model.PlayerRef{
		ID:     id,
		Name:   player.Name,
		TeamID: playerTeamID(player),
		Side:   sideName(player.Team),
		IsBot:  player.IsBot,
	})
}

func (c *collector) clock() model.Clock {
	return model.Clock{
		Tick:       c.parser.GameState().IngameTick(),
		DemoFrame:  c.parser.CurrentFrame(),
		DemoTimeMS: c.parser.CurrentTime().Milliseconds(),
	}
}

func (c *collector) positionOf(player *common.Player) model.Vec3 {
	if player == nil {
		return model.Vec3{}
	}
	if player.PlayerPawnEntity() != nil {
		position := vec3(player.Position())
		c.lastPositions[playerID(player)] = position
		return position
	}
	return c.lastPositions[playerID(player)]
}

func playerID(player *common.Player) string {
	if player == nil {
		return ""
	}
	if player.SteamID64 != 0 {
		return strconv.FormatUint(player.SteamID64, 10)
	}
	return fmt.Sprintf("bot:%d", player.EntityID)
}

func playerTeamID(player *common.Player) string {
	if player == nil {
		return ""
	}
	if player.TeamState != nil && player.TeamState.ID() != 0 {
		return strconv.Itoa(player.TeamState.ID())
	}
	return sideName(player.Team)
}

func teamIDFromState(state *common.TeamState, side common.Team) string {
	if state != nil && state.ID() != 0 {
		return strconv.Itoa(state.ID())
	}
	return sideName(side)
}

func sideName(team common.Team) string {
	switch team {
	case common.TeamTerrorists:
		return "T"
	case common.TeamCounterTerrorists:
		return "CT"
	default:
		return ""
	}
}

func isPlayingSide(team common.Team) bool {
	return team == common.TeamTerrorists || team == common.TeamCounterTerrorists
}

func equipmentName(equipment *common.Equipment) string {
	if equipment == nil {
		return ""
	}
	return equipment.String()
}

func vec3(vector r3.Vector) model.Vec3 {
	return model.Vec3{X: vector.X, Y: vector.Y, Z: vector.Z}
}

func vec3Ptr(vector r3.Vector) *model.Vec3 {
	position := vec3(vector)
	return &position
}

func (c *collector) makeFlashEvent(event events.PlayerFlashed, at model.Clock, durationMS int64) model.FlashEvent {
	flash := model.FlashEvent{
		Clock:             at,
		Type:              "flash",
		AttackerID:        playerID(event.Attacker),
		VictimID:          playerID(event.Player),
		DurationMS:        durationMS,
		CorrelationStatus: "unlinked",
	}
	if event.Projectile != nil {
		flash.ProjectileID = c.projectileIDsByLibrary[event.Projectile.UniqueID()]
		flash.CorrelationStatus = correlationStatus(flash.ProjectileID)
	}
	if flash.CorrelationStatus == "unlinked" {
		c.noteUnlinkedProjectile("flash", at, 0)
	}
	return flash
}

func (c *collector) noteUnlinkedProjectile(phase string, at model.Clock, entityID int) {
	c.lifecycle.anomaly(fmt.Sprintf("%s at tick %d frame %d could not be linked to a canonical projectile ID (entity %d)", phase, at.Tick, at.DemoFrame, entityID))
}

func canonicalProjectileID(roundSequence, entityID, throwTick int) string {
	return fmt.Sprintf("grenade:r%02d:e%d:t%d", roundSequence, entityID, throwTick)
}

func correlationStatus(projectileID string) string {
	if projectileID == "" {
		return "unlinked"
	}
	return "linked"
}

func (c *collector) finalizeFireEvents() {
	for roundIndex := range c.match.Rounds {
		round := &c.match.Rounds[roundIndex]
		primaryCounts := make(map[string]int)
		for _, raw := range round.Events {
			event, ok := raw.(model.UtilityEvent)
			if ok && event.EventSource == "inferno_entity" && isFirePhase(event.Phase) {
				primaryCounts[event.Phase]++
			}
		}

		filtered := round.Events[:0]
		for _, raw := range round.Events {
			event, ok := raw.(model.UtilityEvent)
			if ok && event.EventSource == "game_event" && isFirePhase(event.Phase) && primaryCounts[event.Phase] > 0 {
				primaryCounts[event.Phase]--
				c.match.ParseQuality.DeduplicatedFireEventCount++
				continue
			}
			filtered = append(filtered, raw)
		}
		round.Events = filtered
	}
}

func (c *collector) recalculateEventQuality() {
	c.match.ParseQuality.LinkedProjectileEventCount = 0
	c.match.ParseQuality.UnlinkedProjectileEventCount = 0
	c.match.ParseQuality.InfernoEntityEventCount = 0
	c.match.ParseQuality.SupplementalFireEventCount = 0
	for _, round := range c.match.Rounds {
		for _, raw := range round.Events {
			switch event := raw.(type) {
			case model.UtilityEvent:
				c.incrementCorrelation(event.CorrelationStatus)
				if event.EventSource == "inferno_entity" {
					c.match.ParseQuality.InfernoEntityEventCount++
				}
				if event.EventSource == "game_event" && isFirePhase(event.Phase) {
					c.match.ParseQuality.SupplementalFireEventCount++
					if event.CorrelationStatus == "unlinked" {
						c.lifecycle.anomaly("one or more supplemental fire game events could not be linked to a grenade projectile")
					}
				}
			case model.FlashEvent:
				c.incrementCorrelation(event.CorrelationStatus)
			}
		}
	}
}

func (c *collector) incrementCorrelation(status string) {
	if status == "linked" {
		c.match.ParseQuality.LinkedProjectileEventCount++
	} else if status == "unlinked" {
		c.match.ParseQuality.UnlinkedProjectileEventCount++
	}
}

func isFirePhase(phase string) bool {
	return phase == "fire_started" || phase == "fire_expired"
}

func fileSHA256(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()

	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}
