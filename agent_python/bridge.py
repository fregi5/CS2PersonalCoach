import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class NodeTools:
    """One short-lived Node process per request; no shell, no model-selected path."""

    def __init__(self, match_path, *, node="node", timeout=30):
        self.match_path = str(Path(match_path).resolve())
        self.node = node
        self.timeout = timeout

    def _request(self, **payload):
        completed = subprocess.run(
            [self.node, "--experimental-strip-types", str(ROOT / "src/agent/bridge.ts")],
            input=json.dumps({"version": 1, **payload}, allow_nan=False),
            capture_output=True, text=True, encoding="utf-8",
            timeout=self.timeout, check=False,
        )
        response = json.loads(completed.stdout)
        if completed.returncode or response.get("version") != 1 or "error" in response:
            raise RuntimeError("Node tool bridge failed")
        return response["result"]

    def definitions(self):
        return self._request(operation="definitions")

    def invoke(self, name, arguments):
        return self._request(
            operation="invoke", name=name, arguments=arguments, matchPath=self.match_path
        )
