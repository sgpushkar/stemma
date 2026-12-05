# How Stemma Works (Architecture Guide)

Stemma is built around one simple rule: **every change is recorded as an event in an append-only log, and everything you see on screen is built from that log.**

---

## The Big Picture (7 Simple Layers)

```text
1. UI & Canvas        Graph, Topic, and List views · Agent Rail · Timeline Slider · Phone Page
2. Live Sync          WebSocket updates across browser tabs & phone · Local browser backup
3. Core Features      File/URL Importer · Auto-Clustering · Hybrid Search · MD/BibTeX/PDF Export
4. Agent System       9-Agent Guild · Smart Task Router · Safety Gateway · MCP Tools
5. Safe Sandbox       Offline CPU Python runner · Self-healing loop · "What-If" comparisons
6. AI Layer           3-step fallback (Cloud -> Local Ollama -> Saved Cassettes) · Safety Fences
7. Storage            Append-only SQLite ledger · Search index · Fix Library memory
```

---

## 1. Git-Style Research Ledger (`core/ledger_store.py`)

**Why it matters:** Normal note apps overwrite your work. Stemma saves every action (adding a paper, moving a card, accepting a link, running code) as a numbered event in SQLite (`events` table).

- **Time-Travel:** Dragging the bottom timeline slider simply replays events up to step `N`, letting you watch how an idea evolved.
- **Zero-Copy Branches:** Creating a *"What-If"* branch doesn't duplicate your project. It just stores a pointer (`forkedFromSeq`) saying *"start from main at step #N, then add these new experiments."*
- **Safe Undo:** Pressing `Ctrl+Z` appends a *reverse* event (e.g., hiding a node or moving it back) rather than erasing history.
- **Duplicate Protection:** Every action carries a `commandId`, so retrying a request never creates duplicate entries.

---

## 2. Smart Importing & "Ghost" Links (`ingest/extractor.py`, `src/core/organizer.ts`)

**Why it matters:** Pasting 10 links shouldn't dump an unorganized wall of text on your screen.

1. **Instant Card + Breadcrumb:** Dropping a file or URL creates a node immediately with a breadcrumb explaining *why* you opened it.
2. **Real Local Parsing:**
   - **PDFs** are read with `PyMuPDF` (extracts title, author, page count, and abstract).
   - **Python files** are inspected with `ast` (lists classes, functions, and imports).
   - **CSVs / Datasets** are sniffed with `pandas` (counts rows, columns, and data types).
   - **Web links** are fetched safely and wrapped in `<UNTRUSTED_DATA>` tags so malicious webpage text can never trick the AI into running commands.
3. **Automatic Topic Clusters:** Related items group into soft-colored topic regions. If you **Pin** a card, auto-clustering will never move it.
4. **Ghost Links (Dashed Lines):** AI-suggested connections start as **dashed ghost edges** with a confidence score and reason.
   - Click **Accept** → turns solid and teaches the link scorer what you find useful.
   - Click **Reject** → disappears forever and never comes back.

---

## 3. Fast Hybrid Search (`core/ledger_store.py`, `src/core/search.ts`)

**Why it matters:** Exact keyword search misses synonyms; pure AI search misses exact error codes like `torch.cuda`.

Stemma combines **both**:
- **Keyword matching** (SQLite FTS5 BM25) finds exact paper titles, error messages, and tags.
- **Meaning matching** (48-dimension local CPU vector similarity) finds related concepts.
- Both rankings are blended together (`Reciprocal Rank Fusion`), and clicking any result smoothly flies the camera right to that node.

---

## 4. The Action Gateway ("Holding the Leash") (`gateway/policy.py`)

**Why it matters:** You should never have to worry about an AI agent deleting files, spending money, or installing unknown packages behind your back.

Every agent action is checked against **5 risk tiers**:

| Risk Tier | Example Action | Who Approves? |
| --- | --- | --- |
| **T0 · Read** | Reading a node or searching | Automatic |
| **T1 · Suggest** | Proposing a dashed ghost link or tag | Auto (or click to approve, depending on agent dial) |
| **T2 · Run Safely** | Running code inside the offline CPU sandbox | Auto within budget, else asks you |
| **T3 · Change Env** | Installing a Python package or editing your code | **Always asks you + 2nd confirmation** |
| **T4 · High Risk** | Deleting, publishing, or sharing externally | **Always asks you + 2nd confirmation** |

**Built-in safety guarantees:**
- **Agents cannot promote themselves:** Only a human can raise an agent's autonomy dial.
- **Global Kill Switch:** One click in the top bar stops every agent immediately, while your canvas, notes, and search keep working offline.
- **Live Phone Approval (`/?phone=1`):** Pending `T3` requests include a signed deep link so you can approve or reject them from another tab or your phone.

---

## 5. Self-Healing Code Sandbox (`exec/sandbox.py`, `exec/benchmark_template.py`)

**Why it matters:** Research code from GitHub often breaks on a normal laptop (missing GPUs, wrong package versions, memory limits).

- **Offline Sandbox:** Code runs in a temporary folder with outbound internet disabled (`RG_NO_NETWORK=1` blocks external network sockets).
- **Honest Result Badges:** Because a laptop CPU runs scaled-down tests (`L0 Smoke` or `L1 Reduced`), the UI always labels them **`Scaled result`**—never pretending it's a full cluster run.
- **Fix Library Memory:**
  1. **First crash:** The Debugger catches the error traceback, applies a fix (or asks you via `T3` approval if it changes code/packages), reruns up to 3 tries, and saves the fix pattern.
  2. **Second run:** Before running, Stemma checks the Fix Library. If it recognizes the error signature, it applies the fix immediately and finishes with **0 crashes**.

---

## 6. Offline-Safe AI Router (`llm/router.py`)

To guarantee the app never breaks during a demo or on airplane Wi-Fi, AI requests follow a strict fallback chain:

1. **Semantic Cache (SQLite)** — Instant answer if we saw the same prompt before.
2. **Cloud Free-Tier** (optional, if API key provided) → if rate-limited or offline, falls back to:
3. **Local Ollama** (if running on your laptop) → if not running, falls back to:
4. **Saved Cassettes (`demo/cassettes.json`)** — Deterministic offline responses.
