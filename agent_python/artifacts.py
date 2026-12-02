"""Local, uniquely named run artifacts. Never serializes provider credentials."""
from datetime import datetime, timezone
from pathlib import Path
import json
import uuid


def save_run(result, directory, *, metadata=None):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex
    path = directory / (run_id + ".json")
    document = {
        "artifactVersion": "agent-run/1",
        "runId": run_id,
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "metadata": metadata or {},
        "result": result,
    }
    with path.open("x", encoding="utf-8") as stream:
        json.dump(document, stream, ensure_ascii=False, indent=2, allow_nan=False)
    return path
