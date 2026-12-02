package model

type Vec3 struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

type PlayerRef struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	TeamID string `json:"teamId"`
	Side   string `json:"side"`
	IsBot  bool   `json:"isBot"`
}

type WeaponState struct {
	Name        string `json:"name"`
	Ammo        int    `json:"ammo"`
	ReserveAmmo int    `json:"reserveAmmo"`
}

// Clock identifies the same observation in the three time coordinates exposed
// by demoinfocs. Tick is the in-game server tick, not the demo frame.
type Clock struct {
	Tick       int   `json:"tick"`
	DemoFrame  int   `json:"demoFrame"`
	DemoTimeMS int64 `json:"demoTimeMs"`
}

type PlayerState struct {
	Clock
	PlayerID       string       `json:"playerId"`
	Position       Vec3         `json:"position"`
	EyePosition    *Vec3        `json:"eyePosition,omitempty"`
	Yaw            float32      `json:"yaw"`
	Pitch          float32      `json:"pitch"`
	Health         int          `json:"health"`
	Armor          int          `json:"armor"`
	Alive          bool         `json:"alive"`
	FlashedMS      int64        `json:"flashedMs"`
	Walking        bool         `json:"walking"`
	Crouching      bool         `json:"crouching"`
	Airborne       bool         `json:"airborne"`
	Scoped         bool         `json:"scoped"`
	Reloading      bool         `json:"reloading"`
	Money          int          `json:"money"`
	EquipmentValue int          `json:"equipmentValue"`
	Weapon         *WeaponState `json:"weapon,omitempty"`
}

// EngineSpottedTransition is a same-tick-normalized transition of Source 2's
// engine spotted/radar spotter set. Confidence describes fidelity to that
// engine fact only; it is not visual-perception confidence.
type EngineSpottedTransition struct {
	Clock
	EventID            string                        `json:"eventId"`
	RoundNumber        int                           `json:"roundNumber"`
	SpottedPlayerID    string                        `json:"spottedPlayerId"`
	PreviousSpotterIDs []string                      `json:"previousSpotterIds"`
	CurrentSpotterIDs  []string                      `json:"currentSpotterIds"`
	AddedSpotterIDs    []string                      `json:"addedSpotterIds"`
	RemovedSpotterIDs  []string                      `json:"removedSpotterIds"`
	RawCallbackCount   int                           `json:"rawCallbackCount"`
	Source             string                        `json:"source"`
	EvidenceKind       string                        `json:"evidenceKind"`
	Confidence         int                           `json:"confidence"`
	UnavailableContext []string                      `json:"unavailableContext"`
	PlayerSnapshots    []EngineSpottedPlayerSnapshot `json:"playerSnapshots,omitempty"`
}

// EngineSpottedPlayerSnapshot captures player geometry at the transition's
// exact parser clock; it does not change the 200 ms PlayerState sampling rate.
type EngineSpottedPlayerSnapshot struct {
	PlayerID    string  `json:"playerId"`
	Position    Vec3    `json:"position"`
	EyePosition *Vec3   `json:"eyePosition,omitempty"`
	Yaw         float32 `json:"yaw"`
	Pitch       float32 `json:"pitch"`
	Alive       bool    `json:"alive"`
	Crouching   bool    `json:"crouching"`
}

type SoundEmissionFact struct {
	EventID string `json:"eventId"`
	Clock
	RoundNumber     int      `json:"roundNumber"`
	EmitterPlayerID string   `json:"emitterPlayerId,omitempty"`
	EmitterTeamID   string   `json:"emitterTeamId,omitempty"`
	Position        *Vec3    `json:"position,omitempty"`
	SoundType       string   `json:"soundType"`
	EngineRadius    *float64 `json:"engineRadius,omitempty"`
	DurationMS      *float64 `json:"durationMs,omitempty"`
	Source          string   `json:"source"`
	SourceEventIDs  []string `json:"sourceEventIds"`
	RadiusSource    string   `json:"radiusSource"`
	TimingPrecision string   `json:"timingPrecision"`
}

type SoundCorrelationDiagnostics struct {
	FootstepCount                 int      `json:"footstepCount"`
	PlayerSoundCount              int      `json:"playerSoundCount"`
	SamePlayerSameTickCount       int      `json:"samePlayerSameTickCount"`
	SamePlayerWithinOneTickCount  int      `json:"samePlayerWithinOneTickCount"`
	SamePlayerWithinTwoTicksCount int      `json:"samePlayerWithinTwoTicksCount"`
	UnmatchedFootstepCount        int      `json:"unmatchedFootstepCount"`
	UnmatchedPlayerSoundCount     int      `json:"unmatchedPlayerSoundCount"`
	CorrelationWindowTicks        int      `json:"correlationWindowTicks"`
	Notes                         []string `json:"notes"`
}

type EliminationEvent struct {
	Clock
	Type         string `json:"type"`
	AttackerID   string `json:"attackerId"`
	VictimID     string `json:"victimId"`
	AssisterID   string `json:"assisterId,omitempty"`
	Position     Vec3   `json:"position"`
	Weapon       string `json:"weapon,omitempty"`
	Headshot     bool   `json:"headshot"`
	Wallbang     bool   `json:"wallbang"`
	ThroughSmoke bool   `json:"throughSmoke"`
	NoScope      bool   `json:"noScope"`
}

type DamageEvent struct {
	Clock
	Type            string `json:"type"`
	AttackerID      string `json:"attackerId,omitempty"`
	VictimID        string `json:"victimId"`
	Amount          int    `json:"amount"`
	ArmorDamage     int    `json:"armorDamage"`
	HealthRemaining int    `json:"healthRemaining"`
	Weapon          string `json:"weapon,omitempty"`
	HitGroup        int    `json:"hitGroup"`
}

type UtilityEvent struct {
	Clock
	Type              string `json:"type"`
	PlayerID          string `json:"playerId,omitempty"`
	ThrowerID         string `json:"throwerId,omitempty"`
	UtilityKind       string `json:"utilityKind"`
	Phase             string `json:"phase"`
	Position          *Vec3  `json:"position,omitempty"`
	ProjectileID      string `json:"projectileId,omitempty"`
	GrenadeEntityID   int    `json:"grenadeEntityId,omitempty"`
	InfernoEntityID   int    `json:"infernoEntityId,omitempty"`
	BounceNumber      int    `json:"bounceNumber,omitempty"`
	CorrelationStatus string `json:"correlationStatus"`
	EventSource       string `json:"eventSource"`
}

type ObjectiveEvent struct {
	Clock
	Type     string `json:"type"`
	Action   string `json:"action"`
	PlayerID string `json:"playerId,omitempty"`
	Site     string `json:"site,omitempty"`
}

type WeaponFireEvent struct {
	Clock
	Type     string `json:"type"`
	PlayerID string `json:"playerId"`
	Weapon   string `json:"weapon"`
}

type FlashEvent struct {
	Clock
	Type              string `json:"type"`
	AttackerID        string `json:"attackerId,omitempty"`
	VictimID          string `json:"victimId"`
	DurationMS        int64  `json:"durationMs"`
	ProjectileID      string `json:"projectileId,omitempty"`
	CorrelationStatus string `json:"correlationStatus"`
}

type RoundData struct {
	Number                   int                         `json:"number"`
	TickRate                 int                         `json:"tickRate"`
	StartTick                int                         `json:"startTick"`
	StartDemoFrame           int                         `json:"startDemoFrame"`
	StartDemoTimeMS          int64                       `json:"startDemoTimeMs"`
	FreezeEndTick            int                         `json:"freezeEndTick"`
	FreezeEndDemoFrame       int                         `json:"freezeEndDemoFrame"`
	FreezeEndDemoTimeMS      int64                       `json:"freezeEndDemoTimeMs"`
	ResultTick               int                         `json:"resultTick"`
	ResultDemoFrame          int                         `json:"resultDemoFrame"`
	ResultDemoTimeMS         int64                       `json:"resultDemoTimeMs"`
	OfficialEndTick          int                         `json:"officialEndTick"`
	OfficialEndDemoFrame     int                         `json:"officialEndDemoFrame"`
	OfficialEndDemoTimeMS    int64                       `json:"officialEndDemoTimeMs"`
	EndTick                  int                         `json:"endTick"`
	Status                   string                      `json:"status"`
	Complete                 bool                        `json:"complete"` // Compatibility: status == official.
	WinnerTeamID             string                      `json:"winnerTeamId"`
	EndReason                int                         `json:"endReason"`
	Players                  []PlayerRef                 `json:"players"`
	States                   []PlayerState               `json:"states"`
	Events                   []any                       `json:"events"`
	EngineSpottedTransitions []EngineSpottedTransition   `json:"engineSpottedTransitions"`
	SoundEmissions           []SoundEmissionFact         `json:"soundEmissions"`
	SoundDiagnostics         SoundCorrelationDiagnostics `json:"soundDiagnostics"`
}

type EngineSpottedCapability struct {
	PlayerSpottersChangedObserved bool   `json:"playerSpottersChangedObserved"`
	TransitionsAvailable          bool   `json:"transitionsAvailable"`
	MultiSpotterObserved          bool   `json:"multiSpotterObserved"`
	EmptySetTransitionsObserved   bool   `json:"emptySetTransitionsObserved"`
	RawCallbackCount              int    `json:"rawCallbackCount"`
	TransitionCount               int    `json:"transitionCount"`
	Source                        string `json:"source"`
	Semantics                     string `json:"semantics"`
}

type MatchCapabilities struct {
	EngineSpotted EngineSpottedCapability `json:"engineSpotted"`
}

type ParseQuality struct {
	ParsedRoundCount                            int      `json:"parsedRoundCount"`
	CompleteRoundCount                          int      `json:"completeRoundCount"`
	IncompleteRoundCount                        int      `json:"incompleteRoundCount"`
	OfficialRoundCount                          int      `json:"officialRoundCount"`
	ResultOnlyRoundCount                        int      `json:"resultOnlyRoundCount"`
	PartialRoundCount                           int      `json:"partialRoundCount"`
	WarmupRoundCountIgnored                     int      `json:"warmupRoundCountIgnored"`
	DuplicateRoundNumbers                       []int    `json:"duplicateRoundNumbers"`
	OutOfRangeEventCount                        int      `json:"outOfRangeEventCount"`
	ParserWarningCount                          int      `json:"parserWarningCount"`
	FinalTotalRoundsPlayed                      int      `json:"finalTotalRoundsPlayed"`
	RoundEndCount                               int      `json:"roundEndCount"`
	RoundEndOfficialCount                       int      `json:"roundEndOfficialCount"`
	LinkedProjectileEventCount                  int      `json:"linkedProjectileEventCount"`
	UnlinkedProjectileEventCount                int      `json:"unlinkedProjectileEventCount"`
	InfernoEntityEventCount                     int      `json:"infernoEntityEventCount"`
	SupplementalFireEventCount                  int      `json:"supplementalFireEventCount"`
	DeduplicatedFireEventCount                  int      `json:"deduplicatedFireEventCount"`
	EngineSpottedTransitionCount                int      `json:"engineSpottedTransitionCount"`
	EngineSpottedSyntheticCount                 int      `json:"engineSpottedSyntheticCount"`
	EngineSpottedReadFailureCount               int      `json:"engineSpottedReadFailureCount"`
	EngineSpottedUnchangedCallbackCount         int      `json:"engineSpottedUnchangedCallbackCount"`
	EngineSpottedSameTickDuplicateCount         int      `json:"engineSpottedSameTickDuplicateCount"`
	EngineSpottedSameTickGroupCount             int      `json:"engineSpottedSameTickGroupCount"`
	EngineSpottedMaxCallbacksInGroup            int      `json:"engineSpottedMaxCallbacksInSingleGroup"`
	EngineSpottedMultipleSpotterTransitionCount int      `json:"engineSpottedMultipleSpotterTransitionCount"`
	EngineSpottedEmptySetTransitionCount        int      `json:"engineSpottedEmptyCurrentSetTransitionCount"`
	EngineSpottedSameTeamSpotterCount           int      `json:"engineSpottedSameTeamSpotterCount"`
	EngineSpottedMissingStablePlayerIDCount     int      `json:"engineSpottedMissingStablePlayerIdCount"`
	EngineSpottedTickRegressionCount            int      `json:"engineSpottedTickRegressionCount"`
	EngineSpottedPendingFlushedRoundEnd         int      `json:"engineSpottedPendingGroupsFlushedAtRoundEnd"`
	EngineSpottedPendingFlushedEOF              int      `json:"engineSpottedPendingGroupsFlushedAtEof"`
	EyePositionStateCount                       int      `json:"eyePositionStateCount"`
	EyePositionUnavailableCount                 int      `json:"eyePositionUnavailableCount"`
	SoundEmissionCount                          int      `json:"soundEmissionCount"`
	Anomalies                                   []string `json:"anomalies"`
}

type MatchData struct {
	SchemaVersion    string            `json:"schemaVersion"`
	ID               string            `json:"id"`
	SourceDemoSHA256 string            `json:"sourceDemoSha256"`
	Game             string            `json:"game"`
	MapID            string            `json:"mapId"`
	MapIDSource      string            `json:"mapIdSource"`
	ParserVersion    string            `json:"parserVersion"`
	SampleIntervalMS int               `json:"sampleIntervalMs"`
	Rounds           []RoundData       `json:"rounds"`
	Warnings         []string          `json:"warnings,omitempty"`
	ParseQuality     ParseQuality      `json:"parseQuality"`
	Capabilities     MatchCapabilities `json:"capabilities"`
}
