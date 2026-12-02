"""Offline canonical-vs-tool checks. No LLM requests and no tactical quality score."""
import argparse
import json
from pathlib import Path
from .bridge import NodeTools
from .artifacts import save_run


def evaluate(match_path, rounds=None):
    match = json.loads(Path(match_path).read_text(encoding="utf-8"))
    tools = NodeTools(match_path)
    selected = match["rounds"] if rounds is None else [r for r in match["rounds"] if r["number"] in rounds]
    if not selected or (rounds is not None and set(rounds) - {r["number"] for r in selected}):
        raise ValueError("Requested rounds are unavailable")
    results = []
    for round_data in selected:
        number = round_data["number"]
        try:
            deaths = sorted(
                [(i, e) for i, e in enumerate(round_data["events"]) if e["type"] == "elimination"],
                key=lambda pair: (pair[1]["tick"], pair[1]["demoFrame"], pair[1]["demoTimeMs"], pair[0]),
            )
            context = tools.invoke("get_round_context", {"roundNumber": number})
            expected_tick = deaths[0][1]["tick"] if deaths else None
            checks = {"firstDeathTick": context["result"].get("firstEliminationTick") == expected_tick}
            args = {"roundNumber": number, "limit": 2}
            if deaths:
                args["deathEventIndex"] = deaths[0][0]
            output = tools.invoke("get_death_context", args)
            payload = output["result"]
            if not deaths:
                checks["noDeath"] = payload["selection"] == "no_matching_death_recorded"
            else:
                death = deaths[0][1]
                lower = max(round_data["startDemoTimeMs"], death["demoTimeMs"] - 3000)
                upper = death["demoTimeMs"] + 2000
                expected = [
                    (i, e) for i, e in enumerate(round_data["events"])
                    if lower <= e["demoTimeMs"] <= upper
                ]
                expected.sort(key=lambda pair: (pair[1]["demoTimeMs"], pair[1]["tick"], pair[1]["demoFrame"], pair[0]))
                collected = []
                offsets = set()
                while True:
                    collected.extend(payload["events"])
                    if not payload["hasMore"]:
                        break
                    offset = payload["nextOffset"]
                    if offset in offsets or len(offsets) >= len(expected):
                        raise ValueError("Pagination did not advance")
                    offsets.add(offset)
                    output = tools.invoke("get_death_context", {**args, "offset": offset, "limit": 100})
                    payload = output["result"]
                checks["windowEvents"] = [(e["sourceIndex"], e["event"]) for e in collected] == expected
                checks["stableIds"] = all(
                    e["evidenceId"] == f'{match["id"]}:round:{number}:canonical-event:{e["sourceIndex"]}'
                    for e in collected
                )
                checks["relativeTimes"] = all(e["relativeDemoTimeMs"] == e["event"]["demoTimeMs"] - death["demoTimeMs"] for e in collected)
            results.append({"roundNumber": number, "status": "passed" if all(checks.values()) else "failed", "checks": checks})
        except Exception as error:
            results.append({"roundNumber": number, "status": "error", "errorType": type(error).__name__})
    return {
        "mode": "offline_tool_contract_checks",
        "matchId": match["id"], "rounds": results,
        "passed": sum(r["status"] == "passed" for r in results), "total": len(results),
        "limitations": ["Not an LLM evaluation, parser ground-truth validation or tactical-quality assessment."],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--match", required=True, type=Path)
    parser.add_argument("--rounds", nargs="+", type=int)
    parser.add_argument("--output-dir", type=Path, default=Path("output/agent-evaluations"))
    args = parser.parse_args()
    result = evaluate(args.match, args.rounds)
    path = save_run(result, args.output_dir, metadata={"matchPath": str(args.match.resolve())})
    print(json.dumps({"artifact": str(path), **result}, ensure_ascii=False, indent=2))
    return 0 if result["passed"] == result["total"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
