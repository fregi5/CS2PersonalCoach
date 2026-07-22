package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"tacticalfpscoach/demoparser/internal/demoparser"
)

func main() {
	input := flag.String("input", "", "path to a CS2 .dem file")
	output := flag.String("output", "", "output JSON path")
	mapID := flag.String("map", "", "map id, for example de_mirage")
	sampleMS := flag.Int("sample-ms", 200, "player-state sample interval in milliseconds")
	pretty := flag.Bool("pretty", false, "indent JSON output")
	diagnoseSpotted := flag.Bool("diagnose-spotted", false, "run the standalone spotted timing diagnostic")
	diagnoseFields := flag.Bool("diagnose-fields", false, "export raw spotted and flash pawn fields on every FrameDone")
	fieldSampleTicks := flag.Int("field-sample-ticks", 16, "tick interval for field diagnostics; use 1 for a narrow per-tick window")
	observer := flag.String("observer", "", "optional observer player ID filter for spotted diagnostic")
	target := flag.String("target", "", "optional target player ID filter for spotted diagnostic")
	tickFrom := flag.Int("tick-from", 0, "first ingame tick included in spotted diagnostic")
	tickTo := flag.Int("tick-to", 0, "last ingame tick included in spotted diagnostic")
	csvOutput := flag.String("diagnostic-csv", "", "spotted diagnostic CSV path (defaults beside JSON)")
	flag.Parse()

	if strings.TrimSpace(*input) == "" {
		exitf("-input is required")
	}
	if strings.ToLower(filepath.Ext(*input)) != ".dem" {
		exitf("input must be a .dem file")
	}
	if *diagnoseSpotted {
		result, err := demoparser.DiagnoseSpottedFile(*input, demoparser.SpottedDiagnosticOptions{ObserverID: strings.TrimSpace(*observer), TargetID: strings.TrimSpace(*target), TickFrom: *tickFrom, TickTo: *tickTo})
		if err != nil {
			exitf("%v", err)
		}
		outputPath := strings.TrimSpace(*output)
		if outputPath == "" {
			outputPath = strings.TrimSuffix(*input, filepath.Ext(*input)) + ".spotted-diagnostic.json"
		}
		if err := demoparser.WriteSpottedDiagnosticJSON(outputPath, result, *pretty); err != nil {
			exitf("write diagnostic JSON: %v", err)
		}
		csvPath := strings.TrimSpace(*csvOutput)
		if csvPath == "" {
			csvPath = strings.TrimSuffix(outputPath, filepath.Ext(outputPath)) + ".csv"
		}
		if err := demoparser.WriteSpottedDiagnosticCSV(csvPath, result); err != nil {
			exitf("write diagnostic CSV: %v", err)
		}
		fmt.Printf("wrote %d spotted timing samples to %s and %s\n", len(result.Samples), outputPath, csvPath)
		return
	}
	if *diagnoseFields {
		result, err := demoparser.DiagnoseFieldsFile(*input, demoparser.FieldDiagnosticOptions{TickFrom: *tickFrom, TickTo: *tickTo, SampleTicks: *fieldSampleTicks})
		if err != nil {
			exitf("%v", err)
		}
		outputPath := strings.TrimSpace(*output)
		if outputPath == "" {
			outputPath = strings.TrimSuffix(*input, filepath.Ext(*input)) + ".fields.json"
		}
		var data []byte
		if *pretty {
			data, err = json.MarshalIndent(result, "", "  ")
		} else {
			data, err = json.Marshal(result)
		}
		if err != nil {
			exitf("encode field diagnostic: %v", err)
		}
		if err = os.WriteFile(outputPath, data, 0o644); err != nil {
			exitf("write field diagnostic: %v", err)
		}
		fmt.Printf("wrote %d field diagnostic rows to %s\n", len(result.Rows), outputPath)
		return
	}

	outputPath := strings.TrimSpace(*output)
	if outputPath == "" {
		outputPath = strings.TrimSuffix(*input, filepath.Ext(*input)) + ".json"
	}

	match, err := demoparser.ParseFile(*input, demoparser.Options{
		SampleIntervalMS: *sampleMS,
		MapID:            *mapID,
	})
	if err != nil {
		exitf("%v", err)
	}

	var data []byte
	if *pretty {
		data, err = json.MarshalIndent(match, "", "  ")
	} else {
		data, err = json.Marshal(match)
	}
	if err != nil {
		exitf("encode JSON: %v", err)
	}
	if err := os.WriteFile(outputPath, data, 0o644); err != nil {
		exitf("write output: %v", err)
	}

	fmt.Printf("parsed %d rounds to %s\n", len(match.Rounds), outputPath)
}

func exitf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "error: "+format+"\n", args...)
	os.Exit(1)
}
