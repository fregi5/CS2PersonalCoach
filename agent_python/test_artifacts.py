import json
import tempfile
import unittest
from pathlib import Path
from .artifacts import save_run
from .evaluate_local import evaluate
from .bridge import ROOT


class ArtifactTests(unittest.TestCase):
    def test_runs_never_overwrite_and_preserve_unicode(self):
        with tempfile.TemporaryDirectory() as folder:
            first = save_run({"answer": "证据"}, folder)
            second = save_run({"answer": "第二次"}, folder)
            self.assertNotEqual(first, second)
            self.assertEqual(json.loads(first.read_text(encoding="utf-8"))["result"]["answer"], "证据")

    def test_offline_fixture_and_invalid_round(self):
        path = ROOT / "test/fixtures/parsed-match.json"
        result = evaluate(path, [1])
        self.assertEqual(result["passed"], 1)
        with self.assertRaises(ValueError):
            evaluate(path, [999])
