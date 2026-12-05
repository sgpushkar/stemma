# 5-Minute Live Demo Guide & Judge Q&A

This guide walks you through presenting Stemma smoothly in under 5 minutes—everything works **100% offline** on a laptop CPU.

---

## Before You Start

1. Run one command in the project folder:
   ```bash
   python start_prototype.py
   ```
2. Open **`http://127.0.0.1:8000`** in your browser.
3. Check the pill near the top-left logo: it should say **`SQLite + Sandbox`** with a green dot.
4. Click **`Demo`** in the top bar to open the floating step-by-step **Demo Dock** at the bottom of the screen.

---

## Minute-by-Minute Walkthrough

### `0:00` — The Problem: 40 Tabs, Zero Context
- **Click:** **`Preview 40 Messy Tabs`** in the Demo Dock.
- **Explain:** Every research project starts with dozens of open tabs and no memory of why any of them matter. Close the messy-tabs preview to reveal the clean Stemma canvas.

### `0:30` — Add a Paper with a Breadcrumb
- **Click:** **`Ingest GQA Paper Live`** (or click **Add Source** in the top bar to drop in a real PDF, Python script, or CSV).
- **Explain:** A card appears immediately with a breadcrumb (*why* it was opened), then extracts text, generates local CPU embeddings, and places itself in the right topic cluster.

### `1:00` — Dashed "Ghost" Links That Learn
- **Click:** **`Accept 2 Ghost Links`** (or click any dashed purple edge directly on the canvas).
- **Explain:** AI never silently invents facts. Suggestions stay **dashed ghosts** with a confidence score and reason. Accepting turns them solid and trains the link scorer; rejecting hides that pair permanently.
- *Optional quick flair:* Click **Graph / Topic / List** at the top right (or press `1`, `2`, `3`) to show your selected card stays highlighted across views.

### `2:00` — Self-Healing Code on Laptop CPU
- **Click:** **`Run Injected Failure & Heal`** in the Demo Dock (or use the **Repro** tab on the right).
- **Explain:**
  1. The sandbox runs a real PyTorch CPU experiment with internet blocked and deliberately hits an error (like an out-of-memory or missing CUDA error).
  2. The **Debugger** reads the error, patches it, reruns it, and links the new **Fix** node to the successful **Run** node (honestly labeled `Scaled result`).
  3. **Show the Fix Library magic:** Click **Run Reproduction** a second time with the same failure selected — it hits the **Fix Library** and succeeds immediately with **0 crashes**.

### `3:00` — Zero-Copy "What-If" Branch (`lr = 3×`)
- **Click:** **`Fork & Rerun lr = 3×`** (or press `Ctrl+K` and type `what if lr is 3x`).
- **Explain:** Stemma forks a new branch on the bottom timeline without copying files, runs a real CPU comparison + warmup ablation, and explains why the perplexity changed.

### `3:45` — Approve a Package Install from Your Phone
- **Click:** **`Open Phone Approval`**, then click **`Open Live Phone Tab ↗`** (or use the built-in Phone Simulator).
- **Explain:** Agents cannot install packages (`T3`) on their own. Approve the request (requiring a **2nd confirmation**), and watch the desktop canvas update **live over WebSocket**.

### `4:15` — Time-Travel Replay & Redacted Exports
- **Click:** **`Replay Timeline + Export`** (or press `Space` to play the bottom timeline scrubber).
- **Explain:** Every single action is replayable from step `#1`. Open **Export** to show Markdown, BibTeX, JSON-LD, and binary **`.pdf`** reports with private notes automatically redacted.

### `4:40` — Honesty & Closing Pitch
- **Click:** **`Open Comparison & Honesty`** to show the Real-vs-Simulated table and comparison matrix.
- **Pitch:** *"Git for ideas, a guild of agents that learns with every task, and a researcher who always holds the leash."*

---

## Quick Answers to Judge Questions

- **What is real vs. simulated?**  
  The SQLite event ledger, time-travel, branching, PDF/code/CSV parsing, hybrid search, Action Gateway, phone WebSocket approvals, and CPU PyTorch sandbox (with 10 injected failure tests) are all **real**. The 5 non-core agent personas use saved replay cassettes, the learning curve combines 12 starter trials with your live actions, and Colab/Kaggle (`L3`) is a planned interface. Everything is clearly labeled in the UI.
- **How do you stop an AI agent from doing something dangerous?**  
  Agents never edit files or run commands directly. Everything goes through the **Action Gateway** (`T0–T4` tiers), agents cannot raise their own permission level, `T3/T4` actions require two confirmations, code runs without internet access, and the top bar has an instant **Kill Switch**.
- **Why not just use Obsidian + ChatGPT?**  
  Obsidian + chat has no shared history log, no "What-If" experiment branches, no executable proof attached to claims, no Fix Library memory across runs, and no approval gateway.
- **What happens if the internet or an API key goes down during a demo?**  
  The LLM Router drops seamlessly from Cloud → Local Ollama → Semantic Cache → Saved Cassettes (`demo/cassettes.json`), so the entire app keeps working offline.
