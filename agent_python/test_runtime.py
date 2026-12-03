import json
import subprocess
import unittest
from unittest.mock import patch
from .bridge import NodeTools, ROOT
from .demo import ScriptedModel
from .runtime import run_agent


class Script:
    def __init__(self, responses):
        self.responses = iter(responses)

    def complete(self, **kwargs):
        return next(self.responses)


def call(identity, name="get_round_context", arguments='{"roundNumber":1}'):
    return {"id": identity, "name": name, "arguments": arguments}


class RuntimeTests(unittest.TestCase):
    def test_investigation_scope_and_template(self):
        args = {"intent": "advantage_loss", "objective": "调查第1回合优势丢失", "roundNumber": 1, "playerId": None, "clarification": None}
        model = Script([
            {"content": "", "toolCalls": [call("plan", "plan_investigation", json.dumps(args))]},
            {"content": "", "toolCalls": [call("wrong", arguments='{"roundNumber":2}')]},
            {"content": "证据不足", "toolCalls": []},
        ])
        with patch.object(self.tools, "invoke", wraps=self.tools.invoke) as invoke:
            result = run_agent("第1回合为什么被翻盘", model, self.tools)
            invoke.assert_not_called()
        self.assertEqual(result["task"]["intent"], "advantage_loss")
        outputs = [json.loads(m["content"]) for m in result["messages"] if m["role"] == "tool"]
        self.assertIn("firstSteps", outputs[0]["result"]["template"])
        self.assertEqual(outputs[1]["error"]["code"], "SCOPE_MISMATCH")

    def test_investigation_missing_round_stops_for_clarification(self):
        args = {"intent": "default_setup", "objective": "评估默认", "roundNumber": None, "playerId": None, "clarification": None}
        model = Script([{"content": "", "toolCalls": [call("plan", "plan_investigation", json.dumps(args)), call("must-not-run")]}])
        with patch.object(self.tools, "invoke", wraps=self.tools.invoke) as invoke:
            result = run_agent("默认有啥问题", model, self.tools)
            invoke.assert_not_called()
        self.assertEqual(result["stopReason"], "needs_clarification")
        self.assertIn("哪一回合", result["answer"])

    def test_investigation_invalid_arguments_recover(self):
        model = Script([
            {"content": "", "toolCalls": [call("plan", "plan_investigation", '{"intent":"invented"}')]},
            {"content": "请说明回合", "toolCalls": []},
        ])
        result = run_agent("默认", model, self.tools)
        output = next(json.loads(m["content"]) for m in result["messages"] if m["role"] == "tool")
        self.assertEqual(output["error"]["code"], "INVALID_ARGUMENTS")
        self.assertIsNone(result["task"])

    def setUp(self):
        self.tools = NodeTools(ROOT / "test/fixtures/parsed-match.json")

    def test_cross_language_loop(self):
        result = run_agent("round 1", ScriptedModel(), self.tools)
        self.assertEqual(result["stopReason"], "completed")
        self.assertIn("3220", result["answer"])
        self.assertEqual(result["toolCalls"], 2)
        outputs = [m for m in result["messages"] if m["role"] == "tool"]
        self.assertEqual([m["toolCallId"] for m in outputs], ["context-1", "timeline-1"])
        self.assertEqual(json.loads(outputs[0]["content"])["result"]["firstEliminationTick"], 3220)

    def test_error_recovery_and_unavailable(self):
        model = Script([
            {"content": "", "toolCalls": [call("a", "missing"), call("b", arguments="{"), call("c", arguments='{"roundNumber":0}'), call("d", arguments='{"roundNumber":999}')]},
            {"content": "", "toolCalls": [call("e")]},
            {"content": "done", "toolCalls": []},
        ])
        result = run_agent("test", model, self.tools)
        outputs = [json.loads(m["content"]) for m in result["messages"] if m["role"] == "tool"]
        self.assertEqual([o["error"]["code"] for o in outputs[:3]], ["UNKNOWN_TOOL", "INVALID_ARGUMENTS", "INVALID_ARGUMENTS"])
        self.assertEqual(outputs[3]["status"], "unavailable")
        self.assertEqual(outputs[4]["status"], "success")

    def test_budget_and_cache(self):
        with patch.object(self.tools, "invoke", wraps=self.tools.invoke) as invoke:
            model = Script([{"content": "", "toolCalls": [call("a"), call("b"), call("c")]}])
            result = run_agent("test", model, self.tools, max_tool_calls=2)
            self.assertEqual(result["stopReason"], "budget_exhausted")
            self.assertEqual(invoke.call_count, 1)
            self.assertEqual(len([m for m in result["messages"] if m["role"] == "tool"]), 3)

    def test_invalid_response_model_error_and_limit(self):
        for responses, expected in [
            ([{"content": "", "toolCalls": [call("a"), call("a")]}], "invalid_response"),
            ([], "model_error"),
            ([{"content": "", "toolCalls": [call("a")]}], "budget_exhausted"),
        ]:
            result = run_agent("test", Script(responses), self.tools, max_model_calls=1)
            self.assertEqual(result["stopReason"], expected)

    def test_bridge_timeout_and_bad_path(self):
        with patch("agent_python.bridge.subprocess.run", side_effect=subprocess.TimeoutExpired("node", 1)):
            with self.assertRaises(subprocess.TimeoutExpired):
                self.tools.invoke("get_round_context", {"roundNumber": 1})
        with self.assertRaises(RuntimeError):
            NodeTools(ROOT / "missing-demo.json").invoke("get_round_context", {"roundNumber": 1})

    def test_death_context_exposed_and_invoked_across_bridge(self):
        self.assertIn("get_death_context", [d["name"] for d in self.tools.definitions()])
        result = self.tools.invoke("get_death_context", {"roundNumber": 1, "limit": 1})
        self.assertEqual(result["result"]["death"]["event"]["tick"], 3220)
        self.assertEqual(len(result["result"]["events"]), 1)
        self.assertTrue(result["result"]["hasMore"])

    def test_flash_and_capability_tools_cross_language(self):
        names = [d["name"] for d in self.tools.definitions()]
        self.assertIn("analyze_flash_support", names)
        self.assertIn("get_analysis_capabilities", names)
        result = self.tools.invoke("analyze_flash_support", {"roundNumber": 1})
        self.assertEqual(result["status"], "insufficient_data")
        self.assertEqual(result["result"]["observation"], "recorded_flashes_found")
        capabilities = self.tools.invoke("get_analysis_capabilities", {})
        self.assertEqual(capabilities["result"]["shootingOpportunity"]["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
