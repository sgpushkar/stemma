"""FastAPI backend for Stemma: SQLite WAL ledger, CPU sandbox, ingest, search, WS stream."""
from __future__ import annotations

import os
import socket
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

import fitz
import torch
from fastapi import FastAPI, File, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from core.hashing import fnv_hash, sign_deep_link_token
from core.ledger_store import SQLiteLedgerStore, utc_now_iso
from exec.failures import FAILURE_MAP as FAILURE_BY_ID, INJECTED_FAILURES
from exec.sandbox import (
    extract_error_signature,
    run_self_heal_cycle,
    run_what_if_ablation_cpu,
)
from gateway.policy import validate_autonomy_change, verify_signed_intent_approval
from ingest.extractor import extract_file_bytes, extract_url_metadata
from integrations.exporters import export_bibtex, export_jsonld, export_markdown, export_pdf_bytes
from llm.router import LLMRouter

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB = ROOT_DIR / "data" / "stemma.db"
DIST_DIR = ROOT_DIR / "dist"


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


class WSHub:
    def __init__(self) -> None:
        self.rooms: Dict[str, Set[WebSocket]] = {}

    async def connect(self, ws_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self.rooms.setdefault(ws_id, set()).add(websocket)

    def disconnect(self, ws_id: str, websocket: WebSocket) -> None:
        conns = self.rooms.get(ws_id)
        if conns:
            conns.discard(websocket)

    async def broadcast(self, ws_id: str, message: Dict[str, Any]) -> None:
        conns = list(self.rooms.get(ws_id, set()))
        dead: List[WebSocket] = []
        for conn in conns:
            try:
                await conn.send_json(message)
            except Exception:
                dead.append(conn)
        for d in dead:
            self.disconnect(ws_id, d)


class WorkspaceCreateRequest(BaseModel):
    id: str
    name: str
    description: str = ""
    createdTs: Optional[str] = None
    defaultBranch: str = "main"
    questionFocus: str = ""


class LLMConfigRequest(BaseModel):
    mode: Optional[str] = None
    cloudCircuitOpen: Optional[bool] = None
    ollamaCircuitOpen: Optional[bool] = None


class SyncRequest(BaseModel):
    workspaces: List[Dict[str, Any]] = Field(default_factory=list)
    events: List[Dict[str, Any]] = Field(default_factory=list)
    reset: bool = False


class EventAppendRequest(BaseModel):
    ws: str
    branch: str = "main"
    actor: str = "human:researcher"
    type: str
    payload: Dict[str, Any] = Field(default_factory=dict)
    causation: Optional[int] = None
    intent: Optional[str] = None
    ts: Optional[str] = None
    commandId: Optional[str] = None
    compensatesSeq: Optional[int] = None


class UrlIngestRequest(BaseModel):
    url: str


class ExperimentRunRequest(BaseModel):
    failureId: str = "fail_cuda_import"
    fidelity: str = "L1"
    allowT3Auto: bool = False


class ExperimentResumeRequest(BaseModel):
    failureId: str
    fidelity: str = "L1"


class WhatIfRequest(BaseModel):
    lrMultiplier: float = 3.0


class IntentDecisionRequest(BaseModel):
    decision: str  # approve | reject | redirect
    via: str = "web"
    secondConfirmed: bool = False
    signedToken: Optional[str] = None
    instruction: Optional[str] = None


class AutonomyRequest(BaseModel):
    agentId: str
    autonomyLevel: str
    actor: str = "human:researcher"


def create_app(db_path: Optional[Path] = None) -> FastAPI:
    store = SQLiteLedgerStore(db_path or Path(os.environ.get("STEMMA_DB") or os.environ.get("RESEARCHGRAPH_DB") or DEFAULT_DB))
    llm_router = LLMRouter(store=store)
    hub = WSHub()

    app = FastAPI(title="Stemma API", version="0.2.0")
    app.state.store = store
    app.state.llm_router = llm_router
    app.state.hub = hub

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> Dict[str, Any]:
        return {
            "ok": True,
            "backend": "fastapi+sqlite-wal",
            "dbPath": str(store.db_path),
            "torchVersion": torch.__version__,
            "pymupdfVersion": getattr(fitz, "__version__", "installed"),
            "ollamaReachable": llm_router.check_ollama_available(),
            "llmMode": llm_router.mode,
            "lanIp": get_lan_ip(),
            "injectedFailureCount": len(INJECTED_FAILURES),
        }

    @app.post("/api/ws")
    def upsert_ws(req: WorkspaceCreateRequest) -> Dict[str, Any]:
        store.upsert_workspace(req.model_dump())
        return {"ok": True, "workspaces": store.list_workspaces()}

    @app.post("/api/llm/config")
    def update_llm_config(req: LLMConfigRequest) -> Dict[str, Any]:
        if req.mode in ("auto_chain", "ollama_local", "cassette_replay"):
            llm_router.mode = req.mode
        if req.cloudCircuitOpen is not None:
            llm_router.cloud_circuit_open = req.cloudCircuitOpen
        if req.ollamaCircuitOpen is not None:
            llm_router.ollama_circuit_open = req.ollamaCircuitOpen
        return {
            "mode": llm_router.mode,
            "cloudCircuitOpen": llm_router.cloud_circuit_open,
            "ollamaCircuitOpen": llm_router.ollama_circuit_open,
        }

    @app.post("/api/ws/sync")
    def sync_ledger(req: SyncRequest) -> Dict[str, Any]:
        existing = store.get_events()
        if req.reset or len(existing) == 0:
            if req.reset and store.db_path.exists():
                # Append-only rule for mutations; reset only clears demo DB when user clicks Reset Demo
                with store._lock, store._connect() as conn:
                    conn.executescript("DELETE FROM events; DELETE FROM snapshots; DELETE FROM chunks; DELETE FROM chunks_fts; DELETE FROM fix_patterns;")
            if req.events or req.workspaces:
                store.bulk_seed_events(req.workspaces, req.events)
        else:
            for ws in req.workspaces:
                store.upsert_workspace(ws)
        return {
            "workspaces": store.list_workspaces(),
            "events": store.get_events(),
            "eventCount": len(store.get_events()),
        }

    @app.get("/api/ws/{ws_id}/events")
    def list_events(ws_id: str, branch: str = "main", seq: Optional[int] = None) -> Dict[str, Any]:
        events = store.get_events(ws_id)
        proj = store.project_workspace(ws_id, branch=branch, target_seq=seq)
        return {"ws": ws_id, "events": events, "projectionSeq": proj["seq"], "maxSeq": proj["maxSeq"]}

    @app.post("/api/ws/{ws_id}/events")
    async def append_event(ws_id: str, req: EventAppendRequest) -> Dict[str, Any]:
        data = req.model_dump()
        data["ws"] = ws_id
        if data["type"] == "AutonomyChanged":
            proj = store.project_workspace(ws_id, req.branch)
            curr = proj["agentAutonomy"].get(str(req.payload.get("agentId", "")), "suggest")
            chk = validate_autonomy_change(req.actor, curr, str(req.payload.get("autonomyLevel", "")))
            if not chk["allowed"]:
                raise HTTPException(status_code=403, detail=chk["reason"])
        ev, deduped = store.append_event(data)
        if not deduped:
            await hub.broadcast(ws_id, {"kind": "ledger_event", "event": ev})
        return {"event": ev, "deduped": deduped}

    @app.post("/api/ws/{ws_id}/snapshot")
    def create_snapshot(ws_id: str, branch: str = "main") -> Dict[str, Any]:
        return store.save_snapshot(ws_id, branch=branch)

    @app.post("/api/ws/{ws_id}/ingest/file")
    async def ingest_file(ws_id: str, file: UploadFile = File(...)) -> Dict[str, Any]:
        raw = await file.read()
        if len(raw) > 25 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="File exceeds 25 MB local cap.")
        extracted = extract_file_bytes(file.filename or "upload.txt", raw)
        llm_res = llm_router.route(
            task=f"enrich:{file.filename}",
            prompt_version="reader.p2.4",
            content=extracted["summary"],
            fallback_output=extracted["summary"],
            untrusted=bool(extracted.get("untrusted")),
        )
        return {"extracted": extracted, "llm": llm_res}

    @app.post("/api/ws/{ws_id}/ingest/url")
    def ingest_url(ws_id: str, req: UrlIngestRequest) -> Dict[str, Any]:
        extracted = extract_url_metadata(req.url)
        llm_res = llm_router.route(
            task=f"enrich:{req.url[:40]}",
            prompt_version="reader.p2.4",
            content=extracted["summary"],
            fallback_output=extracted["summary"],
            untrusted=True,
        )
        return {"extracted": extracted, "llm": llm_res}

    @app.get("/api/ws/{ws_id}/search")
    def hybrid_search(ws_id: str, q: str = "", limit: int = Query(12, ge=1, le=50)) -> Dict[str, Any]:
        return store.search_hybrid(ws_id, q, limit=limit)

    @app.post("/api/ws/{ws_id}/experiments/run")
    def run_experiment(ws_id: str, req: ExperimentRunRequest) -> Dict[str, Any]:
        if req.fidelity == "L3":
            raise HTTPException(status_code=400, detail="L3 Remote adapter is interface-only (Planned).")
        spec = FAILURE_BY_ID.get(req.failureId, INJECTED_FAILURES[0])
        sig_h = fnv_hash(spec.signature, 10)
        known_fix = store.find_fix_pattern(ws_id, sig_h, spec.signature)

        cycle = run_self_heal_cycle(
            failure_id=spec.id,
            fidelity=req.fidelity,
            known_fix=known_fix,
            allow_t3_auto=req.allowT3Auto,
        )

        # Route real error trace through LLM router (semantic cache / cassette / Ollama)
        attempt1_err = (cycle["attempt1"] or {}).get("stderr") or []
        llm_diag = None
        if attempt1_err:
            llm_diag = llm_router.route(
                task=f"debug:{spec.id}",
                prompt_version="debugger.p3.2",
                content="\n".join(attempt1_err),
                cassette_key="debug_cuda" if spec.id == "fail_cuda_import" else None,
                fallback_output=spec.fix_summary,
            )

        return {
            "mode": cycle["mode"],
            "failureId": spec.id,
            "signature": spec.signature,
            "signatureHash": sig_h,
            "effectiveFidelity": cycle["effectiveFidelity"],
            "retries": cycle["retries"],
            "healedCount": cycle["healedCount"],
            "requiresT3Approval": spec.requires_t3_approval,
            "packageToInstall": spec.package_to_install,
            "fixSummary": spec.fix_summary,
            "fixDiff": spec.fix_diff,
            "metricDeltaNote": spec.metric_delta_note,
            "knownFix": known_fix,
            "attempt1": cycle["attempt1"],
            "attempt2": cycle["attempt2"],
            "errorLine": extract_error_signature(attempt1_err, spec.signature) if attempt1_err else None,
            "llmDiagnosis": llm_diag,
        }

    @app.post("/api/ws/{ws_id}/experiments/resume")
    def resume_experiment(ws_id: str, req: ExperimentResumeRequest) -> Dict[str, Any]:
        spec = FAILURE_BY_ID.get(req.failureId, INJECTED_FAILURES[0])
        cycle = run_self_heal_cycle(
            failure_id=spec.id,
            fidelity=req.fidelity,
            known_fix=None,
            allow_t3_auto=True,
        )
        return {
            "mode": cycle["mode"],
            "failureId": spec.id,
            "signatureHash": cycle["sigHash"],
            "effectiveFidelity": cycle["effectiveFidelity"],
            "attempt2": cycle["attempt2"],
        }

    @app.post("/api/ws/{ws_id}/experiments/what-if")
    def run_what_if(ws_id: str, req: WhatIfRequest) -> Dict[str, Any]:
        ablation = run_what_if_ablation_cpu(req.lrMultiplier)
        llm_res = llm_router.route(
            task=f"diff_explainer:lr_{req.lrMultiplier}x",
            prompt_version="comp.p1.2",
            content=ablation["summary"],
            cassette_key="explain_lr_diff",
            fallback_output=ablation["summary"],
        )
        return {**ablation, "llm": llm_res}

    @app.get("/api/ws/{ws_id}/intents")
    def get_intents(ws_id: str, state: Optional[str] = None, branch: str = "main") -> Dict[str, Any]:
        proj = store.project_workspace(ws_id, branch=branch)
        intents = list(proj["intents"].values())
        if state:
            intents = [i for i in intents if i.get("state") == state]
        return {"ws": ws_id, "intents": intents}

    @app.post("/api/ws/{ws_id}/intents/{intent_id}/sign")
    def sign_intent(ws_id: str, intent_id: str) -> Dict[str, Any]:
        exp_iso = (datetime.now(timezone.utc) + timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ")
        tok = sign_deep_link_token(intent_id, ws_id, exp_iso)
        return {"intentId": intent_id, "signedToken": tok, "tokenExpiresAt": exp_iso}

    @app.post("/api/ws/{ws_id}/intents/{intent_id}/decide")
    async def decide_intent(ws_id: str, intent_id: str, req: IntentDecisionRequest, branch: str = "main") -> Dict[str, Any]:
        proj = store.project_workspace(ws_id, branch=branch)
        intent = proj["intents"].get(intent_id)
        if not intent:
            raise HTTPException(status_code=404, detail=f"Intent {intent_id} not found.")
        if intent.get("state") != "pending":
            raise HTTPException(status_code=409, detail=f"Intent {intent_id} already {intent.get('state')}.")

        actor = "human:researcher" if req.via == "web" else f"human:researcher({req.via})"
        if req.decision == "approve":
            ver = verify_signed_intent_approval(
                intent,
                ws_id,
                provided_token=req.signedToken,
                second_confirmed=req.secondConfirmed,
            )
            if not ver["ok"]:
                raise HTTPException(status_code=403, detail=ver["reason"])

            ev, _ = store.append_event(
                {
                    "ws": ws_id,
                    "branch": branch,
                    "actor": actor,
                    "type": "IntentApproved",
                    "payload": {"intentId": intent_id, "via": req.via, "tier": intent.get("tier")},
                    "intent": intent_id,
                }
            )
            await hub.broadcast(ws_id, {"kind": "ledger_event", "event": ev})

            exec_ev, _ = store.append_event(
                {
                    "ws": ws_id,
                    "branch": branch,
                    "actor": "system",
                    "type": "IntentExecuted",
                    "payload": {"intentId": intent_id},
                    "causation": ev["seq"],
                    "intent": intent_id,
                }
            )
            await hub.broadcast(ws_id, {"kind": "ledger_event", "event": exec_ev})
            return {"ok": True, "approvedEvent": ev, "executedEvent": exec_ev}

        if req.decision == "reject":
            ev, _ = store.append_event(
                {
                    "ws": ws_id,
                    "branch": branch,
                    "actor": actor,
                    "type": "IntentRejected",
                    "payload": {"intentId": intent_id, "via": req.via},
                    "intent": intent_id,
                }
            )
            await hub.broadcast(ws_id, {"kind": "ledger_event", "event": ev})
            return {"ok": True, "rejectedEvent": ev}

        if req.decision == "redirect":
            ev, _ = store.append_event(
                {
                    "ws": ws_id,
                    "branch": branch,
                    "actor": actor,
                    "type": "IntentRedirected",
                    "payload": {"intentId": intent_id, "instruction": req.instruction or ""},
                    "intent": intent_id,
                }
            )
            await hub.broadcast(ws_id, {"kind": "ledger_event", "event": ev})
            return {"ok": True, "redirectedEvent": ev}

        raise HTTPException(status_code=400, detail="Invalid decision")

    @app.get("/api/ws/{ws_id}/export")
    def export_workspace(
        ws_id: str,
        fmt: str = "md",
        branch: str = "main",
        redact: bool = True,
    ) -> Response:
        proj = store.project_workspace(ws_id, branch=branch)
        ws_list = store.list_workspaces()
        ws_meta = next((w for w in ws_list if w["id"] == ws_id), {"id": ws_id, "name": ws_id, "description": ""})
        if fmt == "md":
            return PlainTextResponse(export_markdown(proj, ws_meta, redact_private=redact), media_type="text/markdown")
        if fmt == "bib":
            return PlainTextResponse(export_bibtex(proj), media_type="application/x-bibtex")
        if fmt == "jsonld":
            return PlainTextResponse(export_jsonld(proj, ws_meta, redact_private=redact), media_type="application/ld+json")
        if fmt == "pdf":
            pdf = export_pdf_bytes(proj, ws_meta, redact_private=redact)
            return Response(
                content=pdf,
                media_type="application/pdf",
                headers={"Content-Disposition": f'attachment; filename="{ws_id}-{branch}-seq{proj["seq"]}.pdf"'},
            )
        raise HTTPException(status_code=400, detail="Unsupported format. Use md, bib, jsonld, or pdf.")

    @app.websocket("/api/ws/{ws_id}/stream")
    async def ws_stream(websocket: WebSocket, ws_id: str) -> None:
        await hub.connect(ws_id, websocket)
        try:
            await websocket.send_json({"kind": "connected", "ws": ws_id, "ts": utc_now_iso()})
            while True:
                msg = await websocket.receive_text()
                if msg == "ping":
                    await websocket.send_json({"kind": "pong", "ts": utc_now_iso()})
        except WebSocketDisconnect:
            hub.disconnect(ws_id, websocket)

    # Serve built Vite app when dist/ exists (single-command production / demo server)
    if (DIST_DIR / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets") if (DIST_DIR / "assets").exists() else None

        @app.get("/{full_path:path}")
        def serve_spa(full_path: str) -> FileResponse:
            candidate = DIST_DIR / full_path
            if full_path and candidate.exists() and candidate.is_file():
                return FileResponse(str(candidate))
            return FileResponse(str(DIST_DIR / "index.html"))

    return app


app = create_app()

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("apps.api.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "8000")), reload=False)
