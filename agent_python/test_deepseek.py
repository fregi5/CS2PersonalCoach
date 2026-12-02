import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from .deepseek import DeepSeekModel, DeepSeekError
from .bridge import NodeTools, ROOT
from .runtime import run_agent


def response(message, reason="stop"):
    return io.BytesIO(json.dumps({
        "choices": [{"message": message, "finish_reason": reason}],
        "usage": {"total_tokens": 10}, "model": "test-model",
    }).encode())


class ProviderTests(unittest.TestCase):
    def test_wire_protocol_with_real_local_tool(self):
        requests = []
        def send(request, **kwargs):
            requests.append(json.loads(request.data))
            if len(requests) == 1:
                return response({"content": None, "tool_calls": [{
                    "id": "call-1", "type": "function",
                    "function": {"name": "get_round_context", "arguments": '{"roundNumber":1}'},
                }]}, "tool_calls")
            tool_result = requests[-1]["messages"][-1]
            self.assertEqual(tool_result["tool_call_id"], "call-1")
            self.assertEqual(json.loads(tool_result["content"])["result"]["firstEliminationTick"], 3220)
            return response({"content": "Round 1, tick 3220; round:1:first-elimination."})
        model = DeepSeekModel(api_key="test-secret")
        with patch("agent_python.deepseek.urlopen", side_effect=send):
            result = run_agent("round 1", model, NodeTools(ROOT / "test/fixtures/parsed-match.json"))
        self.assertEqual(result["stopReason"], "completed")
        self.assertEqual(len(model.calls), 2)
        self.assertNotIn("test-secret", json.dumps(result) + json.dumps(model.calls))
        self.assertNotIn("strict", requests[0]["tools"][0]["function"])
        self.assertEqual(requests[0]["thinking"], {"type": "disabled"})
        self.assertEqual(requests[1]["messages"][-2]["tool_calls"][0]["id"], "call-1")

    def test_errors_are_safe(self):
        for failure in [HTTPError("url", 401, "secret", {}, None), TimeoutError("secret")]:
            model = DeepSeekModel(api_key="secret")
            with patch("agent_python.deepseek.urlopen", side_effect=failure):
                with self.assertRaises(DeepSeekError):
                    model.complete(messages=[], tools=[])
            self.assertNotIn("secret", model.last_error)
            self.assertEqual(model.calls[-1]["status"], "error")

    def test_truncated_and_malformed_responses_rejected(self):
        for body in [response({"content": "partial"}, "length"), io.BytesIO(b"{}")]:
            with patch("agent_python.deepseek.urlopen", return_value=body):
                with self.assertRaises(DeepSeekError):
                    DeepSeekModel(api_key="test").complete(messages=[], tools=[])

    def test_missing_key(self):
        with patch.dict("os.environ", {}, clear=True):
            with self.assertRaisesRegex(ValueError, "DEEPSEEK_API_KEY"):
                DeepSeekModel()
