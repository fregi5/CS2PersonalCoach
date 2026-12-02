"""Run with python -m agent_python.demo from the repository root."""
import json
from .bridge import NodeTools, ROOT
from .runtime import run_agent


class ScriptedModel:
    def complete(self, *, messages, tools):
        outputs = [m for m in messages if m["role"] == "tool"]
        if not outputs:
            return {"content": "", "toolCalls": [
                {"id": "context-1", "name": "get_round_context", "arguments": '{"roundNumber":1}'},
                {"id": "timeline-1", "name": "get_event_timeline", "arguments": '{"roundNumber":1,"eventTypes":["elimination"]}'},
            ]}
        context = json.loads(outputs[0]["content"])
        if context["status"] != "success":
            return {"content": "Insufficient evidence.", "toolCalls": []}
        tick = context["result"]["firstEliminationTick"]
        return {"content": f"Scripted demo: round 1 first elimination tick {tick}; evidence `round:1:first-elimination`.", "toolCalls": []}


if __name__ == "__main__":
    result = run_agent(
        "When was the first elimination in round 1?",
        ScriptedModel(), NodeTools(ROOT / "test/fixtures/parsed-match.json"),
    )
    print(json.dumps({"mode": "python-scripted-demo", **result}, ensure_ascii=False, indent=2))
