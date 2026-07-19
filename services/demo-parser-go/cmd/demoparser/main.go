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
	flag.Parse()

	if strings.TrimSpace(*input) == "" {
		exitf("-input is required")
	}
	if strings.ToLower(filepath.Ext(*input)) != ".dem" {
		exitf("input must be a .dem file")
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
