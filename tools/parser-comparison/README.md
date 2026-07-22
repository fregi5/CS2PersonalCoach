# Parser comparison diagnostic

This tool uses demoparser2 only as an independent diagnostic. It does not
replace or run inside the production Go parser.

Generate deterministic demoinfocs snapshots first, then compare on exact
ingame tick and SteamID:

```powershell
services\demo-parser-go\demoparser.exe -input demo\match.dem -diagnose-fields -field-sample-ticks 16 -output diagnostics\demoinfocs-fields.json
tools\parser-comparison\.venv\Scripts\python.exe tools\parser-comparison\compare.py --demo demo\match.dem --demoinfocs diagnostics\demoinfocs-fields.json --output diagnostics
```

Use `-field-sample-ticks 1` only with a narrow tick range for per-tick QA.
