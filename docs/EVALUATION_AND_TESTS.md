# Tests & Evaluation Guide

Everything in Stemma is backed by automated tests—both in Python (`pytest`) and live inside the browser UI.

---

## How to Run the Tests

```bash
# 1. Run all 16 Python backend, sandbox, and API tests
pytest -v

# 2. Run the scripted 5-minute offline demo check
python -m demo.run_demo_e2e

# 3. Verify TypeScript types & production build
npx tsc --noEmit && npm run build
```

You can also run **12 live in-browser tests** directly inside the app by opening **Event Ledger → §18 Acceptance Tests**.

---

## What Each Test File Verifies (`16 / 16 Passing`)

### 1. Event Ledger & Link Scorer ([tests/test_ledger.py](file:///c:/Users/Pushkar%20Mhatre/Downloads/researchgraph-build-specification/tests/test_ledger.py))
- Re-opening SQLite from disk reproduces the exact same graph hash (`replay determinism`).
- Sending the same command twice with the same `commandId` never creates a duplicate event.
- Restoring from a snapshot + tail events equals replaying everything from event `#1`.
- Forking a *"What-If"* branch keeps changes isolated from `main`, and undo appends a reverse event instead of erasing history.
- Accepting or rejecting a ghost edge updates the link-scorer weights cleanly.

### 2. Safety Gateway & Approvals ([tests/test_gateway_bandit.py](file:///c:/Users/Pushkar%20Mhatre/Downloads/researchgraph-build-specification/tests/test_gateway_bandit.py))
- Actions route properly across `T0–T4` based on each agent's autonomy dial.
- An agent is blocked (`allowed=False`) if it tries to raise its own autonomy level.
- Engaging the global Kill Switch blocks even read-only actions.
- `T3` and `T4` actions reject missing 2nd confirmations and forged mobile tokens, and pass when validly signed and confirmed.

### 3. CPU Sandbox & 10 Injected Failures ([tests/test_sandbox_self_heal.py](file:///c:/Users/Pushkar%20Mhatre/Downloads/researchgraph-build-specification/tests/test_sandbox_self_heal.py))
- Confirms outbound internet connections are blocked inside the sandbox (`PermissionError`).
- Runs **all 10 injected failures** in real PyTorch CPU subprocesses: Attempt 1 crashes, Attempt 2 heals and passes (`10 / 10` healed).
- Confirms running the same failure a **2nd time** hits the SQLite Fix Library and finishes with **0 retries**.
- Confirms the `"what if lr is 3x"` CPU run measures real perplexity deltas and attribution shares.

### 4. File Parsing, Search & Offline AI ([tests/test_ingest_search_llm.py](file:///c:/Users/Pushkar%20Mhatre/Downloads/researchgraph-build-specification/tests/test_ingest_search_llm.py))
- Extracts real PDFs (`PyMuPDF`), Python files (`ast`), and CSVs (`pandas`).
- Verifies SQLite FTS5 + vector hybrid search finds the right node in `< 300ms`.
- Verifies AI fallback to saved cassettes, semantic cache hits on repeat queries, and `<UNTRUSTED_DATA>` prompt-injection fencing.

### 5. Full End-to-End API Flow ([tests/test_api_e2e.py](file:///c:/Users/Pushkar%20Mhatre/Downloads/researchgraph-build-specification/tests/test_api_e2e.py))
- Runs the complete 5-minute demo sequence offline through FastAPI (`sync` → `run & heal` → `2nd-run Fix Library hit` → `what-if lr=3x` → `signed T3 phone approval` → `search` → `Markdown & PDF export`).

---

## The 10 Injected Failure Scenarios ([exec/failures.py](file:///c:/Users/Pushkar%20Mhatre/Downloads/researchgraph-build-specification/exec/failures.py))

| Scenario | Error Triggered | Automatic / Guided Fix |
| --- | --- | --- |
| `fail_cuda_import` | `ImportError: torch.cuda` | Switch device to CPU & shrink batch size |
| `fail_oom_ram` | `MemoryError (>4096MB)` | Step down to `L0` fidelity + gradient accumulation |
| `fail_missing_einops` | `ModuleNotFoundError: einops` | Install `einops==0.8.0` (**asks T3 approval**) |
| `fail_404_data` | `FileNotFoundError` (network blocked) | Use local deterministic slice & flag deviation |
| `fail_shape_drift` | `RuntimeError` tensor shape mismatch | Transpose `(1, 2)` layout (**asks T3 approval**) |
| `fail_numpy2` | `AttributeError: np.float_` | Rewrite `np.float_` → `np.float64` |
| `fail_bf16_cpu` | `RuntimeError` fp16 unsupported on CPU | Cast `float16` → `float32` |
| `fail_timeout` | `TimeoutError (>180s)` | Reduce epochs & step down to `L0` |
| `fail_seed_key` | `TypeError` CUDA seed on CPU | Guard with `torch.cuda.is_available()` |
| `fail_flash_wheel` | `BuildError: nvcc not found` | Swap CUDA kernel for pure-PyTorch tiled softmax |
