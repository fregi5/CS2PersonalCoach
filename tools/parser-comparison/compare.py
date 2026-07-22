from __future__ import annotations

import argparse
import csv
import json
import math
from collections import Counter
from pathlib import Path
from typing import Any

from demoparser2 import DemoParser

PROPS = ["spotted", "approximate_spotted_by", "flash_duration", "flash_max_alpha", "X", "Y", "Z", "yaw", "pitch", "entity_id", "team_num"]


def json_value(value: Any) -> Any:
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, (list, tuple)):
        return [json_value(item) for item in value]
    if isinstance(value, float) and math.isnan(value):
        return None
    return value


def type_name(value: Any) -> str:
    return type(json_value(value)).__name__


def close(left: Any, right: Any, tolerance: float = 1e-5) -> bool:
    if left is None or right is None:
        return left is right
    return abs(float(left) - float(right)) <= tolerance


def main() -> None:
    parser = argparse.ArgumentParser(description="Cross-check demoinfocs field snapshots with demoparser2.")
    parser.add_argument("--demo", required=True)
    parser.add_argument("--demoinfocs", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)
    go_document = json.loads(Path(args.demoinfocs).read_text(encoding="utf-8"))
    raw_go_rows = sorted(go_document["rows"], key=lambda row: (row["tick"], row["demoFrame"], row["playerId"]))
    # Some Demo frames repeat an ingame tick. Exact-tick comparison needs one
    # deterministic snapshot per player, so retain the last Demo frame at that
    # tick and report how many earlier snapshots were collapsed.
    go_by_key = {(int(row["tick"]), str(row["playerId"])): row for row in raw_go_rows}
    go_rows = sorted(go_by_key.values(), key=lambda row: (row["tick"], row["playerId"]))
    ticks = sorted({int(row["tick"]) for row in go_rows})

    demo_parser = DemoParser(args.demo)
    updated_fields = demo_parser.list_updated_fields()
    frame = demo_parser.parse_ticks(PROPS, ticks=ticks)
    frame = frame.sort_values(["tick", "steamid"], kind="stable")

    runtime_types = {column: sorted({type_name(value) for value in frame[column].dropna().head(1000)}) for column in frame.columns}
    approximate_samples = [json_value(value) for value in frame["approximate_spotted_by"] if len(value) > 0][:10]
    dp_rows = [{column: json_value(value) for column, value in row.items()} for row in frame.to_dict(orient="records")]
    (output / "demoparser2-fields.json").write_text(json.dumps({"parserVersion":"0.41.4","runtimeTypes":runtime_types,"approximateSpottedBySamples":approximate_samples,"rows":dp_rows}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    dp_index = {(int(row["tick"]), str(int(row["steamid"]))): row for row in dp_rows if int(row["steamid"]) != 0}
    dp_by_tick: dict[int, list[dict[str, Any]]] = {}
    for row in dp_rows:
        dp_by_tick.setdefault(int(row["tick"]), []).append(row)
    by_tick: dict[int, list[dict[str, Any]]] = {}
    for row in go_rows:
        by_tick.setdefault(int(row["tick"]), []).append(row)

    comparisons: list[dict[str, Any]] = []
    anomalies: list[dict[str, Any]] = []
    counts = Counter()
    alpha_values: list[float] = []
    duration_values: list[float] = []
    spotted_true_mask_zero = 0
    mask_nonzero_spotted_false = 0
    multiple_spotter_rows = 0
    same_team_spotter_edges = 0
    duration_zero_alpha_nonzero = 0

    for go in go_rows:
        tick, player_id = int(go["tick"]), str(go["playerId"])
        dp = dp_index.get((tick, player_id))
        if dp is None:
            counts["missingDemoparser2Rows"] += 1
            continue
        mask0, mask1 = int(go.get("mask0", 0)), int(go.get("mask1", 0))
        decoded: list[int] = []
        for observer in by_tick[tick]:
            entity_id = int(observer["entityId"])
            bit = entity_id - 1
            if bit < 0 or bit >= 64:
                continue
            present = bool(mask0 & (1 << bit)) if bit < 32 else bool(mask1 & (1 << (bit - 32)))
            if present:
                decoded.append(int(observer["playerId"]))
        known_bits = {int(observer["entityId"]) - 1 for observer in by_tick[tick] if 1 <= int(observer["entityId"]) <= 64}
        set_bits = {bit for bit in range(64) if (mask0 & (1 << bit) if bit < 32 else mask1 & (1 << (bit - 32)))}
        mask_comparable = set_bits.issubset(known_bits)
        decoded.sort()
        raw_approximate = dp["approximate_spotted_by"] or []
        approximate = sorted(int(value) for value in raw_approximate)
        if bool(go["spotted"]) and mask0 == 0 and mask1 == 0:
            spotted_true_mask_zero += 1
        if (mask0 != 0 or mask1 != 0) and not bool(go["spotted"]):
            mask_nonzero_spotted_false += 1
        if len(approximate) > 1:
            multiple_spotter_rows += 1
        for observer_id in approximate:
            observer_row = dp_index.get((tick, str(observer_id)))
            if observer_row is not None and observer_row.get("team_num") == dp.get("team_num"):
                same_team_spotter_edges += 1
        if float(go.get("flashDuration") or 0) == 0 and float(go.get("flashMaxAlpha") or 0) != 0:
            duration_zero_alpha_nonzero += 1
        spotted_equal = bool(go["spotted"]) == bool(dp["spotted"])
        mask_equal = decoded == approximate if mask_comparable else None
        duration_equal = close(go.get("flashDuration"), dp.get("flash_duration"))
        alpha_equal = close(go.get("flashMaxAlpha"), dp.get("flash_max_alpha"))
        counts["comparedRows"] += 1
        counts["spottedMatches"] += spotted_equal
        counts["maskComparableRows"] += mask_comparable
        counts["maskMatches"] += mask_equal is True
        counts["flashDurationMatches"] += duration_equal
        counts["flashMaxAlphaMatches"] += alpha_equal
        if go.get("flashMaxAlpha") is not None:
            alpha_values.append(float(go["flashMaxAlpha"]))
        if go.get("flashDuration") is not None:
            duration_values.append(float(go["flashDuration"]))
        row = {
            "tick": tick, "playerId": player_id,
            "demoinfocsSpotted": go.get("spotted"), "demoparser2Spotted": dp.get("spotted"),
            "demoinfocsMask0": mask0, "demoinfocsMask1": mask1,
            "demoinfocsMaskDecodedSteamIds": decoded,
            "demoparser2ApproximateSpottedByRaw": raw_approximate,
            "demoinfocsFlashDuration": go.get("flashDuration"), "demoparser2FlashDuration": dp.get("flash_duration"),
            "demoinfocsFlashMaxAlpha": go.get("flashMaxAlpha"), "demoparser2FlashMaxAlpha": dp.get("flash_max_alpha"),
            "spottedEqual": spotted_equal, "maskEqual": mask_equal,
            "flashDurationEqual": duration_equal, "flashMaxAlphaEqual": alpha_equal,
        }
        comparisons.append(row)
        if not all((spotted_equal, mask_equal is not False, duration_equal, alpha_equal)):
            anomalies.append(row)

    total = counts["comparedRows"]
    rate = lambda key: (counts[key] / total if total else None)
    summary = {
        "versions": {"demoinfocs":"5.2.0","demoparser2":"0.41.4"},
        "alignment": {"rule":"exact ingame tick + SteamID only; no nearest-neighbor matching; last Demo frame wins for repeated ingame ticks","requestedTickCount":len(ticks),"demoinfocsRawRows":len(raw_go_rows),"demoinfocsRows":len(go_rows),"collapsedRepeatedTickPlayerRows":len(raw_go_rows)-len(go_rows),"demoparser2Rows":len(dp_rows),"comparedRows":total,"missingDemoparser2Rows":counts["missingDemoparser2Rows"]},
        "demoinfocsPropertyPaths": go_document["propertyPaths"],
        "demoinfocsPawnProperties": go_document["pawnProperties"],
        "demoparser2RuntimeTypes": runtime_types,
        "demoparser2ApproximateSpottedBySamples": approximate_samples,
        "agreement": {"spotted":rate("spottedMatches"),"mask":(counts["maskMatches"]/counts["maskComparableRows"] if counts["maskComparableRows"] else None),"maskComparableRows":counts["maskComparableRows"],"maskUnverifiableRows":total-counts["maskComparableRows"],"flashDuration":rate("flashDurationMatches"),"flashMaxAlpha":rate("flashMaxAlphaMatches")},
        "ranges": {"flashDuration":{"min":min(duration_values,default=None),"max":max(duration_values,default=None)},"flashMaxAlpha":{"min":min(alpha_values,default=None),"max":max(alpha_values,default=None)}},
        "semantics": {"spottedTrueWithZeroMaskRows":spotted_true_mask_zero,"nonzeroMaskWithSpottedFalseRows":mask_nonzero_spotted_false,"multipleSpotterRows":multiple_spotter_rows,"sameTeamSpotterEdges":same_team_spotter_edges,"durationZeroWithNonzeroMaxAlphaRows":duration_zero_alpha_nonzero},
        "anomalyCount":len(anomalies),
        "anomalies":anomalies,
    }
    (output / "comparison.json").write_text(json.dumps(summary, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with (output / "comparison.csv").open("w", encoding="utf-8-sig", newline="") as handle:
        writer=csv.DictWriter(handle,fieldnames=list(comparisons[0]) if comparisons else ["tick","playerId"]);writer.writeheader()
        for row in comparisons:
            encoded=dict(row);encoded["demoinfocsMaskDecodedSteamIds"]=json.dumps(encoded["demoinfocsMaskDecodedSteamIds"]);encoded["demoparser2ApproximateSpottedByRaw"]=json.dumps(encoded["demoparser2ApproximateSpottedByRaw"]);writer.writerow(encoded)
    percentages={key:("n/a" if value is None else f"{value:.6%}") for key,value in summary["agreement"].items() if key in {"spotted","mask","flashDuration","flashMaxAlpha"}}
    markdown=f"""# Parser field comparison\n\n- demoinfocs: 5.2.0\n- demoparser2: 0.41.4\n- Alignment: exact ingame tick + SteamID; no nearest-neighbor matching\n- Compared rows: {total}\n- spotted agreement: {percentages['spotted']}\n- mask agreement: {percentages['mask']} ({summary['agreement']['maskComparableRows']} comparable, {summary['agreement']['maskUnverifiableRows']} unavailable identity mappings)\n- flash_duration agreement: {percentages['flashDuration']}\n- flash_max_alpha agreement: {percentages['flashMaxAlpha']}\n- flash_max_alpha range: {summary['ranges']['flashMaxAlpha']['min']} .. {summary['ranges']['flashMaxAlpha']['max']}\n- spotted=true with zero mask: {spotted_true_mask_zero}\n- non-zero mask with spotted=false: {mask_nonzero_spotted_false}\n- multi-spotter rows: {multiple_spotter_rows}\n- same-team spotter edges: {same_team_spotter_edges}\n- duration=0 with non-zero max alpha: {duration_zero_alpha_nonzero}\n- Anomalies: {len(anomalies)}\n\nThese are parser-to-parser checks, not client visual verification. `flash_max_alpha` is a raw peak candidate, not current opacity or a full-white/half-white label.\n"""
    (output / "summary.md").write_text(markdown,encoding="utf-8")


if __name__ == "__main__":
    main()
