"""End-to-end API test exercising the full 5-minute demo script offline via FastAPI TestClient."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from apps.api.main import create_app
from core.hashing import sign_deep_link_token


def test_e2e_five_minute_demo_journey_offline(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "e2e.db")
    client = TestClient(app)

    # 0. Health check
    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["ok"] is True

    # 1. Sync workspace + initial question
    sync = client.post(
        "/api/ws/sync",
        json={
            "workspaces": [
                {
                    "id": "attn-study",
                    "name": "Long-Context Attention",
                    "description": "E2E demo workspace",
                    "questionFocus": "Does IO-aware tiling reproduce on CPU?",
                }
            ],
            "events": [
                {
                    "seq": 1,
                    "ws": "attn-study",
                    "branch": "main",
                    "actor": "human:researcher",
                    "type": "NodeAdded",
                    "payload": {
                        "id": "q1",
                        "type": "question",
                        "title": "Does IO-aware tiling reproduce on CPU?",
                        "summary": "Core question",
                        "x": 100,
                        "y": 100,
                        "topicId": "io_aware",
                        "tags": ["attention", "cpu"],
                    },
                    "causation": None,
                    "intent": None,
                    "ts": "2026-11-29T21:00:00Z",
                    "version": 1,
                }
            ],
        },
    )
    assert sync.status_code == 200
    assert sync.json()["eventCount"] == 1

    # 2. Run real CPU sandbox reproduction with injected CUDA error -> self-heal
    run1 = client.post(
        "/api/ws/attn-study/experiments/run",
        json={"failureId": "fail_cuda_import", "fidelity": "L0"},
    )
    assert run1.status_code == 200
    r1_data = run1.json()
    assert r1_data["mode"] == "healed_on_retry"
    assert r1_data["attempt1"]["returncode"] != 0
    assert r1_data["attempt2"]["returncode"] == 0

    # Save fix pattern to Fix Library via ledger event
    client.post(
        "/api/ws/attn-study/events",
        json={
            "ws": "attn-study",
            "branch": "main",
            "actor": "agent:debugger@v3",
            "type": "FixPatternSaved",
            "payload": {
                "pattern": {
                    "id": "fix_1",
                    "signature": r1_data["signature"],
                    "signatureHash": r1_data["signatureHash"],
                    "category": "gpu_assumption",
                    "summary": r1_data["fixSummary"],
                    "fixDiff": r1_data["fixDiff"],
                    "preconditions": ["sandbox == cpu"],
                    "successCount": 1,
                    "failureCount": 0,
                    "requiresApproval": False,
                }
            },
        },
    )

    # 3. 2nd run of same failure must hit Fix Library with 0 retries!
    run2 = client.post(
        "/api/ws/attn-study/experiments/run",
        json={"failureId": "fail_cuda_import", "fidelity": "L0"},
    )
    assert run2.status_code == 200
    assert run2.json()["mode"] == "fix_library_hit"
    assert run2.json()["retries"] == 0

    # 4. What-if lr=3x fork + real CPU ablation
    whatif = client.post("/api/ws/attn-study/experiments/what-if", json={"lrMultiplier": 3.0})
    assert whatif.status_code == 200
    assert whatif.json()["baselinePpl"] > 0
    assert len(whatif.json()["attributions"]) == 3

    # 5. Propose T3 intent and approve via signed deep-link token (with 2nd confirm)
    exp = (datetime.now(timezone.utc) + timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ")
    tok = sign_deep_link_token("int_demo_t3", "attn-study", exp)
    client.post(
        "/api/ws/attn-study/events",
        json={
            "ws": "attn-study",
            "branch": "main",
            "actor": "agent:env_builder@v2",
            "type": "IntentProposed",
            "payload": {
                "intent": {
                    "id": "int_demo_t3",
                    "ws": "attn-study",
                    "agentId": "agent:env_builder@v2",
                    "agentRole": "env_builder",
                    "action": "install_package",
                    "title": "Install triton-cpu==0.4.2",
                    "why": "Benchmark sparse block kernels",
                    "tier": "T3",
                    "requiresSecondConfirm": True,
                    "state": "pending",
                    "signedToken": tok,
                    "tokenExpiresAt": exp,
                }
            },
            "intent": "int_demo_t3",
        },
    )
    decide = client.post(
        "/api/ws/attn-study/intents/int_demo_t3/decide",
        json={"decision": "approve", "via": "telegram", "secondConfirmed": True, "signedToken": tok},
    )
    assert decide.status_code == 200
    assert decide.json()["ok"] is True

    # 6. Hybrid search & Exports (Markdown + binary ReportLab PDF)
    srch = client.get("/api/ws/attn-study/search", params={"q": "IO-aware tiling"})
    assert srch.status_code == 200
    assert srch.json()["hits"][0]["nodeId"] == "q1"

    md = client.get("/api/ws/attn-study/export", params={"fmt": "md"})
    assert md.status_code == 200
    assert "Long-Context Attention" in md.text

    pdf = client.get("/api/ws/attn-study/export", params={"fmt": "pdf"})
    assert pdf.status_code == 200
    assert pdf.content[:4] == b"%PDF"
