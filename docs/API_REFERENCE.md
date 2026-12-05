# API, WebSocket & MCP Reference

> **Default Server:** `http://127.0.0.1:8000`  
> When using `npm run dev`, Vite automatically proxies all `/api/*` and WebSocket requests to port `8000`.

---

## 1. System Status & AI Settings

- **`GET /api/health`** — Checks that the backend is alive and returns SQLite path, PyTorch & PyMuPDF versions, Ollama status, and your LAN IP (used for opening `/?phone=1` on a real phone).
- **`POST /api/llm/config`** — Switches AI mode (`auto_chain`, `ollama_local`, or `cassette_replay`) or toggles circuit breakers.

---

## 2. Workspaces & Event History

- **`POST /api/ws`** — Creates or updates workspace info in SQLite.
- **`POST /api/ws/sync`** — Syncs initial demo workspaces/events on startup (or resets the demo database when `reset: true`).
- **`GET /api/ws/{ws_id}/events?branch=main&seq=`** — Lists events for a workspace and optionally projects the state at a historical sequence number `seq`.
- **`POST /api/ws/{ws_id}/events`** — Appends a new event idempotently (ignores duplicates with the same `commandId`), blocks agents trying to raise their own autonomy (`403`), and broadcasts the event to all open tabs over WebSocket.
- **`POST /api/ws/{ws_id}/snapshot?branch=main`** — Saves a snapshot checksum for fast replay verification.

---

## 3. Importing & Searching

- **`POST /api/ws/{ws_id}/ingest/file`** — Upload any `.pdf`, `.py`, `.csv`, `.tsv`, `.parquet`, `.md`, or `.txt` file. Uses **PyMuPDF**, Python **`ast`**, or **`pandas`** locally to extract metadata and summary text.
- **`POST /api/ws/{ws_id}/ingest/url`** — Pass `{"url": "..."}` to fetch webpage/arXiv metadata safely (wrapped in `<UNTRUSTED_DATA>` fences) with clean offline fallback.
- **`GET /api/ws/{ws_id}/search?q=...&limit=12`** — Runs SQLite FTS5 keyword search + local vector similarity search blended with Reciprocal Rank Fusion.

---

## 4. Running Experiments & "What-If" Branches

- **`POST /api/ws/{ws_id}/experiments/run`** — Runs `{"failureId": "fail_cuda_import", "fidelity": "L1"}` inside the offline PyTorch CPU sandbox.
  - If the failure signature is already in the **Fix Library**, it pre-heals and passes with `0` retries (`mode: "fix_library_hit"`).
  - If the fix requires installing a package or editing user code, it pauses (`mode: "awaiting_t3_approval"`).
  - Otherwise it heals on retry 2 and saves the fix pattern (`mode: "healed_on_retry"`).
- **`POST /api/ws/{ws_id}/experiments/resume`** — Resumes a paused `T3` experiment after human approval.
- **`POST /api/ws/{ws_id}/experiments/what-if`** — Pass `{"lrMultiplier": 3.0}` to run a real CPU baseline vs. modified learning-rate experiment plus a warmup ablation.

---

## 5. Approval Queue & Live Updates

- **`GET /api/ws/{ws_id}/intents?state=pending&branch=main`** — Lists pending or resolved agent requests.
- **`POST /api/ws/{ws_id}/intents/{intent_id}/sign`** — Creates a 15-minute signed HMAC-SHA256 token for remote mobile approval.
- **`POST /api/ws/{ws_id}/intents/{intent_id}/decide`** — Approves, rejects, or redirects an intent (enforcing signature & 2nd confirmation for `T3/T4`), then broadcasts live via WebSocket.
- **`WS /api/ws/{ws_id}/stream`** — WebSocket stream pushing live events to the desktop canvas and phone view.

---

## 6. Exporting Reports & MCP Server

- **`GET /api/ws/{ws_id}/export?fmt=md&branch=main&redact=true`** — Downloads a report in **`md`** (Markdown), **`bib`** (BibTeX), **`jsonld`** (JSON-LD), or **`pdf`** (binary ReportLab PDF), with private notes redacted by default.
- **MCP Server (`python -m integrations.mcp_server`):** Exposes workspace resource `stemma://ws/{ws_id}` and tools `search_workspace`, `list_fix_library`, `get_ledger_tail`, and `propose_note_intent`.
