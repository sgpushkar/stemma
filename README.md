# Stemma

**Git for ideas, a guild of agents that learns with every task, and a researcher who always holds the leash.**  
*Named after stemmatology — the science of tracing branching lineages of manuscripts and ideas.*  
*Built for Navutkarsh × LEO Hackathon 2026 (Problem Statement 03)*

---

## The Problem We Are Solving

Every research project starts the same messy way:
- **40 open browser tabs** and no memory of *why* you opened tab #27.
- **Notes, PDFs, code, and datasets scattered** across folders with no shared map.
- **Paper code that crashes** the moment you try to run it on a laptop without a GPU.
- **AI assistants that feel risky or opaque** — silently editing files, hallucinating links, or repeating the same errors.

## How Stemma Fixes It

Stemma turns messy exploration into one calm, visual workspace on your own laptop:

1. **Everything lives on one visual canvas** — Drop in a PDF, paste an arXiv link, upload a Python file or CSV, or jot down a note. Everything is saved with a breadcrumb (*"opened while investigating..."*), grouped automatically into topic clusters, and linked with **dashed "ghost" suggestions** that only become solid facts when you click **Accept**.
2. **Git-style history & "What-If" branches** — Every change is recorded in an undoable timeline. Drag the bottom **time-travel slider** to replay your entire research journey, or fork a **What-If branch** (like *"what if learning rate is 3×?"*) without duplicating files.
3. **Code that fixes itself — and remembers** — Run paper experiments directly on your laptop CPU. When code hits a crash (like a missing GPU or out-of-memory error), our Debugger diagnoses it, patches it, reruns it, and saves the fix to a **Fix Library** so the same crash never happens twice.
4. **You hold the leash** — Agents can read and suggest on their own, but installing packages or editing your code pauses in an **Approval Queue** (with a **Kill Switch** in the top bar and **live mobile phone approval** at `/?phone=1`).

> **100% Local-First:** Works on a regular laptop CPU with no GPU, no cloud account, and even with Wi-Fi turned off.

---

## Try It in 30 Seconds

### 1. Start the app (one command)
```bash
python start_prototype.py
```
This builds the UI (if needed) and starts everything locally at:
- **Main Workspace:** `http://127.0.0.1:8000`
- **Mobile Phone Approval Page:** `http://127.0.0.1:8000/?phone=1`

### 2. Click through the built-in 5-Minute Tour
1. Click **Demo** in the top bar to open the guided walkthrough dock.
2. Preview the **40 messy tabs**, ingest a paper, and accept two **dashed ghost links** to watch them turn solid.
3. Switch to the **Repro** tab on the right and run an experiment — watch it hit an injected crash, heal itself, and then **skip the crash completely** when you run it a second time.
4. Press `⌘K` (or `Ctrl+K`) and type **`what if lr is 3x`** to fork a branch, run a CPU experiment, and see why the result changed.
5. Open **Phone Inbox** (or `/?phone=1` in another tab) to approve a pending package install live.
6. Drag the **Timeline Scrubber** at the bottom to watch your whole workspace evolve, then click **Export** to save Markdown, BibTeX, JSON-LD, or a PDF report.

---

## Keyboard Shortcuts & Tips

| Shortcut | What it does |
| --- | --- |
| `Ctrl+K` / `⌘K` | Search everything or type plain-English commands (e.g. `"what if lr is 3x"`) |
| `1` / `2` / `3` | Switch between **Graph**, **Topic**, and **List** views (keeps your selection!) |
| `Space` | Play / Pause timeline replay |
| `F` | Fit the whole graph on screen |
| `Ctrl+Z` / `⌘Z` | Undo the last action safely without erasing history |

---

## Deploy to Vercel

Stemma's full visual workspace (step-by-step walkthrough, graph/topic/list views, ghost links, Fix Library self-healing demo, timeline scrubbing, exports, and cross-tab `/?phone=1` approvals) works directly as a static Vite app on Vercel with zero configuration:

1. Push this repo to GitHub (`git push -u origin main`).
2. In Vercel, click **Add New → Project** and import `sgpushkar/stemma`.
3. Leave all settings at default — [`vercel.json`](vercel.json) and [`.vercelignore`](.vercelignore) automatically build the Vite frontend (`npm run build` → `dist/`) and ignore the Python/PyTorch backend files.
4. *(Optional)* If you host the FastAPI backend separately (e.g. on Railway, Render, or Fly.io), add the environment variable `VITE_API_BASE_URL=https://your-backend-url` in Vercel Project Settings to enable SQLite + real PyTorch CPU sandbox execution from the hosted UI.

---

## Development Setup (Optional)

If you want hot-reloading while editing the React UI:

```bash
# Terminal 1 — Backend API, SQLite ledger & CPU sandbox
python -m uvicorn apps.api.main:app --host 0.0.0.0 --port 8000

# Terminal 2 — Frontend Vite dev server
npm install
npm run dev
```

To run the optional MCP server (for connecting external AI tools to a workspace):
```bash
python -m integrations.mcp_server
```

---

## How It's Organized

```text
researchgraph-build-specification/
├── start_prototype.py     One-command launcher for the full prototype
├── apps/api/              FastAPI backend + WebSocket live updates
├── core/                  Append-only SQLite ledger, search index & hashing
├── exec/                  Isolated CPU sandbox + self-healing benchmark
├── ingest/                PDF (PyMuPDF), Python code, CSV & web extractors
├── gateway/               Safety tiers, permission rules & signed phone links
├── llm/                   Offline-safe LLM fallback (Cloud -> Ollama -> Cassettes)
├── integrations/          Markdown / BibTeX / JSON-LD / PDF exporters & MCP server
├── src/                   React + TypeScript + Tailwind visual workspace & PWA
├── demo/                  Saved replay cassettes & automated 5-minute demo check
├── tests/                 Automated test suite (16 tests)
└── docs/                  Guides, architecture, API reference & test details
```

---

## Honest Disclosure: What Is Real vs. Simulated

We label anything simulated, seeded, or planned directly inside the UI (**Honesty** modal) and below:

| Part of the System | Status | What Actually Happens |
| --- | --- | --- |
| **Canvas, Timeline, Branches & Undo** | **Real** | Saved to an append-only SQLite database; replaying or undoing never deletes history. |
| **File Import, Search & Exports** | **Real** | Real PDF (`PyMuPDF`), Python (`ast`), and CSV (`pandas`) parsing; hybrid text + semantic search; real Markdown, BibTeX, JSON-LD, and PDF downloads. |
| **Safety Gateway & Phone Approvals** | **Real** | Hard permission checks, Kill Switch, and signed deep links that update the desktop canvas live over WebSocket. |
| **CPU Experiments & Self-Healing** | **Real + Injected Failures** | Runs a real PyTorch CPU mini-model in an isolated offline subprocess; 10 deliberate failure modes test self-healing and Fix Library memory. |
| **9-Agent Guild** | **4 Real / 5 Simulated** | Reader, Env Builder, Runner, and Debugger run real backend/ledger actions; Synthesizer, Claim Extractor, Librarian, Comparator, and Critic use deterministic replay cassettes. |
| **Agent Learning Curve** | **Seeded History + Live** | Real bandit routing algorithm running on 12 starter trials plus your live actions in the app. |
| **Cloud Compute (Colab / Kaggle)** | **Planned** | Shown as an interface placeholder (`L3`) for future remote GPU execution. |

---

## Why Not Just Obsidian + a Chatbot?

| Feature | Stemma | Obsidian + Chat | Zotero | AutoGPT |
| --- | --- | --- | --- | --- |
| Undoable history & time-travel | **Yes** | No | No | No |
| Zero-copy "What-If" branches | **Yes** | Manual copies | No | No |
| Runs code & shows results on graph | **Yes** | No | No | No labels |
| Remembers past fixes across runs | **Yes** | No | No | Repeats errors |
| Hard approval rules + Kill Switch | **Yes** | N/A | N/A | Weak |
| AI links stay suggestions until accepted | **Yes** | No | No | Overwrites |
| Works completely offline on a laptop | **Yes** | Mostly | Yes | Cloud only |

---

## Learn More

- **[5-Minute Demo Guide & Judge Q&A](docs/DEMO_SCRIPT.md)** — Exact click-by-click walkthrough for presenting the project.
- **[How It Works (Architecture)](docs/ARCHITECTURE.md)** — Plain-English + technical explanation of every layer.
- **[API & MCP Reference](docs/API_REFERENCE.md)** — All REST endpoints, WebSocket stream, and MCP tools.
- **[Tests & Verification](docs/EVALUATION_AND_TESTS.md)** — How we tested everything and what the 10 failure modes do.

## Quick Verification

```bash
pytest -v                       # Runs all 16 backend & sandbox tests
python -m demo.run_demo_e2e     # Runs the scripted 5-minute offline demo
npx tsc --noEmit && npm run build
```
