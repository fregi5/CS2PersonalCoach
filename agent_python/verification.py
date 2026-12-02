"""Reference integrity only: does NOT establish factual entailment or tactical validity."""
import json
import re


def verify_references(answer, messages):
    available = set()
    for message in messages:
        if message.get("role") != "tool":
            continue
        try:
            output = json.loads(message["content"])
        except (ValueError, TypeError, KeyError):
            continue
        if not isinstance(output, dict) or output.get("status") not in ("success", "insufficient_data"):
            continue
        evidence = output.get("evidence", [])
        if not isinstance(evidence, list):
            continue
        for item in evidence:
            if isinstance(item, dict) and isinstance(item.get("id"), str):
                available.add(item["id"])
    # Contract: complete IDs inside individual backticks. Other formats remain unchecked.
    citations = [value for value in re.findall(r"`([^`\n]+)`", answer) if "round:" in value]
    invalid = sorted(set(citations) - available)
    issues = [{"code": "UNKNOWN_OR_ABBREVIATED_REFERENCE", "reference": value} for value in invalid]
    if available and not citations:
        issues.append({"code": "MISSING_EXACT_REFERENCE"})
    return {
        "status": "failed" if issues else "passed" if citations else "not_checked",
        "scope": "backtick_evidence_id_integrity_only",
        "citedEvidenceIds": sorted(set(citations)),
        "issues": issues,
        "limitations": [
            "Does not verify claim-to-evidence entailment, temporal wording, or tactical correctness.",
            "Only individual backtick citations containing round: are checked.",
        ],
    }
