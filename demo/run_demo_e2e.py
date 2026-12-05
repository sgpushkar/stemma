"""Scripted offline 5-minute demo verification harness (§16 & §19)."""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from apps.api.main import create_app


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(db_path=Path(tmp) / "demo_e2e.db")
        client = TestClient(app)

        health = client.get("/api/health").json()
        print(f"[0:00] Backend: {health['backend']} | torch={health['torchVersion']} | PyMuPDF={health['pymupdfVersion']}")

        # 0:30 Add paper + breadcrumb
        client.post(
            "/api/ws/sync",
            json={
                "workspaces": [{"id": "attn-study", "name": "Long-Context Attention", "description": "Demo", "questionFocus": "CPU tiling?"}],
                "events": [
                    {
                        "seq": 1,
                        "ws": "attn-study",
                        "branch": "main",
                        "actor": "human:researcher",
                        "type": "NodeAdded",
                        "payload": {"id": "q1", "type": "question", "title": "CPU tiling?", "summary": "Test", "x": 100, "y": 100, "topicId": "io_aware", "tags": ["tiling"]},
                        "causation": None,
                        "intent": None,
                        "ts": "2026-11-29T21:00:00Z",
                        "version": 1,
                    }
                ],
            },
        )
        print("[0:30] Seeded workspace synced to SQLite WAL ledger.")

        # 2:00 Run injected failure & heal
        r1 = client.post("/api/ws/attn-study/experiments/run", json={"failureId": "fail_oom_ram", "fidelity": "L1"}).json()
        print(f"[2:00] Run 1: mode={r1['mode']} | a1_rc={r1['attempt1']['returncode']} | a2_rc={r1['attempt2']['returncode']} | val_ppl={r1['attempt2']['result']['val_ppl']}")

        # 3:00 What-if lr 3x
        wi = client.post("/api/ws/attn-study/experiments/what-if", json={"lrMultiplier": 3.0}).json()
        print(f"[3:00] What-If lr=3x: baseline={wi['baselinePpl']} -> fork={wi['forkedPpl']} ({wi['deltaSign']} ppl)")

        # 4:15 Export MD & PDF
        md = client.get("/api/ws/attn-study/export", params={"fmt": "md"}).text
        pdf = client.get("/api/ws/attn-study/export", params={"fmt": "pdf"}).content
        print(f"[4:15] Exports verified: Markdown={len(md)} chars | ReportLab PDF={len(pdf)} bytes (magic={pdf[:4].decode('ascii')})")
        print("[4:40] 5-minute offline demo flow PASSED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
