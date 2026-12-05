"""Tests for §18 Ledger (determinism, idempotency, snapshots, branching, undo) & Organizer."""
from __future__ import annotations

from pathlib import Path

from core.ledger_store import (
    DEFAULT_LINK_WEIGHTS,
    SQLiteLedgerStore,
    build_compensating_event,
    compute_link_score,
    compute_state_hash,
    refit_link_weights,
)


def _seed_sample(store: SQLiteLedgerStore, ws: str = "test-ws") -> None:
    store.upsert_workspace({"id": ws, "name": "Test Study", "description": "desc", "questionFocus": "Q?"})
    store.append_event(
        {
            "ws": ws,
            "branch": "main",
            "actor": "human:researcher",
            "type": "NodeAdded",
            "payload": {
                "id": "n_q1",
                "type": "question",
                "title": "Does IO-aware tiling work on CPU?",
                "summary": "Core question on FlashAttention tiling.",
                "x": 100,
                "y": 100,
                "topicId": "io_aware",
                "tags": ["attention", "tiling"],
                "pinned": True,
            },
        }
    )
    store.append_event(
        {
            "ws": ws,
            "branch": "main",
            "actor": "human:researcher",
            "type": "NodeAdded",
            "payload": {
                "id": "n_p1",
                "type": "paper",
                "title": "FlashAttention-2",
                "summary": "Tiled online softmax exact attention.",
                "x": 320,
                "y": 100,
                "topicId": "io_aware",
                "tags": ["attention", "softmax"],
            },
        }
    )
    store.append_event(
        {
            "ws": ws,
            "branch": "main",
            "actor": "agent:librarian@v1",
            "type": "EdgeSuggested",
            "payload": {
                "id": "e_ghost_1",
                "src": "n_p1",
                "dst": "n_q1",
                "type": "answers",
                "confidence": 0.85,
                "state": "ghost",
                "features": {"semantic": 0.88, "citation": 0.72, "llm": 0.84, "cooccurrence": 0.90},
            },
        }
    )


def test_ledger_replay_determinism_and_wal_persistence(tmp_path: Path) -> None:
    db = tmp_path / "ledger.db"
    store1 = SQLiteLedgerStore(db)
    _seed_sample(store1)
    p1 = store1.project_workspace("test-ws", "main", use_snapshot=False)
    h1 = compute_state_hash(p1)

    # Re-open from SQLite WAL disk and verify identical deterministic projection hash
    store2 = SQLiteLedgerStore(db)
    p2 = store2.project_workspace("test-ws", "main", use_snapshot=False)
    h2 = compute_state_hash(p2)

    assert h1 == h2
    assert len(h1) == 16
    assert p2["seq"] == 3
    assert "n_p1" in p2["nodes"]


def test_idempotent_commands_dedupe(tmp_path: Path) -> None:
    store = SQLiteLedgerStore(tmp_path / "ledger.db")
    _seed_sample(store)
    cmd = {
        "ws": "test-ws",
        "branch": "main",
        "actor": "human:researcher",
        "type": "TagAdded",
        "payload": {"nodeId": "n_p1", "tag": "verified"},
        "commandId": "cmd_unique_123",
    }
    ev1, d1 = store.append_event(cmd)
    ev2, d2 = store.append_event(cmd)

    assert d1 is False
    assert d2 is True
    assert ev1["seq"] == ev2["seq"]
    assert len(store.get_events("test-ws")) == 4


def test_snapshot_plus_incremental_equals_full_replay(tmp_path: Path) -> None:
    store = SQLiteLedgerStore(tmp_path / "ledger.db")
    _seed_sample(store)
    snap = store.save_snapshot("test-ws", "main")
    assert snap["seq"] == 3

    # Append tail events after snapshot
    store.append_event(
        {
            "ws": "test-ws",
            "branch": "main",
            "actor": "human:researcher",
            "type": "EdgeAccepted",
            "payload": {"edgeId": "e_ghost_1", "trainWeights": True},
        }
    )
    store.append_event(
        {
            "ws": "test-ws",
            "branch": "main",
            "actor": "human:researcher",
            "type": "NodeMoved",
            "payload": {"id": "n_p1", "x": 450, "y": 210},
        }
    )

    via_snapshot = store.project_workspace("test-ws", "main", use_snapshot=True)
    via_full = store.project_workspace("test-ws", "main", use_snapshot=False)
    assert compute_state_hash(via_snapshot) == compute_state_hash(via_full)
    assert via_snapshot["edges"]["e_ghost_1"]["state"] == "accepted"
    assert via_snapshot["nodes"]["n_p1"]["x"] == 450


def test_zero_copy_branch_isolation_and_compensating_undo(tmp_path: Path) -> None:
    store = SQLiteLedgerStore(tmp_path / "ledger.db")
    _seed_sample(store)

    store.append_event(
        {
            "ws": "test-ws",
            "branch": "main",
            "actor": "human:researcher",
            "type": "BranchForked",
            "payload": {"newBranch": "what-if/lr-3x", "parentBranch": "main", "forkedFromSeq": 3},
        }
    )
    store.append_event(
        {
            "ws": "test-ws",
            "branch": "what-if/lr-3x",
            "actor": "human:researcher",
            "type": "NodeAdded",
            "payload": {
                "id": "n_branch_only",
                "type": "note",
                "title": "Branch note",
                "summary": "Only on what-if branch",
                "x": 500,
                "y": 500,
                "topicId": "repro_lab",
                "tags": [],
            },
        }
    )

    main_state = store.project_workspace("test-ws", "main")
    fork_state = store.project_workspace("test-ws", "what-if/lr-3x")
    assert "n_branch_only" not in main_state["nodes"]
    assert "n_branch_only" in fork_state["nodes"]

    # Compensating undo appends a NodeDeleted event instead of mutating/deleting history
    before_len = len(store.get_events("test-ws"))
    comp = build_compensating_event(store.get_events("test-ws"), "test-ws", "what-if/lr-3x")
    assert comp is not None
    appended, _ = store.append_event(comp)
    assert appended["type"] == "NodeDeleted"
    assert len(store.get_events("test-ws")) == before_len + 1

    after_undo = store.project_workspace("test-ws", "what-if/lr-3x", use_snapshot=False)
    assert after_undo["nodes"]["n_branch_only"]["deleted"] is True


def test_organizer_link_score_and_weight_refit() -> None:
    features = {"semantic": 0.9, "citation": 0.8, "llm": 0.7, "cooccurrence": 0.6}
    score = compute_link_score(features, DEFAULT_LINK_WEIGHTS)
    expected = round(0.45 * 0.9 + 0.25 * 0.8 + 0.20 * 0.7 + 0.10 * 0.6, 3)
    assert abs(score - expected) < 0.002

    updated = refit_link_weights(DEFAULT_LINK_WEIGHTS, features, accepted=True)
    total = updated["semantic"] + updated["citation"] + updated["llm"] + updated["cooccurrence"]
    assert abs(total - 1.0) <= 0.02
    assert updated["updates"] == 1
