"""MCP Server exposing `stemma://ws/{id}` workspace tools & resources."""
from __future__ import annotations

import json
import os
from pathlib import Path

try:
    from mcp.server.mcpserver import MCPServer as _MCPServer
except ImportError:
    from mcp.server.fastmcp import FastMCP as _MCPServer

from core.ledger_store import SQLiteLedgerStore, utc_now_iso

DB_PATH = Path(os.environ.get("STEMMA_DB") or os.environ.get("RESEARCHGRAPH_DB") or (Path(__file__).resolve().parent.parent / "data" / "stemma.db"))

mcp = _MCPServer("Stemma")


def _store() -> SQLiteLedgerStore:
    return SQLiteLedgerStore(DB_PATH)


@mcp.resource("stemma://ws/{ws_id}")
def workspace_resource(ws_id: str) -> str:
    store = _store()
    proj = store.project_workspace(ws_id, "main")
    nodes = [
        {"id": n["id"], "type": n["type"], "title": n["title"], "topicId": n["topicId"], "tags": n["tags"]}
        for n in proj["nodes"].values()
        if not n.get("deleted")
    ]
    return json.dumps({"ws": ws_id, "seq": proj["seq"], "nodeCount": len(nodes), "nodes": nodes}, indent=2)


@mcp.tool()
def search_workspace(ws_id: str, query: str, limit: int = 8) -> str:
    """Run SQLite FTS5 BM25 + vector RRF hybrid search across a Stemma workspace."""
    res = _store().search_hybrid(ws_id, query, limit=limit)
    return json.dumps(res, indent=2)


@mcp.tool()
def list_fix_library(ws_id: str) -> str:
    """Return all saved self-healing Fix Library patterns for a workspace."""
    return json.dumps(_store().list_fix_patterns(ws_id), indent=2)


@mcp.tool()
def get_ledger_tail(ws_id: str, limit: int = 15) -> str:
    """Return the latest immutable events from the SQLite WAL Research Ledger."""
    events = _store().get_events(ws_id)[-limit:]
    return json.dumps(events, indent=2)


@mcp.tool()
def propose_note_intent(ws_id: str, node_id: str, note_text: str, agent_id: str = "agent:mcp_client@v1") -> str:
    """Propose a T1 Annotate intent through the Action Gateway (never mutates state directly)."""
    store = _store()
    iid = f"int_mcp_{abs(hash(note_text)) % 100000}"
    ev, _ = store.append_event(
        {
            "ws": ws_id,
            "branch": "main",
            "actor": agent_id,
            "type": "IntentProposed",
            "payload": {
                "intent": {
                    "id": iid,
                    "ws": ws_id,
                    "agentId": agent_id,
                    "agentRole": "synthesizer",
                    "action": "annotate",
                    "title": f"MCP annotation on {node_id}",
                    "why": note_text,
                    "evidence": "Submitted via MCP stemma://ws resource",
                    "tier": "T1",
                    "costEstimate": "0.00 USD",
                    "preview": note_text,
                    "commandType": "NoteAdded",
                    "commandPayload": {"nodeId": node_id, "text": note_text},
                    "state": "pending",
                    "requiresSecondConfirm": False,
                    "ts": utc_now_iso(),
                }
            },
            "intent": iid,
        }
    )
    return json.dumps({"proposed": True, "seq": ev["seq"], "intentId": iid})


if __name__ == "__main__":
    mcp.run()
