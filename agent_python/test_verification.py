import json
import unittest
from .verification import verify_references
from .runtime import run_agent


class ReferenceTests(unittest.TestCase):
    def setUp(self):
        self.evidence_id = "match:round:1:state:player:1807:1840"
        self.messages = [{"role": "tool", "content": json.dumps({
            "status": "insufficient_data", "evidence": [{"id": self.evidence_id}]
        })}]

    def test_exact_and_abbreviated_reference(self):
        valid = verify_references(f"采样证据 `{self.evidence_id}`", self.messages)
        self.assertEqual(valid["status"], "passed")
        for citation in ["...:round:1:state:<playerId>:1807:1840", "match:round:2:state:player:1807:1840"]:
            result = verify_references(f"证据 `{citation}`", self.messages)
            self.assertEqual(result["status"], "failed")
            self.assertEqual(result["issues"][0]["code"], "UNKNOWN_OR_ABBREVIATED_REFERENCE")

    def test_missing_and_unavailable_references(self):
        self.assertEqual(verify_references("没有引用", self.messages)["status"], "failed")
        self.assertEqual(verify_references("无法判断", [])["status"], "not_checked")
        self.assertEqual(verify_references(f"`{self.evidence_id}`", [])["status"], "failed")
        bad = [{"role": "tool", "content": "{bad"}]
        self.assertEqual(verify_references("无法判断", bad)["status"], "not_checked")

    def test_runtime_reports_failure_separately_from_model_completion(self):
        evidence_id = self.evidence_id
        class Tools:
            def definitions(self): return [{"name": "query"}]
            def invoke(self, name, arguments):
                return {"status": "success", "evidence": [{"id": evidence_id}]}
        class Model:
            def complete(self, *, messages, tools):
                if messages[-1]["role"] == "user":
                    return {"content": "", "toolCalls": [{"id": "1", "name": "query", "arguments": "{}"}]}
                return {"content": "证据 `...:round:1:state:<playerId>:1807:1840`", "toolCalls": []}
        result = run_agent("test", Model(), Tools())
        self.assertEqual(result["stopReason"], "completed")
        self.assertEqual(result["verification"]["status"], "failed")
