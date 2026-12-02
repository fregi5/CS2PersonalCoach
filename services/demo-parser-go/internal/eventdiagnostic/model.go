package eventdiagnostic

type Config struct {
	SourceLabel        string `json:"sourceLabel"`
	MaxSamplesPerEvent int    `json:"maxSamplesPerEvent"`
	IncludeDebugNames  bool   `json:"includeDebugNames"`
}

type Position struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

type PlayerSample struct {
	Tick        int       `json:"tick"`
	RoundNumber int       `json:"roundNumber"`
	PlayerID    string    `json:"playerId,omitempty"`
	PlayerName  string    `json:"playerName,omitempty"`
	Team        string    `json:"team,omitempty"`
	Position    *Position `json:"position,omitempty"`
	Alive       bool      `json:"alive"`
	Connected   bool      `json:"connected"`
	Warmup      bool      `json:"warmup"`
}

type PlayerSoundSample struct {
	PlayerSample
	Radius               int    `json:"radius"`
	DurationNanoseconds  int64  `json:"durationNanoseconds"`
	DurationMilliseconds int64  `json:"durationMilliseconds"`
	Duration             string `json:"duration"`
}

type SpotterPosition struct {
	PlayerID         string    `json:"playerId"`
	Position         *Position `json:"position,omitempty"`
	TeamRelationship string    `json:"teamRelationship"`
}
type SpotterChangeSample struct {
	EventID               string            `json:"eventId"`
	CallbackSequence      int               `json:"callbackSequence"`
	Tick                  int               `json:"tick"`
	RoundNumber           int               `json:"roundNumber"`
	SpottedPlayerID       string            `json:"spottedPlayerId,omitempty"`
	CurrentSpotterIDs     []string          `json:"currentSpotterIds"`
	AddedSpotterIDs       []string          `json:"addedSpotterIds"`
	RemovedSpotterIDs     []string          `json:"removedSpotterIds"`
	UnchangedSpotterIDs   []string          `json:"unchangedSpotterIds"`
	CurrentSpotterCount   int               `json:"currentSpotterCount"`
	SpottedPlayerPosition *Position         `json:"spottedPlayerPosition,omitempty"`
	SpotterPositions      []SpotterPosition `json:"spotterPositions"`
	HasSameTeamSpotter    bool              `json:"hasSameTeamSpotter"`
	HasMultipleSpotters   bool              `json:"hasMultipleSpotters"`
	Warmup                bool              `json:"warmup"`
}

type NumericStatistics struct {
	Min         float64        `json:"min"`
	Max         float64        `json:"max"`
	Average     float64        `json:"average"`
	Frequencies map[string]int `json:"frequencies"`
}
type PlayerSoundStatistics struct {
	Available                    bool               `json:"available"`
	Radius                       *NumericStatistics `json:"radius"`
	DurationMilliseconds         *NumericStatistics `json:"durationMilliseconds"`
	RadiusNonPositiveCount       int                `json:"radiusNonPositiveCount"`
	DurationNonPositiveCount     int                `json:"durationNonPositiveCount"`
	NilPlayerCount               int                `json:"nilPlayerCount"`
	InvalidPositionCount         int                `json:"invalidPositionCount"`
	DuplicateSameTickPlayerCount int                `json:"duplicateSameTickPlayerCount"`
	ByRound                      map[string]int     `json:"byRound"`
	ByPlayer                     map[string]int     `json:"byPlayer"`
}
type CorrelationStatistics struct {
	Available                             bool           `json:"available"`
	PlayerSoundObserved                   bool           `json:"playerSoundObserved"`
	Reason                                string         `json:"reason,omitempty"`
	ExactSameTickCount                    int            `json:"exactSameTickCount"`
	Within1TickCount                      int            `json:"within1TickCount"`
	Within2TicksCount                     int            `json:"within2TicksCount"`
	Within4TicksCount                     int            `json:"within4TicksCount"`
	Within8TicksCount                     int            `json:"within8TicksCount"`
	UnmatchedFootstepCount                int            `json:"unmatchedFootstepCount"`
	PlayerSoundWithoutNearbyFootstepCount int            `json:"playerSoundWithoutNearbyFootstepCount"`
	TickDifferenceHistogram               map[string]int `json:"tickDifferenceHistogram"`
}
type SpotterStatistics struct {
	RawCallbackCount             int `json:"rawCallbackCount"`
	EmptyCurrentSetCount         int `json:"emptyCurrentSetCount"`
	UnchangedCallbackCount       int `json:"unchangedCallbackCount"`
	MultipleSpottersCount        int `json:"multipleSpottersCount"`
	SameTeamSpotterCount         int `json:"sameTeamSpotterCount"`
	DuplicateSameTickPlayerCount int `json:"duplicateSameTickPlayerCount"`
}
type Counts struct {
	RoundStart            int `json:"roundStart"`
	RoundEnd              int `json:"roundEnd"`
	Footstep              int `json:"footstep"`
	PlayerSound           int `json:"playerSound"`
	PlayerSpottersChanged int `json:"playerSpottersChanged"`
	SpottedAdded          int `json:"spottedAdded"`
	SpottedRemoved        int `json:"spottedRemoved"`
	NilPlayer             int `json:"nilPlayer"`
	InvalidPosition       int `json:"invalidPosition"`
	WarmupEvents          int `json:"warmupEvents"`
	FormalRoundEvents     int `json:"formalRoundEvents"`
	OutsideRoundEvents    int `json:"outsideRoundEvents"`
	MissingStablePlayerID int `json:"missingStablePlayerId"`
	TickRegression        int `json:"tickRegression"`
}
type EventCapabilities struct {
	FootstepObserved              bool `json:"footstepObserved"`
	PlayerSoundObserved           bool `json:"playerSoundObserved"`
	PlayerSpottersChangedObserved bool `json:"playerSpottersChangedObserved"`
}
type Samples struct {
	Footsteps      []PlayerSample        `json:"footsteps"`
	PlayerSounds   []PlayerSoundSample   `json:"playerSounds"`
	SpotterChanges []SpotterChangeSample `json:"spotterChanges"`
}
type TickRange struct {
	First int `json:"first"`
	Last  int `json:"last"`
}
type FrameRange struct {
	First int `json:"first"`
	Last  int `json:"last"`
}
type DemoReport struct {
	DemoID                         string                `json:"demoId"`
	FileName                       string                `json:"fileName"`
	SourceLabel                    string                `json:"sourceLabel"`
	FileSizeBytes                  int64                 `json:"fileSizeBytes"`
	ParseSuccess                   bool                  `json:"parseSuccess"`
	ParseDurationMS                int64                 `json:"parseDurationMs"`
	ParsedTickRange                *TickRange            `json:"parsedTickRange,omitempty"`
	ParsedFrameRange               *FrameRange           `json:"parsedFrameRange,omitempty"`
	ParserWarnings                 []string              `json:"parserWarnings"`
	PanicRecovered                 string                `json:"panicRecovered,omitempty"`
	TruncatedOrIncomplete          bool                  `json:"truncatedOrIncomplete"`
	EventCapabilities              EventCapabilities     `json:"eventCapabilities"`
	Counts                         Counts                `json:"counts"`
	PlayerSoundStatistics          PlayerSoundStatistics `json:"playerSoundStatistics"`
	FootstepPlayerSoundCorrelation CorrelationStatistics `json:"footstepPlayerSoundCorrelation"`
	SpotterStatistics              SpotterStatistics     `json:"spotterStatistics"`
	Samples                        Samples               `json:"samples"`
	Warnings                       []string              `json:"warnings"`
	Errors                         []string              `json:"errors"`
}
type Summary struct {
	DemoCount                      int `json:"demoCount"`
	ParseSuccessCount              int `json:"parseSuccessCount"`
	ParseFailureCount              int `json:"parseFailureCount"`
	DemosWithFootstep              int `json:"demosWithFootstep"`
	DemosWithPlayerSound           int `json:"demosWithPlayerSound"`
	DemosWithPlayerSpottersChanged int `json:"demosWithPlayerSpottersChanged"`
	TotalFootsteps                 int `json:"totalFootsteps"`
	TotalPlayerSounds              int `json:"totalPlayerSounds"`
	TotalPlayerSpottersChanged     int `json:"totalPlayerSpottersChanged"`
}
type SourceSummary struct {
	SourceLabel                    string  `json:"sourceLabel"`
	DemoCount                      int     `json:"demoCount"`
	ParseSuccessCount              int     `json:"parseSuccessCount"`
	FootstepCount                  int     `json:"footstepCount"`
	PlayerSoundCount               int     `json:"playerSoundCount"`
	PlayerSpottersChangedCount     int     `json:"playerSpottersChangedCount"`
	PlayerSoundDemoRatio           float64 `json:"playerSoundDemoRatio"`
	PlayerSpottersChangedDemoRatio float64 `json:"playerSpottersChangedDemoRatio"`
	AverageEventsPerRound          float64 `json:"averageEventsPerRound"`
}
type Conclusions struct {
	PlayerSoundSupport           string   `json:"playerSoundSupport"`
	PlayerSpottersChangedSupport string   `json:"playerSpottersChangedSupport"`
	Notes                        []string `json:"notes"`
}
type Report struct {
	SchemaVersion     string          `json:"schemaVersion"`
	DemoinfocsVersion string          `json:"demoinfocsVersion"`
	GeneratedAt       string          `json:"generatedAt"`
	Configuration     Config          `json:"configuration"`
	Summary           Summary         `json:"summary"`
	Sources           []SourceSummary `json:"sources"`
	Demos             []DemoReport    `json:"demos"`
	Conclusions       Conclusions     `json:"conclusions"`
}

type EventPoint struct {
	Tick     int
	Round    int
	PlayerID string
}
