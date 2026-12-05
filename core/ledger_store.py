"""SQLite WAL append-only Research Ledger, CQRS projections, snapshots, and FTS5 hybrid search."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .hashing import canonical_pair, compute_local_embedding, cosine_similarity, fnv_hash

SNAPSHOT_INTERVAL = 500

DEFAULT_LINK_WEIGHTS: Dict[str, float | int] = {
    "semantic": 0.45,
    "citation": 0.25,
    "llm": 0.20,
    "cooccurrence": 0.10,
    "bias": 0.0,
    "updates": 0,
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def upcast_event(ev: Dict[str, Any]) -> Dict[str, Any]:
    if not ev.get("version") or int(ev["version"]) < 1:
        ev = {**ev, "version": 1}
    return ev


def compute_link_score(features: Dict[str, float], weights: Dict[str, Any]) -> float:
    w_s = float(weights.get("semantic", 0.45))
    w_c = float(weights.get("citation", 0.25))
    w_l = float(weights.get("llm", 0.20))
    w_o = float(weights.get("cooccurrence", 0.10))
    sum_w = (w_s + w_c + w_l + w_o) or 1.0
    raw = (
        w_s * float(features.get("semantic", 0.0))
        + w_c * float(features.get("citation", 0.0))
        + w_l * float(features.get("llm", 0.0))
        + w_o * float(features.get("cooccurrence", 0.0))
    ) / sum_w + float(weights.get("bias", 0.0)) * 0.15
    return round(max(0.05, min(0.99, raw)), 3)


def refit_link_weights(
    weights: Dict[str, Any], features: Dict[str, float], accepted: bool, lr: float = 0.09
) -> Dict[str, Any]:
    pred = compute_link_score(features, weights)
    y = 1.0 if accepted else 0.0
    err = y - pred
    s = max(0.05, float(weights["semantic"]) + lr * err * (float(features["semantic"]) - 0.5))
    c = max(0.05, float(weights["citation"]) + lr * err * (float(features["citation"]) - 0.5))
    l = max(0.05, float(weights["llm"]) + lr * err * (float(features["llm"]) - 0.5))
    o = max(0.05, float(weights["cooccurrence"]) + lr * err * (float(features["cooccurrence"]) - 0.5))
    total = s + c + l + o
    return {
        "semantic": round(s / total, 3),
        "citation": round(c / total, 3),
        "llm": round(l / total, 3),
        "cooccurrence": round(o / total, 3),
        "bias": round(max(-0.5, min(0.5, float(weights.get("bias", 0.0)) + lr * err * 0.4)), 3),
        "updates": int(weights.get("updates", 0)) + 1,
    }


def collect_branches(events: List[Dict[str, Any]], ws: str) -> List[Dict[str, Any]]:
    branches: Dict[str, Dict[str, Any]] = {
        "main": {
            "ws": ws,
            "name": "main",
            "parentBranch": None,
            "forkedFromSeq": 0,
            "createdTs": "2026-11-29T21:00:00Z",
            "description": "Primary research ledger track",
            "color": "#3B4EE8",
        }
    }
    palette = ["#0D9488", "#D97706", "#7C3AED", "#BE123C", "#0284C7"]
    idx = 0
    for ev in events:
        if ev.get("ws") != ws or ev.get("type") != "BranchForked":
            continue
        p = ev.get("payload") or {}
        name = p.get("newBranch")
        if name and name not in branches:
            branches[name] = {
                "ws": ws,
                "name": name,
                "parentBranch": p.get("parentBranch") or ev.get("branch", "main"),
                "forkedFromSeq": int(p.get("forkedFromSeq") if p.get("forkedFromSeq") is not None else ev["seq"]),
                "createdTs": ev["ts"],
                "description": p.get("description"),
                "color": p.get("color") or palette[idx % len(palette)],
            }
            idx += 1
    return list(branches.values())


def get_branch_lineage(
    events: List[Dict[str, Any]], ws: str, branch: str, up_to_seq: Optional[int] = None
) -> List[Dict[str, Any]]:
    branches = collect_branches(events, ws)
    by_name = {b["name"]: b for b in branches}
    chain: List[Dict[str, Any]] = []
    visited = set()
    curr = by_name.get(branch) or by_name.get("main")
    while curr and curr["name"] not in visited:
        visited.add(curr["name"])
        chain.insert(0, curr)
        parent_name = curr.get("parentBranch")
        curr = by_name.get(parent_name) if parent_name else None

    lineage: List[Dict[str, Any]] = []
    for i, bp in enumerate(chain):
        next_child = chain[i + 1] if i + 1 < len(chain) else None
        max_for_seg = int(next_child["forkedFromSeq"]) if next_child else (up_to_seq if up_to_seq is not None else 10**12)
        min_for_seg = 0 if i == 0 else int(bp["forkedFromSeq"])
        seg = [
            e
            for e in events
            if e.get("ws") == ws
            and e.get("branch") == bp["name"]
            and int(e["seq"]) > min_for_seg
            and int(e["seq"]) <= max_for_seg
        ]
        seg.sort(key=lambda e: int(e["seq"]))
        for ev in seg:
            if up_to_seq is not None and int(ev["seq"]) > up_to_seq:
                continue
            lineage.append(ev)
    lineage.sort(key=lambda e: int(e["seq"]))
    return lineage


def apply_event_to_state(state: Dict[str, Any], raw_ev: Dict[str, Any]) -> Dict[str, Any]:
    ev = upcast_event(raw_ev)
    p = ev.get("payload") or {}
    seq = int(ev["seq"])
    state["seq"] = seq
    etype = ev["type"]

    if etype == "NodeAdded":
        nid = str(p["id"])
        title = str(p.get("title") or "Untitled")
        summary = str(p.get("summary") or "")
        tags = list(p.get("tags") or [])
        embed_text = f"{title} {summary} {' '.join(tags)} {p.get('type', '')}"
        emb = p.get("embedding") if isinstance(p.get("embedding"), list) and len(p["embedding"]) > 0 else compute_local_embedding(embed_text)
        state["nodes"][nid] = {
            "id": nid,
            "ws": ev["ws"],
            "type": p.get("type", "note"),
            "title": title,
            "url": p.get("url"),
            "summary": summary,
            "x": float(p.get("x", 0)),
            "y": float(p.get("y", 0)),
            "topicId": str(p.get("topicId") or "repro_lab"),
            "tags": tags,
            "category": p.get("category"),
            "status": p.get("status", "enriched"),
            "pinned": bool(p.get("pinned", False)),
            "deleted": False,
            "contentHash": p.get("contentHash") or fnv_hash(embed_text, 12),
            "embedding": emb,
            "createdSeq": seq,
            "createdBy": ev["actor"],
            "untrusted": bool(p.get("untrusted", False)),
            "honesty": p.get("honesty", "real"),
            "breadcrumb": p.get("breadcrumb"),
            "notes": list(p.get("notes") or []),
            "meta": dict(p.get("meta") or {}),
        }
    elif etype == "NodeUpdated":
        nid = str(p.get("id", ""))
        node = state["nodes"].get(nid)
        if node:
            patch = p.get("patch") if isinstance(p.get("patch"), dict) else p
            for k in ("title", "summary", "status", "topicId", "url", "deleted", "category"):
                if k in patch and patch[k] is not None:
                    node[k] = patch[k]
            if isinstance(patch.get("meta"), dict):
                node["meta"] = {**node.get("meta", {}), **patch["meta"]}
            if "title" in patch or "summary" in patch:
                t = f"{node['title']} {node['summary']} {' '.join(node.get('tags', []))}"
                node["embedding"] = compute_local_embedding(t)
                node["contentHash"] = fnv_hash(f"{node['title']}|{node['summary']}", 12)
    elif etype == "NodeDeleted":
        nid = str(p.get("id", ""))
        if nid in state["nodes"]:
            state["nodes"][nid]["deleted"] = True
    elif etype == "NodeMoved":
        nid = str(p.get("id", ""))
        if nid in state["nodes"]:
            state["nodes"][nid]["x"] = float(p["x"])
            state["nodes"][nid]["y"] = float(p["y"])
    elif etype == "NodePinned":
        nid = str(p.get("id", ""))
        if nid in state["nodes"]:
            state["nodes"][nid]["pinned"] = bool(p.get("pinned"))
    elif etype == "NodeGrouped":
        tid = str(p.get("topicId", ""))
        for nid in p.get("nodeIds") or []:
            if nid in state["nodes"] and not state["nodes"][nid].get("pinned"):
                state["nodes"][nid]["topicId"] = tid
    elif etype == "NoteAdded":
        nid = str(p.get("nodeId", ""))
        node = state["nodes"].get(nid)
        if node:
            if p.get("removeNoteId"):
                node["notes"] = [n for n in node["notes"] if n.get("id") != str(p["removeNoteId"])]
            else:
                node["notes"].append(
                    {
                        "id": str(p.get("noteId") or f"note_{seq}"),
                        "text": str(p.get("text") or ""),
                        "author": ev["actor"],
                        "ts": ev["ts"],
                        "private": bool(p.get("private", False)),
                        "seq": seq,
                    }
                )
    elif etype == "TagAdded":
        nid = str(p.get("nodeId", ""))
        node = state["nodes"].get(nid)
        tag = str(p.get("tag") or "").strip().lower()
        if node and tag:
            if p.get("remove"):
                node["tags"] = [t for t in node["tags"] if t != tag]
            elif tag not in node["tags"]:
                node["tags"].append(tag)
    elif etype == "CategoryChanged":
        if isinstance(p.get("newCategory"), dict):
            nc = p["newCategory"]
            if not any(c["id"] == nc["id"] for c in state["customCategories"]):
                state["customCategories"].append(nc)
        nid = p.get("nodeId")
        if nid and nid in state["nodes"]:
            state["nodes"][nid]["category"] = p.get("category")
    elif etype == "EdgeSuggested":
        eid = str(p["id"])
        src = str(p["src"])
        dst = str(p["dst"])
        if p.get("clearRejection"):
            state["rejectedPairs"].pop(canonical_pair(src, dst), None)
        state["edges"][eid] = {
            "id": eid,
            "ws": ev["ws"],
            "src": src,
            "dst": dst,
            "type": p.get("type", "related"),
            "confidence": float(p.get("confidence", 0.72)),
            "provenance": p.get("provenance", "algorithm"),
            "state": p.get("state", "ghost"),
            "rationale": str(p.get("rationale") or "Suggested by hybrid similarity scorer."),
            "features": p.get("features"),
            "createdSeq": seq,
        }
    elif etype == "EdgeAccepted":
        eid = str(p.get("edgeId") or p.get("id"))
        edge = state["edges"].get(eid)
        if edge:
            edge["state"] = "accepted"
            edge["decidedSeq"] = seq
            edge["decidedBy"] = ev["actor"]
            if p.get("trainWeights") is not False and edge.get("features"):
                state["linkWeights"] = refit_link_weights(state["linkWeights"], edge["features"], True)
        elif p.get("src") and p.get("dst"):
            state["edges"][eid] = {
                "id": eid,
                "ws": ev["ws"],
                "src": str(p["src"]),
                "dst": str(p["dst"]),
                "type": p.get("type", "related"),
                "confidence": float(p.get("confidence", 1.0)),
                "provenance": p.get("provenance", "human"),
                "state": "accepted",
                "rationale": str(p.get("rationale") or "Manually linked by researcher."),
                "createdSeq": seq,
                "decidedSeq": seq,
                "decidedBy": ev["actor"],
            }
    elif etype == "EdgeRejected":
        eid = str(p.get("edgeId") or p.get("id"))
        edge = state["edges"].get(eid)
        if edge:
            edge["state"] = "rejected"
            edge["decidedSeq"] = seq
            edge["decidedBy"] = ev["actor"]
            state["rejectedPairs"][canonical_pair(edge["src"], edge["dst"])] = True
            if p.get("trainWeights") is not False and edge.get("features"):
                state["linkWeights"] = refit_link_weights(state["linkWeights"], edge["features"], False)
    elif etype == "EdgeEdited":
        eid = str(p.get("edgeId") or p.get("id"))
        edge = state["edges"].get(eid)
        if edge:
            for k in ("type", "rationale", "state"):
                if k in p and p[k] is not None:
                    edge[k] = p[k]
            if p.get("state") == "ghost":
                state["rejectedPairs"].pop(canonical_pair(edge["src"], edge["dst"]), None)
    elif etype == "TopicsRecomputed":
        for nid, tid in (p.get("assignments") or {}).items():
            node = state["nodes"].get(nid)
            if node and not node.get("pinned"):
                node["topicId"] = tid
    elif etype == "IntentProposed":
        intent = p.get("intent")
        if isinstance(intent, dict) and intent.get("id"):
            state["intents"][intent["id"]] = {**intent, "createdSeq": seq}
    elif etype == "IntentApproved":
        iid = str(p.get("intentId", ""))
        if iid in state["intents"]:
            state["intents"][iid].update(
                {"state": "approved", "resolvedSeq": seq, "resolvedBy": ev["actor"], "approvedVia": p.get("via", "web")}
            )
    elif etype == "IntentRejected":
        iid = str(p.get("intentId", ""))
        if iid in state["intents"]:
            state["intents"][iid].update(
                {"state": "rejected", "resolvedSeq": seq, "resolvedBy": ev["actor"], "approvedVia": p.get("via", "web")}
            )
    elif etype == "IntentRedirected":
        iid = str(p.get("intentId", ""))
        if iid in state["intents"]:
            state["intents"][iid].update(
                {
                    "state": "redirected",
                    "redirectInstruction": str(p.get("instruction") or ""),
                    "resolvedSeq": seq,
                    "resolvedBy": ev["actor"],
                }
            )
    elif etype == "IntentExecuted":
        iid = str(p.get("intentId", ""))
        if iid in state["intents"]:
            state["intents"][iid].update({"state": "executed", "resolvedSeq": seq})
    elif etype == "KillSwitch":
        state["killSwitchActive"] = bool(p.get("active"))
    elif etype == "AutonomyChanged":
        aid = str(p.get("agentId", ""))
        if p.get("autonomyLevel"):
            state["agentAutonomy"][aid] = p["autonomyLevel"]
    elif etype == "AgentPaused":
        aid = str(p.get("agentId", ""))
        if aid == "*":
            state["pausedAgents"].add("*")
        else:
            state["pausedAgents"].add(aid)
    elif etype == "AgentResumed":
        aid = str(p.get("agentId", ""))
        if aid == "*":
            state["pausedAgents"].clear()
        else:
            state["pausedAgents"].discard(aid)
    elif etype == "FixPatternSaved":
        fp = p.get("pattern")
        if isinstance(fp, dict) and fp.get("id"):
            state["fixPatterns"][fp["id"]] = {**fp, "lastUsedSeq": seq, "lastUsedTs": ev["ts"]}
    elif etype == "FixApplied":
        pid = str(p.get("pattern") or "")
        if pid in state["fixPatterns"]:
            state["fixPatterns"][pid]["successCount"] = int(state["fixPatterns"][pid].get("successCount", 0)) + 1
            state["fixPatterns"][pid]["lastUsedSeq"] = seq
            state["fixPatterns"][pid]["lastUsedTs"] = ev["ts"]
    elif etype == "RunFailed":
        nid = str(p.get("nodeId") or "")
        if nid in state["nodes"]:
            state["nodes"][nid]["meta"]["runStatus"] = "failed"
            state["nodes"][nid]["meta"]["errorSignature"] = p.get("signature")
    elif etype == "RunSucceeded":
        nid = str(p.get("nodeId") or "")
        if nid in state["nodes"]:
            healed = int(p.get("healedCount") or 0)
            state["nodes"][nid]["meta"]["runStatus"] = "healed" if healed > 0 else "succeeded"
    elif etype == "ResultComparedToPaper":
        cid = str(p.get("claimNodeId") or "")
        if cid in state["nodes"]:
            state["nodes"][cid]["meta"]["verdict"] = p.get("verdict", "partial")
    elif etype == "WorkspaceShared":
        if p.get("revokeId"):
            for link in state["shareLinks"]:
                if link["id"] == str(p["revokeId"]):
                    link["revoked"] = True
        elif p.get("link"):
            state["shareLinks"].insert(0, p["link"])

    return state


def compute_state_hash(state: Dict[str, Any]) -> str:
    node_sigs = []
    for n in sorted(state["nodes"].values(), key=lambda x: x["id"]):
        flag = "D" if n.get("deleted") else "A"
        tags = ",".join(n.get("tags") or [])
        meta = n.get("meta") or {}
        node_sigs.append(
            f"{n['id']}:{flag}:{round(float(n.get('x', 0)))},{round(float(n.get('y', 0)))}:"
            f"{n.get('topicId')}:{1 if n.get('pinned') else 0}:{tags}:{len(n.get('notes') or [])}:"
            f"{meta.get('verdict', '')}:{meta.get('runStatus', '')}"
        )
    edge_sigs = [
        f"{e['id']}:{e['state']}:{e['type']}"
        for e in sorted(state["edges"].values(), key=lambda x: x["id"])
    ]
    rejected_sig = ",".join(sorted(state["rejectedPairs"].keys()))
    fp_sigs = [
        f"{f['id']}:{f.get('successCount', 0)}"
        for f in sorted(state["fixPatterns"].values(), key=lambda x: x["id"])
    ]
    raw = (
        f"{state['seq']}#{'|'.join(node_sigs)}#{'|'.join(edge_sigs)}#"
        f"{rejected_sig}#{','.join(fp_sigs)}#{str(state['killSwitchActive']).lower()}"
    )
    return fnv_hash(raw, 16)


def make_empty_projection(ws: str, branch: str) -> Dict[str, Any]:
    return {
        "ws": ws,
        "branch": branch,
        "seq": 0,
        "maxSeq": 0,
        "nodes": {},
        "edges": {},
        "rejectedPairs": {},
        "customCategories": [],
        "intents": {},
        "fixPatterns": {},
        "linkWeights": {**DEFAULT_LINK_WEIGHTS},
        "killSwitchActive": False,
        "agentAutonomy": {},
        "pausedAgents": set(),
        "branches": [],
        "shareLinks": [],
    }


def serialize_projection(state: Dict[str, Any]) -> Dict[str, Any]:
    out = {**state}
    out["pausedAgents"] = sorted(list(state["pausedAgents"]))
    return out


def deserialize_projection(blob: Dict[str, Any]) -> Dict[str, Any]:
    out = {**blob}
    out["pausedAgents"] = set(blob.get("pausedAgents") or [])
    return out


def build_compensating_event(
    events: List[Dict[str, Any]],
    ws: str,
    branch: str,
    actor: str = "human:researcher",
) -> Optional[Dict[str, Any]]:
    own = sorted([e for e in events if e["ws"] == ws and e["branch"] == branch], key=lambda e: int(e["seq"]), reverse=True)
    compensated = {int(e["compensatesSeq"]) for e in own if e.get("compensatesSeq")}
    undoable = {
        "NodeAdded",
        "NodeMoved",
        "NodePinned",
        "NodeDeleted",
        "EdgeAccepted",
        "EdgeRejected",
        "NoteAdded",
        "TagAdded",
        "KillSwitch",
        "AutonomyChanged",
        "AgentPaused",
        "AgentResumed",
    }
    target = next(
        (e for e in own if not e.get("compensatesSeq") and int(e["seq"]) not in compensated and e["type"] in undoable),
        None,
    )
    if not target:
        return None

    t_seq = int(target["seq"])
    p = target.get("payload") or {}
    ts = utc_now_iso()
    ttype = target["type"]

    # Replay state strictly prior to target.seq
    lineage = get_branch_lineage(events, ws, branch, up_to_seq=t_seq - 1)
    before = make_empty_projection(ws, branch)
    for ev in lineage:
        apply_event_to_state(before, ev)

    base = {"ws": ws, "branch": branch, "actor": actor, "causation": t_seq, "intent": None, "ts": ts, "compensatesSeq": t_seq}
    if ttype == "NodeAdded":
        return {**base, "type": "NodeDeleted", "payload": {"id": p["id"], "reason": f"Undo seq #{t_seq}"}}
    if ttype == "NodeDeleted":
        return {**base, "type": "NodeUpdated", "payload": {"id": p["id"], "patch": {"deleted": False}}}
    if ttype == "NodeMoved":
        prev = before["nodes"].get(str(p["id"]))
        if not prev:
            return None
        return {**base, "type": "NodeMoved", "payload": {"id": p["id"], "x": prev["x"], "y": prev["y"]}}
    if ttype == "NodePinned":
        return {**base, "type": "NodePinned", "payload": {"id": p["id"], "pinned": not bool(p.get("pinned"))}}
    if ttype == "EdgeAccepted":
        eid = str(p.get("edgeId") or p.get("id"))
        prev = before["edges"].get(eid)
        return {**base, "type": "EdgeEdited", "payload": {"edgeId": eid, "state": prev["state"] if prev else "rejected"}}
    if ttype == "EdgeRejected":
        eid = str(p.get("edgeId") or p.get("id"))
        return {**base, "type": "EdgeEdited", "payload": {"edgeId": eid, "state": "ghost"}}
    if ttype == "NoteAdded":
        return {**base, "type": "NoteAdded", "payload": {"nodeId": p["nodeId"], "removeNoteId": p.get("noteId") or f"note_{t_seq}"}}
    if ttype == "TagAdded":
        return {**base, "type": "TagAdded", "payload": {"nodeId": p["nodeId"], "tag": p["tag"], "remove": not bool(p.get("remove"))}}
    if ttype == "KillSwitch":
        return {**base, "type": "KillSwitch", "payload": {"active": not bool(p.get("active"))}}
    if ttype == "AutonomyChanged":
        prev_lvl = before["agentAutonomy"].get(str(p.get("agentId")), "suggest")
        return {**base, "type": "AutonomyChanged", "payload": {"agentId": p["agentId"], "autonomyLevel": prev_lvl}}
    if ttype == "AgentPaused":
        return {**base, "type": "AgentResumed", "payload": {"agentId": p["agentId"]}}
    if ttype == "AgentResumed":
        return {**base, "type": "AgentPaused", "payload": {"agentId": p["agentId"]}}
    return None


class SQLiteLedgerStore:
    """Thread-safe SQLite WAL Research Ledger with FTS5 search, snapshots, and Fix Library."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS workspaces (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL,
                    created_ts TEXT NOT NULL,
                    default_branch TEXT NOT NULL DEFAULT 'main',
                    question_focus TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS events (
                    ws TEXT NOT NULL,
                    branch TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    actor TEXT NOT NULL,
                    type TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    causation INTEGER,
                    intent TEXT,
                    ts TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1,
                    command_id TEXT,
                    compensates_seq INTEGER,
                    PRIMARY KEY (ws, branch, seq)
                );

                CREATE UNIQUE INDEX IF NOT EXISTS idx_events_command_id
                    ON events (ws, branch, command_id)
                    WHERE command_id IS NOT NULL;

                CREATE TABLE IF NOT EXISTS snapshots (
                    ws TEXT NOT NULL,
                    branch TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    state_blob TEXT NOT NULL,
                    state_hash TEXT NOT NULL,
                    ts TEXT NOT NULL,
                    PRIMARY KEY (ws, branch, seq)
                );

                CREATE TABLE IF NOT EXISTS chunks (
                    id TEXT PRIMARY KEY,
                    ws TEXT NOT NULL,
                    node_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    text TEXT NOT NULL,
                    embedding_json TEXT NOT NULL
                );

                CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
                    node_id UNINDEXED,
                    ws UNINDEXED,
                    title,
                    text,
                    tags
                );

                CREATE TABLE IF NOT EXISTS fix_patterns (
                    id TEXT PRIMARY KEY,
                    ws TEXT NOT NULL,
                    signature_hash TEXT NOT NULL,
                    signature TEXT NOT NULL,
                    category TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    fix_diff TEXT NOT NULL,
                    preconditions_json TEXT NOT NULL,
                    success_count INTEGER NOT NULL DEFAULT 0,
                    failure_count INTEGER NOT NULL DEFAULT 0,
                    last_used_seq INTEGER NOT NULL DEFAULT 0,
                    last_used_ts TEXT NOT NULL,
                    requires_approval INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS llm_cache (
                    content_hash TEXT PRIMARY KEY,
                    output TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    provider TEXT NOT NULL,
                    recorded_at TEXT NOT NULL
                );
                """
            )

    def upsert_workspace(self, ws: Dict[str, Any]) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO workspaces (id, name, description, created_ts, default_branch, question_focus)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    description = excluded.description,
                    question_focus = excluded.question_focus
                """,
                (
                    ws["id"],
                    ws["name"],
                    ws.get("description", ""),
                    ws.get("createdTs") or utc_now_iso(),
                    ws.get("defaultBranch", "main"),
                    ws.get("questionFocus", ""),
                ),
            )

    def list_workspaces(self) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT * FROM workspaces ORDER BY created_ts DESC").fetchall()
            return [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "description": r["description"],
                    "createdTs": r["created_ts"],
                    "defaultBranch": r["default_branch"],
                    "questionFocus": r["question_focus"],
                }
                for r in rows
            ]

    def get_events(self, ws: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if ws:
                rows = conn.execute(
                    "SELECT * FROM events WHERE ws = ? ORDER BY seq ASC", (ws,)
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM events ORDER BY ws, seq ASC").fetchall()
            return [self._row_to_event(r) for r in rows]

    @staticmethod
    def _row_to_event(r: sqlite3.Row) -> Dict[str, Any]:
        ev: Dict[str, Any] = {
            "seq": int(r["seq"]),
            "ws": r["ws"],
            "branch": r["branch"],
            "actor": r["actor"],
            "type": r["type"],
            "payload": json.loads(r["payload_json"]),
            "causation": r["causation"],
            "intent": r["intent"],
            "ts": r["ts"],
            "version": int(r["version"]),
        }
        if r["command_id"] is not None:
            ev["commandId"] = r["command_id"]
        if r["compensates_seq"] is not None:
            ev["compensatesSeq"] = int(r["compensates_seq"])
        return ev

    def append_event(self, event_input: Dict[str, Any]) -> Tuple[Dict[str, Any], bool]:
        """Idempotent append to SQLite WAL ledger. Returns (appended_event, deduped)."""
        ws = str(event_input["ws"])
        branch = str(event_input.get("branch") or "main")
        command_id = event_input.get("commandId")

        with self._lock, self._connect() as conn:
            if command_id:
                existing = conn.execute(
                    "SELECT * FROM events WHERE ws = ? AND branch = ? AND command_id = ?",
                    (ws, branch, command_id),
                ).fetchone()
                if existing:
                    return self._row_to_event(existing), True

            all_ws_events = self.get_events(ws)
            lineage = get_branch_lineage(all_ws_events, ws, branch)
            max_lineage_seq = int(lineage[-1]["seq"]) if lineage else 0
            branches = collect_branches(all_ws_events, ws)
            bp = next((b for b in branches if b["name"] == branch), None)
            floor_seq = int(bp["forkedFromSeq"]) if bp else 0
            next_seq = int(event_input.get("seq") or (max(max_lineage_seq, floor_seq) + 1))

            # If explicit seq already exists (e.g. initial bulk sync), skip safely
            exists_seq = conn.execute(
                "SELECT * FROM events WHERE ws = ? AND branch = ? AND seq = ?",
                (ws, branch, next_seq),
            ).fetchone()
            if exists_seq:
                return self._row_to_event(exists_seq), True

            ev: Dict[str, Any] = {
                "seq": next_seq,
                "ws": ws,
                "branch": branch,
                "actor": event_input.get("actor", "human:researcher"),
                "type": event_input["type"],
                "payload": event_input.get("payload") or {},
                "causation": event_input.get("causation"),
                "intent": event_input.get("intent"),
                "ts": event_input.get("ts") or utc_now_iso(),
                "version": int(event_input.get("version") or 1),
            }
            if command_id:
                ev["commandId"] = command_id
            if event_input.get("compensatesSeq") is not None:
                ev["compensatesSeq"] = int(event_input["compensatesSeq"])

            conn.execute(
                """
                INSERT INTO events (
                    ws, branch, seq, actor, type, payload_json, causation, intent,
                    ts, version, command_id, compensates_seq
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ev["ws"],
                    ev["branch"],
                    ev["seq"],
                    ev["actor"],
                    ev["type"],
                    json.dumps(ev["payload"]),
                    ev["causation"],
                    ev["intent"],
                    ev["ts"],
                    ev["version"],
                    ev.get("commandId"),
                    ev.get("compensatesSeq"),
                ),
            )

            # Maintain FTS5 + vector read models and Fix Library read model on write
            self._project_write_models(conn, ev)

            if next_seq % SNAPSHOT_INTERVAL == 0:
                proj = self.project_workspace(ws, branch)
                self._save_snapshot_conn(conn, ws, branch, next_seq, proj)

            return ev, False

    def bulk_seed_events(self, workspaces: List[Dict[str, Any]], events: List[Dict[str, Any]]) -> int:
        with self._lock:
            for ws in workspaces:
                self.upsert_workspace(ws)
            inserted = 0
            for ev in sorted(events, key=lambda e: (e["ws"], int(e["seq"]))):
                _, deduped = self.append_event(ev)
                if not deduped:
                    inserted += 1
            return inserted

    def _project_write_models(self, conn: sqlite3.Connection, ev: Dict[str, Any]) -> None:
        etype = ev["type"]
        p = ev.get("payload") or {}
        ws = ev["ws"]

        if etype == "NodeAdded":
            nid = str(p["id"])
            title = str(p.get("title") or "Untitled")
            summary = str(p.get("summary") or "")
            tags = " ".join(p.get("tags") or [])
            meta = p.get("meta") or {}
            err_sig = str(meta.get("errorSignature") or "")
            full_text = f"{title} {summary} {err_sig} {p.get('type', '')}"
            emb = p.get("embedding") or compute_local_embedding(f"{full_text} {tags}")
            conn.execute("DELETE FROM chunks WHERE id = ?", (f"chk_{ws}_{nid}",))
            conn.execute(
                "INSERT INTO chunks (id, ws, node_id, title, text, embedding_json) VALUES (?, ?, ?, ?, ?, ?)",
                (f"chk_{ws}_{nid}", ws, nid, title, full_text, json.dumps(emb)),
            )
            conn.execute("DELETE FROM chunks_fts WHERE node_id = ? AND ws = ?", (nid, ws))
            conn.execute(
                "INSERT INTO chunks_fts (node_id, ws, title, text, tags) VALUES (?, ?, ?, ?, ?)",
                (nid, ws, title, full_text, tags),
            )
        elif etype == "NodeUpdated":
            nid = str(p.get("id") or "")
            patch = p.get("patch") if isinstance(p.get("patch"), dict) else p
            if patch.get("deleted"):
                conn.execute("DELETE FROM chunks WHERE node_id = ? AND ws = ?", (nid, ws))
                conn.execute("DELETE FROM chunks_fts WHERE node_id = ? AND ws = ?", (nid, ws))
            elif "title" in patch or "summary" in patch:
                row = conn.execute("SELECT title, text FROM chunks WHERE node_id = ? AND ws = ?", (nid, ws)).fetchone()
                if row:
                    title = str(patch.get("title") or row["title"])
                    text = str(patch.get("summary") or row["text"])
                    emb = compute_local_embedding(f"{title} {text}")
                    conn.execute(
                        "UPDATE chunks SET title = ?, text = ?, embedding_json = ? WHERE node_id = ? AND ws = ?",
                        (title, text, json.dumps(emb), nid, ws),
                    )
                    conn.execute(
                        "UPDATE chunks_fts SET title = ?, text = ? WHERE node_id = ? AND ws = ?",
                        (title, text, nid, ws),
                    )
        elif etype == "NodeDeleted":
            nid = str(p.get("id") or "")
            conn.execute("DELETE FROM chunks WHERE node_id = ? AND ws = ?", (nid, ws))
            conn.execute("DELETE FROM chunks_fts WHERE node_id = ? AND ws = ?", (nid, ws))
        elif etype == "NoteAdded":
            nid = str(p.get("nodeId") or "")
            note_txt = str(p.get("text") or "")
            if nid and note_txt and not p.get("removeNoteId"):
                row = conn.execute("SELECT text FROM chunks_fts WHERE node_id = ? AND ws = ?", (nid, ws)).fetchone()
                if row:
                    conn.execute(
                        "UPDATE chunks_fts SET text = ? WHERE node_id = ? AND ws = ?",
                        (f"{row['text']} {note_txt}", nid, ws),
                    )
        elif etype == "TagAdded":
            nid = str(p.get("nodeId") or "")
            tag = str(p.get("tag") or "").strip().lower()
            if nid and tag:
                row = conn.execute("SELECT tags FROM chunks_fts WHERE node_id = ? AND ws = ?", (nid, ws)).fetchone()
                if row:
                    tags_set = set((row["tags"] or "").split())
                    if p.get("remove"):
                        tags_set.discard(tag)
                    else:
                        tags_set.add(tag)
                    conn.execute(
                        "UPDATE chunks_fts SET tags = ? WHERE node_id = ? AND ws = ?",
                        (" ".join(sorted(tags_set)), nid, ws),
                    )
        elif etype == "FixPatternSaved":
            fp = p.get("pattern") or {}
            if fp.get("id"):
                conn.execute(
                    """
                    INSERT INTO fix_patterns (
                        id, ws, signature_hash, signature, category, summary, fix_diff,
                        preconditions_json, success_count, failure_count, last_used_seq,
                        last_used_ts, requires_approval
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        success_count = excluded.success_count,
                        last_used_seq = excluded.last_used_seq,
                        last_used_ts = excluded.last_used_ts
                    """,
                    (
                        fp["id"],
                        ws,
                        fp["signatureHash"],
                        fp["signature"],
                        fp["category"],
                        fp["summary"],
                        fp["fixDiff"],
                        json.dumps(fp.get("preconditions") or []),
                        int(fp.get("successCount") or 0),
                        int(fp.get("failureCount") or 0),
                        int(ev["seq"]),
                        ev["ts"],
                        1 if fp.get("requiresApproval") else 0,
                    ),
                )
        elif etype == "FixApplied":
            pid = str(p.get("pattern") or "")
            if pid:
                conn.execute(
                    "UPDATE fix_patterns SET success_count = success_count + 1, last_used_seq = ?, last_used_ts = ? WHERE id = ?",
                    (int(ev["seq"]), ev["ts"], pid),
                )

    def _save_snapshot_conn(
        self, conn: sqlite3.Connection, ws: str, branch: str, seq: int, state: Dict[str, Any]
    ) -> None:
        ser = serialize_projection(state)
        sh = compute_state_hash(state)
        conn.execute(
            """
            INSERT INTO snapshots (ws, branch, seq, state_blob, state_hash, ts)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(ws, branch, seq) DO UPDATE SET
                state_blob = excluded.state_blob,
                state_hash = excluded.state_hash,
                ts = excluded.ts
            """,
            (ws, branch, seq, json.dumps(ser), sh, utc_now_iso()),
        )

    def save_snapshot(self, ws: str, branch: str = "main") -> Dict[str, Any]:
        with self._lock, self._connect() as conn:
            proj = self.project_workspace(ws, branch)
            self._save_snapshot_conn(conn, ws, branch, proj["seq"], proj)
            return {
                "ws": ws,
                "branch": branch,
                "seq": proj["seq"],
                "stateHash": compute_state_hash(proj),
                "nodeCount": sum(1 for n in proj["nodes"].values() if not n.get("deleted")),
                "edgeCount": sum(1 for e in proj["edges"].values() if e.get("state") != "rejected"),
            }

    def project_workspace(
        self, ws: str, branch: str = "main", target_seq: Optional[int] = None, use_snapshot: bool = True
    ) -> Dict[str, Any]:
        all_events = self.get_events(ws)
        branches = collect_branches(all_events, ws)
        lineage = get_branch_lineage(all_events, ws, branch)
        max_seq = int(lineage[-1]["seq"]) if lineage else 0
        eff_seq = min(target_seq, max_seq) if target_seq is not None else max_seq

        state: Optional[Dict[str, Any]] = None
        start_seq = 0

        if use_snapshot:
            with self._lock, self._connect() as conn:
                snap = conn.execute(
                    "SELECT seq, state_blob FROM snapshots WHERE ws = ? AND branch = ? AND seq <= ? ORDER BY seq DESC LIMIT 1",
                    (ws, branch, eff_seq),
                ).fetchone()
                if snap:
                    state = deserialize_projection(json.loads(snap["state_blob"]))
                    start_seq = int(snap["seq"])

        if state is None:
            state = make_empty_projection(ws, branch)

        state["branches"] = branches
        for ev in lineage:
            s = int(ev["seq"])
            if s <= start_seq:
                continue
            if s > eff_seq:
                break
            apply_event_to_state(state, ev)
        state["maxSeq"] = max_seq
        return state

    def find_fix_pattern(self, ws: str, signature_hash: str, signature: str = "") -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM fix_patterns WHERE ws = ? AND (signature_hash = ? OR signature = ?) LIMIT 1",
                (ws, signature_hash, signature),
            ).fetchone()
            if not row:
                return None
            return {
                "id": row["id"],
                "signature": row["signature"],
                "signatureHash": row["signature_hash"],
                "category": row["category"],
                "summary": row["summary"],
                "fixDiff": row["fix_diff"],
                "preconditions": json.loads(row["preconditions_json"]),
                "successCount": int(row["success_count"]),
                "failureCount": int(row["failure_count"]),
                "lastUsedSeq": int(row["last_used_seq"]),
                "lastUsedTs": row["last_used_ts"],
                "requiresApproval": bool(row["requires_approval"]),
            }

    def list_fix_patterns(self, ws: str) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT * FROM fix_patterns WHERE ws = ? ORDER BY last_used_seq DESC", (ws,)).fetchall()
            return [
                {
                    "id": r["id"],
                    "signature": r["signature"],
                    "signatureHash": r["signature_hash"],
                    "category": r["category"],
                    "summary": r["summary"],
                    "fixDiff": r["fix_diff"],
                    "preconditions": json.loads(r["preconditions_json"]),
                    "successCount": int(r["success_count"]),
                    "failureCount": int(r["failure_count"]),
                    "lastUsedSeq": int(r["last_used_seq"]),
                    "lastUsedTs": r["last_used_ts"],
                    "requiresApproval": bool(r["requires_approval"]),
                }
                for r in rows
            ]

    def search_hybrid(self, ws: str, query: str, limit: int = 12) -> Dict[str, Any]:
        """Hybrid search using SQLite FTS5 BM25 + local 48-dim vector cosine similarity fused with RRF."""
        t0 = time.perf_counter()
        q = query.strip()
        with self._lock, self._connect() as conn:
            chunk_rows = conn.execute(
                "SELECT node_id, title, text, embedding_json FROM chunks WHERE ws = ?", (ws,)
            ).fetchall()
            if not q:
                hits = [
                    {
                        "nodeId": r["node_id"],
                        "title": r["title"],
                        "snippet": r["text"][:140],
                        "rrfScore": 0.0,
                        "bm25Rank": None,
                        "vecRank": None,
                    }
                    for r in chunk_rows[:limit]
                ]
                return {"hits": hits, "elapsedMs": round((time.perf_counter() - t0) * 1000, 2), "engine": "sqlite-fts5+vec"}

            # FTS5 safe token query
            safe_tokens = [tok for tok in "".join(c if c.isalnum() or c in "_-" else " " for c in q).split() if len(tok) >= 2]
            bm25_ranks: Dict[str, int] = {}
            if safe_tokens:
                fts_expr = " OR ".join(f'"{t}"*' for t in safe_tokens[:8])
                try:
                    fts_rows = conn.execute(
                        "SELECT node_id, bm25(chunks_fts) AS rank FROM chunks_fts WHERE ws = ? AND chunks_fts MATCH ? ORDER BY rank LIMIT ?",
                        (ws, fts_expr, limit * 3),
                    ).fetchall()
                    for idx, r in enumerate(fts_rows):
                        bm25_ranks[r["node_id"]] = idx + 1
                except sqlite3.OperationalError:
                    pass

            q_vec = compute_local_embedding(q)
            vec_scores: List[Tuple[str, float]] = []
            meta_map: Dict[str, Tuple[str, str]] = {}
            for r in chunk_rows:
                meta_map[r["node_id"]] = (r["title"], r["text"])
                emb = json.loads(r["embedding_json"])
                sim = cosine_similarity(q_vec, emb)
                if sim > 0.18:
                    vec_scores.append((r["node_id"], sim))
            vec_scores.sort(key=lambda x: x[1], reverse=True)
            vec_ranks: Dict[str, Tuple[int, float]] = {nid: (idx + 1, sc) for idx, (nid, sc) in enumerate(vec_scores)}

            k = 60
            candidates = set(bm25_ranks.keys()) | set(vec_ranks.keys())
            scored = []
            for nid in candidates:
                bm_r = bm25_ranks.get(nid)
                vc_info = vec_ranks.get(nid)
                if bm_r is None and vc_info and vc_info[1] < 0.34:
                    continue
                rrf = (1.0 / (k + bm_r) if bm_r else 0.0) + (1.0 / (k + vc_info[0]) if vc_info else 0.0)
                title, text = meta_map.get(nid, (nid, ""))
                scored.append(
                    {
                        "nodeId": nid,
                        "title": title,
                        "snippet": text[:140],
                        "rrfScore": round(rrf, 4),
                        "bm25Rank": bm_r,
                        "vecRank": vc_info[0] if vc_info else None,
                        "vecScore": round(vc_info[1], 3) if vc_info else 0.0,
                    }
                )
            scored.sort(key=lambda x: x["rrfScore"], reverse=True)
            return {
                "hits": scored[:limit],
                "elapsedMs": round((time.perf_counter() - t0) * 1000, 2),
                "totalScanned": len(chunk_rows),
                "engine": "sqlite-fts5+vec-rrf",
            }

    def get_llm_cache(self, content_hash: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM llm_cache WHERE content_hash = ?", (content_hash,)).fetchone()
            if not row:
                return None
            return {
                "output": row["output"],
                "confidence": float(row["confidence"]),
                "provider": row["provider"],
                "recordedAt": row["recorded_at"],
            }

    def put_llm_cache(self, content_hash: str, output: str, confidence: float, provider: str) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO llm_cache (content_hash, output, confidence, provider, recorded_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(content_hash) DO UPDATE SET
                    output = excluded.output,
                    confidence = excluded.confidence,
                    provider = excluded.provider,
                    recorded_at = excluded.recorded_at
                """,
                (content_hash, output, confidence, provider, utc_now_iso()),
            )
