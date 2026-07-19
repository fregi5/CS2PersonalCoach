package demoparser

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOptionalRealDemo(t *testing.T) {
	path := os.Getenv("CS2_TEST_DEMO")
	if path == "" {
		t.Skip("CS2_TEST_DEMO is not set")
	}

	match, err := ParseFile(path, Options{SampleIntervalMS: 200})
	if err != nil {
		t.Fatalf("real demo parse failed: %v", err)
	}
	if len(match.Rounds) == 0 {
		t.Fatal("real demo parsed without formal rounds")
	}
	t.Logf("rounds=%d status official=%d result_only=%d partial=%d warnings=%d anomalies=%d",
		len(match.Rounds), match.ParseQuality.OfficialRoundCount,
		match.ParseQuality.ResultOnlyRoundCount, match.ParseQuality.PartialRoundCount,
		len(match.Warnings), len(match.ParseQuality.Anomalies))
}

func TestOptionalTruncatedRealDemos(t *testing.T) {
	path := os.Getenv("CS2_TEST_DEMO")
	if path == "" {
		t.Skip("CS2_TEST_DEMO is not set")
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name string
		size int64
	}{
		{name: "tail_removed", size: maxInt64(1, info.Size()-4096)},
		{name: "seventy_five_percent", size: maxInt64(1, info.Size()*75/100)},
		{name: "twenty_five_percent", size: maxInt64(1, info.Size()*25/100)},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			truncated := filepath.Join(t.TempDir(), test.name+".dem")
			if err := copyPrefix(path, truncated, test.size); err != nil {
				t.Fatal(err)
			}
			match, err := ParseFile(truncated, Options{SampleIntervalMS: 200})
			if err == nil {
				t.Fatal("truncated demo unexpectedly returned no error")
			}
			if !strings.Contains(err.Error(), "parse demo") {
				t.Fatalf("truncated demo returned unreadable error: %v", err)
			}
			t.Logf("error=%v retainedRounds=%d quality=%+v", err, len(match.Rounds), match.ParseQuality)
		})
	}
}

func TestOptionalPOVDemo(t *testing.T) {
	path := os.Getenv("CS2_POV_DEMO")
	if path == "" {
		t.Skip("CS2_POV_DEMO is not set")
	}

	match, err := ParseFile(path, Options{SampleIntervalMS: 200})
	if err != nil {
		t.Fatalf("POV demo returned a parser error (no panic occurred): %v", err)
	}
	missingPlayerIDs := 0
	for _, round := range match.Rounds {
		for _, state := range round.States {
			if state.PlayerID == "" {
				missingPlayerIDs++
			}
		}
	}
	t.Logf("POV report: rounds=%d missingPlayerIDs=%d unlinkedProjectileEvents=%d warnings=%v anomalies=%v",
		len(match.Rounds), missingPlayerIDs, match.ParseQuality.UnlinkedProjectileEventCount,
		match.Warnings, match.ParseQuality.Anomalies)
}

func copyPrefix(source, target string, size int64) error {
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(target)
	if err != nil {
		return err
	}
	defer out.Close()
	if _, err := io.CopyN(out, in, size); err != nil {
		return fmt.Errorf("copy %d-byte demo prefix: %w", size, err)
	}
	return nil
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}
