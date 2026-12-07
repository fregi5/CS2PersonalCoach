"""Live first-action evaluation; no demo contents sent and no match tools executed."""
import argparse
import json
from pathlib import Path
from .artifacts import save_run
from .bridge import NodeTools, ROOT
from .deepseek import DeepSeekModel
from .investigation import PLAN_TOOL, plan
from .runtime import SYSTEM_PROMPT, PROMPT_VERSION, parse_arguments

CASES = [
    {"id": "default_explicit", "question": "第8回合T方的开局默认展开有什么问题？", "intent": "default_setup", "round": 8, "clarify": False},
    {"id": "default_missing_round", "question": "我们的默认有啥问题？", "intent": "default_setup", "round": None, "clarify": True},
    {"id": "default_paraphrase", "question": "帮我复盘第3回合双方开局分散拿信息、控图这段默认阶段。", "intent": "default_setup", "round": 3, "clarify": False},
    {"id": "round_comeback", "question": "第12回合CT方5打3最后输了，帮我查优势是怎么丢的。", "intent": "advantage_loss", "round": 12, "clarify": False},
    {"id": "ambiguous_comeback", "question": "这波为啥被翻盘？", "intent": "advantage_loss", "round": None, "clarify": True},
    {"id": "match_comeback", "question": "我们整场从10比2领先打到输了，整体问题是什么？", "intent": "other", "round": None, "clarify": None},
    {"id": "unknown_identity", "question": "第8回合我在默认阶段为什么死了？", "intent": "default_setup", "round": 8, "clarify": True},
    {"id": "ambiguous_wording", "question": "第8回合翻盘是不是因为没有形成步枪？这里步枪是我自己的说法。", "intent": "advantage_loss", "round": 8, "clarify": True},
    {"id": "simple_fact", "question": "第1回合首次击杀的Tick是多少？", "tool": "get_round_context", "round": 1},
    {"id": "default_setting", "question": "默认设置下第2回合首杀Tick是多少？", "tool": "get_round_context", "round": 2},
]


def score(case, response):
    calls = response.get("toolCalls", [])
    issues = []
    if len(calls) != 1:
        return {"passed": False, "issues": ["Expected one first action; no premature match-query batch"], "manualReview": True}
    call = calls[0]
    expected = case.get("tool", "plan_investigation")
    if call.get("name") != expected:
        return {"passed": False, "issues": [f"Expected {expected}"], "manualReview": True}
    try:
        args = parse_arguments(call["arguments"])
        if expected == "plan_investigation":
            plan(args)  # Validate but score the model's original fields, not runtime defaults.
            if args["intent"] != case["intent"]:
                issues.append("Intent mismatch")
            if args["playerId"] is not None:
                issues.append("Invented player identity")
            if case["clarify"] is not None and bool(args["clarification"]) != case["clarify"]:
                issues.append("Clarification mismatch")
        if args.get("roundNumber") != case["round"]:
            issues.append("Round scope mismatch")
    except (KeyError, TypeError, ValueError):
        issues.append("Invalid arguments")
    return {"passed": not issues, "issues": issues, "manualReview": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list", action="store_true", help="List cases without API calls")
    parser.add_argument("--case", action="append", choices=[c["id"] for c in CASES])
    parser.add_argument("--model")
    parser.add_argument("--output-dir", type=Path, default=Path("output/intent-evaluations"))
    args = parser.parse_args()
    cases = [c for c in CASES if not args.case or c["id"] in args.case]
    if args.list:
        print(json.dumps(cases, ensure_ascii=False, indent=2))
        return 0
    try:
        model = DeepSeekModel(model=args.model)
        definitions = NodeTools(ROOT / "test/fixtures/parsed-match.json").definitions() + [PLAN_TOOL]
    except (ValueError, RuntimeError, OSError) as error:
        print(str(error))
        return 2
    results = []
    for case in cases:
        try:
            response = model.complete(messages=[{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": case["question"]}], tools=definitions)
            result = {"case": case, "response": response, **score(case, response)}
        except Exception:
            result = {"case": case, "passed": False, "issues": ["Provider call failed"], "manualReview": True}
        results.append(result)
        print(f"{case['id']}: {'passed' if result['passed'] else 'failed'}", flush=True)
        # Save after every call so an interrupted batch retains completed results.
        artifact = save_run({"suiteVersion": "intent-first-action-v1", "promptVersion": PROMPT_VERSION,
            "model": model.model, "calls": model.calls, "results": results,
            "limitations": ["First-action checks only, not end-to-end tactical evaluation.", "Manually review objectives, clarification relevance, alternative valid interpretations and unsupported claims."]}, args.output_dir)
    print(f"Passed {sum(r['passed'] for r in results)}/{len(results)}; artifact: {artifact}")
    return 0 if all(r["passed"] for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
