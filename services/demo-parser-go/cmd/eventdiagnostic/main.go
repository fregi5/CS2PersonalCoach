package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	"tacticalfpscoach/demoparser/internal/eventdiagnostic"
)

func main() {
	input := flag.String("input", "", "a .dem file or directory containing demos")
	output := flag.String("output", "", "output report JSON path")
	recursive := flag.Bool("recursive", false, "scan input directory recursively")
	sourceLabel := flag.String("source-label", "unknown", "pro_match, official_matchmaking, faceit, public_matchmaking, local_pov, or unknown")
	maxSamples := flag.Int("max-samples", 100, "maximum retained samples per event type and demo")
	pretty := flag.Bool("pretty", false, "indent JSON output")
	includeDebugNames := flag.Bool("include-debug-names", false, "include player names in local-only samples")
	flag.Parse()
	if strings.TrimSpace(*input) == "" || strings.TrimSpace(*output) == "" {
		exitf("-input and -output are required")
	}
	if !validSource(*sourceLabel) {
		exitf("invalid -source-label %q", *sourceLabel)
	}
	if *maxSamples < 0 {
		exitf("-max-samples must be zero or greater")
	}
	fmt.Fprintf(os.Stderr, "diagnosing demos from %s\n", *input)
	report := eventdiagnostic.RunBatch(eventdiagnostic.Options{Input: *input, Recursive: *recursive, SourceLabel: *sourceLabel, MaxSamples: *maxSamples, IncludeDebugNames: *includeDebugNames})
	if err := eventdiagnostic.WriteJSON(*output, report, *pretty); err != nil {
		exitf("write report: %v", err)
	}
	fmt.Fprintf(os.Stderr, "wrote %d demo reports (%d successful, %d failed) to %s\n", report.Summary.DemoCount, report.Summary.ParseSuccessCount, report.Summary.ParseFailureCount, *output)
}

func validSource(value string) bool {
	switch value {
	case "pro_match", "official_matchmaking", "faceit", "public_matchmaking", "local_pov", "unknown":
		return true
	}
	return false
}
func exitf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "error: "+format+"\n", args...)
	os.Exit(1)
}
