import unittest
import json
from .evaluate_intent import CASES, score


class IntentEvaluationTests(unittest.TestCase):
    def response(self, **changes):
        args = {"intent": "default_setup", "objective": "评估默认", "roundNumber": None,
                "playerId": None, "clarification": "哪一回合？"}
        args.update(changes)
        return {"content": "", "toolCalls": [{"name": "plan_investigation", "arguments": json.dumps(args)}]}

    def test_raw_clarification_not_runtime_fallback(self):
        self.assertTrue(score(CASES[1], self.response())["passed"])
        self.assertFalse(score(CASES[1], self.response(clarification=None))["passed"])

    def test_wrong_scope_identity_and_intent_fail(self):
        for change in [{"roundNumber": 1}, {"playerId": "invented"}, {"intent": "advantage_loss"}]:
            self.assertFalse(score(CASES[1], self.response(**change))["passed"])

    def test_fact_does_not_require_plan(self):
        response = {"toolCalls": [{"name": "get_round_context", "arguments": '{"roundNumber":1}'}]}
        self.assertTrue(score(CASES[8], response)["passed"])
        self.assertFalse(score(CASES[8], self.response())["passed"])

    def test_missing_malformed_and_premature_calls_fail(self):
        for response in [{}, {"toolCalls": [{"name": "plan_investigation", "arguments": "{"}]},
                         {"toolCalls": self.response()["toolCalls"] * 2}]:
            self.assertFalse(score(CASES[1], response)["passed"])
