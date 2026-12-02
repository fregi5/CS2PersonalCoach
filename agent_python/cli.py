"""Live API entry point. Only question and returned tool evidence go to DeepSeek."""
import argparse
import json
import sys
from pathlib import Path
from .bridge import NodeTools
from .deepseek import DeepSeekModel
from .runtime import run_agent
from .artifacts import save_run


def main():
    parser = argparse.ArgumentParser(description="Run the CS2 agent using the DeepSeek API.")
    parser.add_argument("--match", required=True, type=Path, help="Local canonical JSON file")
    parser.add_argument("--question", required=True)
    parser.add_argument("--model", help="Defaults to DEEPSEEK_MODEL or deepseek-flash")
    parser.add_argument("--timeout", type=float, default=60)
    parser.add_argument("--max-model-calls", type=int, default=8)
    parser.add_argument("--max-tool-calls", type=int, default=12)
    parser.add_argument("--output-dir", type=Path, default=Path("output/agent-runs"))
    args = parser.parse_args()
    try:
        if not args.match.is_file():
            raise ValueError("Match JSON file does not exist.")
        model = DeepSeekModel(model=args.model, timeout=args.timeout)
        result = run_agent(
            args.question, model, NodeTools(args.match),
            max_model_calls=args.max_model_calls, max_tool_calls=args.max_tool_calls,
        )
    except (ValueError, RuntimeError, OSError) as error:
        print(str(error), file=sys.stderr)
        return 2
    result["provider"] = {"name": "deepseek", "model": model.model, "calls": model.calls}
    if model.last_error:
        result["error"] = model.last_error
    try:
        artifact = save_run(result, args.output_dir, metadata={"matchPath": str(args.match.resolve()), "question": args.question})
        print(f"Run saved: {artifact}", file=sys.stderr)
    except (OSError, ValueError):
        print("Could not save run artifact; result remains available on stdout.", file=sys.stderr)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["stopReason"] == "completed" and result.get("verification", {}).get("status") != "failed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
