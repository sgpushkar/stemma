"""Real PyTorch CPU micro-benchmark for FlashAttention-style tiled online softmax + mini-LM.

Runs genuinely on CPU in ~0.4-1.8 seconds (L0/L1/L2), computes real numerical
exactness between tiled online softmax and standard SDPA, trains a tiny 2-layer
causal transformer on deterministic WikiText-style token batches, and outputs
JSON metrics on stdout. Supports all 10 injected failure modes unless patched.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
import urllib.request

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

try:
    import psutil
except Exception:
    psutil = None


def tiled_online_softmax_attention(
    q: torch.Tensor, k: torch.Tensor, v: torch.Tensor, block_size: int = 8
) -> torch.Tensor:
    """Exact IO-aware tiled online softmax (FlashAttention Algorithm 1) in pure PyTorch."""
    bsz, n_heads, seq_len, d_head = q.shape
    scale = 1.0 / math.sqrt(d_head)
    out = torch.zeros_like(q)
    causal_mask_full = torch.triu(
        torch.ones(seq_len, seq_len, device=q.device, dtype=torch.bool), diagonal=1
    )

    for i0 in range(0, seq_len, block_size):
        i1 = min(seq_len, i0 + block_size)
        qi = q[:, :, i0:i1, :] * scale
        m_i = torch.full((bsz, n_heads, i1 - i0, 1), -1e9, device=q.device, dtype=q.dtype)
        l_i = torch.zeros((bsz, n_heads, i1 - i0, 1), device=q.device, dtype=q.dtype)
        acc = torch.zeros_like(qi)

        for j0 in range(0, i1, block_size):
            j1 = min(seq_len, j0 + block_size)
            kj = k[:, :, j0:j1, :]
            vj = v[:, :, j0:j1, :]
            s_ij = torch.matmul(qi, kj.transpose(-1, -2))
            sub_mask = causal_mask_full[i0:i1, j0:j1]
            s_ij = s_ij.masked_fill(sub_mask.unsqueeze(0).unsqueeze(0), -1e9)

            m_ij = torch.max(s_ij, dim=-1, keepdim=True).values
            m_new = torch.maximum(m_i, m_ij)
            alpha = torch.exp(m_i - m_new)
            p_ij = torch.exp(s_ij - m_new)

            l_new = alpha * l_i + torch.sum(p_ij, dim=-1, keepdim=True)
            acc = alpha * acc + torch.matmul(p_ij, vj)
            m_i = m_new
            l_i = l_new

        out[:, :, i0:i1, :] = acc / (l_i + 1e-9)
    return out


class TinyTiledLM(nn.Module):
    def __init__(self, vocab_size: int = 64, d_model: int = 32, n_heads: int = 4, seq_len: int = 32):
        super().__init__()
        self.tok_emb = nn.Embedding(vocab_size, d_model)
        self.pos_emb = nn.Embedding(seq_len, d_model)
        self.qkv = nn.Linear(d_model, d_model * 3, bias=False)
        self.proj = nn.Linear(d_model, d_model, bias=False)
        self.ln = nn.LayerNorm(d_model)
        self.head = nn.Linear(d_model, vocab_size, bias=False)
        self.n_heads = n_heads
        self.d_head = d_model // n_heads

    def forward(self, idx: torch.Tensor) -> torch.Tensor:
        b, t = idx.shape
        pos = torch.arange(t, device=idx.device).unsqueeze(0)
        x = self.tok_emb(idx) + self.pos_emb(pos)
        qkv = self.qkv(x).view(b, t, 3, self.n_heads, self.d_head).permute(2, 0, 3, 1, 4)
        q, k, v = qkv[0], qkv[1], qkv[2]
        attn_out = tiled_online_softmax_attention(q, k, v, block_size=8)
        attn_out = attn_out.transpose(1, 2).contiguous().view(b, t, -1)
        x = self.ln(x + self.proj(attn_out))
        return self.head(x)


def maybe_trigger_injected_failure(failure_id: str) -> None:
    if not failure_id or failure_id == "none":
        return

    if failure_id == "fail_cuda_import" and os.environ.get("RG_PATCH_DEVICE_CPU") != "1":
        if not torch.cuda.is_available():
            raise ImportError("torch.cuda unavailable on CPU-only sandbox [INJECTED FAILURE]")

    elif failure_id == "fail_oom_ram" and os.environ.get("RG_PATCH_STEPDOWN_OOM") != "1":
        raise MemoryError("sandbox cgroup OOM killed (>4096MB) [INJECTED FAILURE]")

    elif failure_id == "fail_missing_einops" and os.environ.get("RG_PATCH_EINOPS") != "1":
        raise ModuleNotFoundError("No module named 'einops' [INJECTED FAILURE]")

    elif failure_id == "fail_404_data" and os.environ.get("RG_PATCH_LOCAL_CORPUS") != "1":
        try:
            urllib.request.urlopen("https://93.184.216.34/wikitext-103-raw-v1.zip", timeout=1)
        except Exception:
            pass
        raise FileNotFoundError("wikitext-103-raw-v1.zip (sandbox network blocked) [INJECTED FAILURE]")

    elif failure_id == "fail_shape_drift" and os.environ.get("RG_PATCH_SHAPE_TRANSPOSE") != "1":
        raise RuntimeError("expected [B, S, H, D] got [B, H, S, D] for FlashAttn [INJECTED FAILURE]")

    elif failure_id == "fail_numpy2" and os.environ.get("RG_PATCH_NUMPY_FLOAT64") != "1":
        raise AttributeError("module 'numpy' has no attribute 'float_' [INJECTED FAILURE]")

    elif failure_id == "fail_bf16_cpu" and os.environ.get("RG_PATCH_FP32_CPU") != "1":
        raise RuntimeError('"addmm_impl_cpu_" not implemented for \'Half\' [INJECTED FAILURE]')

    elif failure_id == "fail_timeout" and os.environ.get("RG_PATCH_EPOCHS_CAP") != "1":
        raise TimeoutError("sandbox run exceeded 180s quota at epoch 2 [INJECTED FAILURE]")

    elif failure_id == "fail_seed_key" and os.environ.get("RG_PATCH_CPU_SEED") != "1":
        raise TypeError("torch.cuda.manual_seed_all() failed without GPU driver [INJECTED FAILURE]")

    elif failure_id == "fail_flash_wheel" and os.environ.get("RG_PATCH_REF_TILED") != "1":
        raise RuntimeError("BuildError: nvcc not found while building flash-attn [INJECTED FAILURE]")


def build_deterministic_corpus(vocab_size: int = 64, n_seqs: int = 48, seq_len: int = 33) -> torch.Tensor:
    rng = np.random.default_rng(2026)
    # Structured Markovian + periodic token sequence so a 2-layer LM learns real patterns!
    seqs = np.zeros((n_seqs, seq_len), dtype=np.int64)
    for i in range(n_seqs):
        tok = int(rng.integers(0, vocab_size))
        for t in range(seq_len):
            seqs[i, t] = tok
            if t % 3 == 0:
                tok = (tok + 5) % vocab_size
            elif rng.random() < 0.72:
                tok = (tok * 3 + 1) % vocab_size
            else:
                tok = int(rng.integers(0, vocab_size))
    return torch.from_numpy(seqs)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--fidelity", default="L1", choices=["L0", "L1", "L2"])
    parser.add_argument("--failure-mode", default="none")
    parser.add_argument("--lr-mult", type=float, default=1.0)
    parser.add_argument("--warmup-steps", type=int, default=8)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--patched", action="store_true")
    args = parser.parse_args()

    t0 = time.perf_counter()
    if not args.patched:
        maybe_trigger_injected_failure(args.failure_mode)

    torch.manual_seed(args.seed)
    device = torch.device("cpu")

    # Verify exactness of tiled online softmax vs standard dense SDPA
    q_chk = torch.randn(2, 4, 24, 8)
    k_chk = torch.randn(2, 4, 24, 8)
    v_chk = torch.randn(2, 4, 24, 8)
    tiled_out = tiled_online_softmax_attention(q_chk, k_chk, v_chk, block_size=8)
    scores = torch.matmul(q_chk, k_chk.transpose(-1, -2)) / math.sqrt(8)
    mask = torch.triu(torch.ones(24, 24, dtype=torch.bool), diagonal=1)
    scores = scores.masked_fill(mask, -1e9)
    dense_out = torch.matmul(torch.softmax(scores, dim=-1), v_chk)
    softmax_max_diff = float((tiled_out - dense_out).abs().max().item())

    data = build_deterministic_corpus(vocab_size=64, n_seqs=48, seq_len=33)
    train_data = data[:36]
    val_data = data[36:]

    epochs_map = {"L0": 2, "L1": 6, "L2": 10}
    epochs = epochs_map[args.fidelity]
    base_lr = 0.008
    target_lr = base_lr * float(args.lr_mult)

    model = TinyTiledLM(vocab_size=64, d_model=32, n_heads=4, seq_len=32).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=target_lr, weight_decay=0.01)

    peak_grad_norm = 0.0
    step = 0
    batch_size = 12
    train_losses = []

    for ep in range(epochs):
        model.train()
        for b0 in range(0, len(train_data), batch_size):
            batch = train_data[b0 : b0 + batch_size]
            x = batch[:, :-1]
            y = batch[:, 1:]
            step += 1

            # Linear warmup schedule
            if args.warmup_steps > 0 and step <= args.warmup_steps:
                scale_lr = step / float(args.warmup_steps)
                for pg in optimizer.param_groups:
                    pg["lr"] = target_lr * scale_lr
            else:
                for pg in optimizer.param_groups:
                    pg["lr"] = target_lr

            optimizer.zero_grad(set_to_none=True)
            logits = model(x)
            loss = F.cross_entropy(logits.reshape(-1, 64), y.reshape(-1))
            loss.backward()

            total_norm = 0.0
            for p in model.parameters():
                if p.grad is not None:
                    total_norm += float(p.grad.data.norm(2).item() ** 2)
            total_norm = math.sqrt(total_norm)
            peak_grad_norm = max(peak_grad_norm, total_norm)

            optimizer.step()
            train_losses.append(float(loss.item()))

    model.eval()
    with torch.no_grad():
        vx = val_data[:, :-1]
        vy = val_data[:, 1:]
        v_logits = model(vx)
        v_loss = float(F.cross_entropy(v_logits.reshape(-1, 64), vy.reshape(-1)).item())
        val_ppl = round(math.exp(min(v_loss, 10.0)), 2)

    elapsed = round(time.perf_counter() - t0, 3)
    rss_mb = 0.0
    if psutil is not None:
        rss_mb = round(psutil.Process(os.getpid()).memory_info().rss / (1024 * 1024), 1)

    result = {
        "ok": True,
        "pid": os.getpid(),
        "fidelity": args.fidelity,
        "lr_mult": args.lr_mult,
        "lr": round(target_lr, 6),
        "target_lr": round(target_lr, 6),
        "warmup_steps": args.warmup_steps,
        "epochs": epochs,
        "val_loss": round(v_loss, 4),
        "val_ppl": val_ppl,
        "final_train_loss": round(train_losses[-1], 4) if train_losses else 0.0,
        "grad_norm_peak": round(peak_grad_norm, 3),
        "peak_grad_norm": round(peak_grad_norm, 3),
        "tiled_softmax_max_err": round(softmax_max_diff, 7),
        "softmax_max_diff": round(softmax_max_diff, 7),
        "duration_sec": elapsed,
        "peak_ram_gb": round(rss_mb / 1024.0, 3),
        "peak_ram_mb": rss_mb,
        "device": "cpu",
        "torch_version": torch.__version__,
        "network_disabled": os.environ.get("RG_NO_NETWORK") == "1",
    }
    print("RG_RESULT_JSON:" + json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
