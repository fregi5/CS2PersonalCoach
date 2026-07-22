package demoparser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func diagnosticSample(tick, frame int, trigger, observer, target string, spotted bool) SpottedDiagnosticSample {
	return SpottedDiagnosticSample{IngameTick: tick, DemoFrame: frame, DemoTimeMS: int64(frame * 15), Trigger: trigger, ObserverID: observer, TargetID: target, RawMask0: 4, RawMask1: 8, Spotted: spotted}
}

func TestSpottedDiagnosticRecordsRawMaskChangeAndTriggers(t *testing.T) {
	r := newSpottedDiagnosticRecorder(SpottedDiagnosticOptions{})
	for _, trigger := range []string{diagnosticPropertyUpdate, diagnosticPlayerSpottersChanged, diagnosticFrameDone, diagnosticCanonicalTransition} {
		r.record(diagnosticSample(10, 5, trigger, "observer", "target", true))
	}
	got := r.result()
	if len(got.Samples) != 4 {
		t.Fatalf("samples = %d", len(got.Samples))
	}
	for i, trigger := range []string{diagnosticPropertyUpdate, diagnosticPlayerSpottersChanged, diagnosticFrameDone, diagnosticCanonicalTransition} {
		if got.Samples[i].Trigger != trigger {
			t.Fatalf("sample %d trigger = %q", i, got.Samples[i].Trigger)
		}
	}
	if len(got.Comparisons) != 1 || got.Comparisons[0].FrameDoneTickDelta == nil || *got.Comparisons[0].FrameDoneTickDelta != 0 {
		t.Fatalf("comparison = %#v", got.Comparisons)
	}
}

func TestSpottedDiagnosticFiltersTickAndPair(t *testing.T) {
	r := newSpottedDiagnosticRecorder(SpottedDiagnosticOptions{ObserverID: "o1", TargetID: "t1", TickFrom: 10, TickTo: 20})
	for _, sample := range []SpottedDiagnosticSample{
		diagnosticSample(9, 1, diagnosticPropertyUpdate, "o1", "t1", true),
		diagnosticSample(10, 2, diagnosticPropertyUpdate, "o2", "t1", true),
		diagnosticSample(11, 3, diagnosticPropertyUpdate, "o1", "t2", true),
		diagnosticSample(12, 4, diagnosticPropertyUpdate, "o1", "t1", true),
		diagnosticSample(21, 5, diagnosticPropertyUpdate, "o1", "t1", false),
	} {
		r.record(sample)
	}
	if got := r.result().Samples; len(got) != 1 || got[0].IngameTick != 12 {
		t.Fatalf("filtered samples = %#v", got)
	}
}

func TestSpottedDiagnosticKeepsMultipleSpottersSeparateAndStable(t *testing.T) {
	r := newSpottedDiagnosticRecorder(SpottedDiagnosticOptions{})
	r.record(diagnosticSample(20, 4, diagnosticFrameDone, "o2", "target", true))
	r.record(diagnosticSample(20, 4, diagnosticFrameDone, "o1", "target", false))
	got := r.result().Samples
	if got[0].ObserverID != "o1" || got[1].ObserverID != "o2" || got[0].Spotted == got[1].Spotted {
		t.Fatalf("samples = %#v", got)
	}
}

func TestSpottedDiagnosticCSVAndJSONAgree(t *testing.T) {
	result := SpottedDiagnostic{Samples: []SpottedDiagnosticSample{diagnosticSample(10, 5, diagnosticPropertyUpdate, "o,1", "target", true)}}
	dir := t.TempDir()
	jsonPath := filepath.Join(dir, "out.json")
	csvPath := filepath.Join(dir, "out.csv")
	if err := WriteSpottedDiagnosticJSON(jsonPath, result, false); err != nil {
		t.Fatal(err)
	}
	if err := WriteSpottedDiagnosticCSV(csvPath, result); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(jsonPath)
	if err != nil {
		t.Fatal(err)
	}
	var decoded SpottedDiagnostic
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
	csvData, err := os.ReadFile(csvPath)
	if err != nil {
		t.Fatal(err)
	}
	if !decoded.Samples[0].Spotted || !strings.Contains(string(csvData), ",true\n") || !strings.Contains(string(csvData), "\"o,1\"") {
		t.Fatalf("json=%s csv=%s", data, csvData)
	}
}

func TestSpottedDiagnosticDetectsTransientMissedByFrameDone(t *testing.T) {
	samples := []SpottedDiagnosticSample{
		diagnosticSample(100, 50, diagnosticPropertyUpdate, "o", "t", true),
		diagnosticSample(101, 50, diagnosticPropertyUpdate, "o", "t", false),
		diagnosticSample(101, 50, diagnosticFrameDone, "o", "t", false),
	}
	comparisons := compareDiagnosticSamples(samples)
	if len(comparisons) != 2 || !comparisons[0].MissedByFrameDone || comparisons[1].MissedByFrameDone {
		t.Fatalf("comparisons=%#v", comparisons)
	}
}

func TestSpottedDiagnosticDoesNotMutateCanonicalParserPath(t *testing.T) {
	path := os.Getenv("CS2_TEST_DEMO")
	if path == "" {
		t.Skip("CS2_TEST_DEMO not set")
	}
	before, err := ParseFile(path, Options{SampleIntervalMS: 200})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := DiagnoseSpottedFile(path, SpottedDiagnosticOptions{TickFrom: 1, TickTo: 1}); err != nil {
		t.Fatal(err)
	}
	after, err := ParseFile(path, Options{SampleIntervalMS: 200})
	if err != nil {
		t.Fatal(err)
	}
	if before.SchemaVersion != after.SchemaVersion || len(before.Rounds) != len(after.Rounds) {
		t.Fatal("diagnostic changed normal parser output")
	}
}
