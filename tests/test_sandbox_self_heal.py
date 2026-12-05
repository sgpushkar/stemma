"""Tests for §18 Real CPU Sandbox, 10 Injected Failures, Fix Library 2nd-run hit, & What-If."""
from __future__ import annotations

import subprocess
import sys
import tempfile
from pathlib import Path

from core.hashing import fnv_hash
from core.ledger_store import SQLiteLedgerStore
from exec.failures import INJECTED_FAILURES
from exec.sandbox import SITECUSTOMIZE_NO_NET, run_self_heal_cycle, run_what_if_ablation_cpu


def test_sandbox_blocks_outbound_network_by_default() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        (tmp / "sitecustomize.py").write_text(SITECUSTOMIZE_NO_NET, encoding="utf-8")
        probe = tmp / "probe.py"
        probe.write_text(
            "import socket\ns = socket.socket()\ns.settimeout(1.0)\ns.connect(('93.184.216.34', 80))\n",
            encoding="utf-8",
        )
        import os

        env = os.environ.copy()
        env["PYTHONPATH"] = str(tmp)
        proc = subprocess.run([sys.executable, str(probe)], cwd=str(tmp), env=env, capture_output=True, text=True)
        assert proc.returncode != 0
        assert "Sandbox no-network policy blocked outbound connect" in proc.stderr


def test_all_10_injected_failures_self_heal_in_real_subprocess() -> None:
    healed = 0
    seen_hashes = set()
    for spec in INJECTED_FAILURES:
        seen_hashes.add(fnv_hash(spec.signature, 10))
        cycle = run_self_heal_cycle(spec.id, fidelity="L0", known_fix=None, allow_t3_auto=True)
        assert cycle["attempt1"] is not None
        assert cycle["attempt1"]["returncode"] != 0
        assert cycle["attempt2"] is not None
        assert cycle["attempt2"]["returncode"] == 0
        assert cycle["attempt2"]["result"]["ok"] is True
        assert cycle["attempt2"]["result"]["softmax_max_diff"] < 1e-4
        if cycle["healedCount"] == 1:
            healed += 1

    assert len(seen_hashes) == 10
    assert healed >= 7  # Spec §17 target >= 7 of 10 (all 10 heal)


def test_second_run_hits_fix_library_with_zero_retries(tmp_path: Path) -> None:
    store = SQLiteLedgerStore(tmp_path / "ledger.db")
    ws = "attn-study"
    store.upsert_workspace({"id": ws, "name": "Test", "description": "", "questionFocus": ""})
    spec = INJECTED_FAILURES[0]  # fail_cuda_import
    sig_h = fnv_hash(spec.signature, 10)

    # Save fix pattern after 1st run
    store.append_event(
        {
            "ws": ws,
            "branch": "main",
            "actor": "agent:debugger@v3",
            "type": "FixPatternSaved",
            "payload": {
                "pattern": {
                    "id": "fix_1",
                    "signature": spec.signature,
                    "signatureHash": sig_h,
                    "category": spec.category,
                    "summary": spec.fix_summary,
                    "fixDiff": spec.fix_diff,
                    "preconditions": ["sandbox == cpu"],
                    "successCount": 1,
                    "failureCount": 0,
                    "requiresApproval": False,
                }
            },
        }
    )

    known = store.find_fix_pattern(ws, sig_h, spec.signature)
    assert known is not None

    cycle = run_self_heal_cycle(spec.id, fidelity="L0", known_fix=known)
    assert cycle["mode"] == "fix_library_hit"
    assert cycle["retries"] == 0
    assert cycle["attempt1"] is None
    assert cycle["attempt2"]["returncode"] == 0
    assert cycle["attempt2"]["result"]["val_ppl"] > 0


def test_real_what_if_ablation_on_cpu() -> None:
    out = run_what_if_ablation_cpu(lr_multiplier=3.0)
    assert out["baselinePpl"] > 0
    assert out["forkedPpl"] > 0
    assert len(out["attributions"]) == 3
    assert sum(a["sharePct"] for a in out["attributions"]) == 100
