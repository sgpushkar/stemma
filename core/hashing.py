"""Deterministic hashing, local CPU embeddings, and HMAC-SHA256 deep-link signing."""
from __future__ import annotations

import hashlib
import hmac
import math
import os
import re
import secrets
from pathlib import Path
from typing import Iterable, List, Sequence

EMBED_DIM = 48

DOMAIN_SYNONYM_GROUPS: List[List[str]] = [
    ["attention", "softmax", "self-attention", "transformer", "qkv", "flash", "head", "mha", "gqa"],
    ["memory", "sram", "hbm", "io-aware", "tiling", "oom", "ram", "bandwidth", "cache", "kv"],
    ["sparse", "block", "sliding", "window", "long", "context", "linear", "ring", "sequence", "128k", "1m"],
    ["cuda", "gpu", "cpu", "device", "torch", "kernel", "triton", "pytorch", "hardware", "import"],
    ["lr", "learning", "rate", "hyperparameter", "warmup", "adam", "optimizer", "loss", "perplexity", "ppl", "epoch", "seed"],
    ["dataset", "wikitext", "pg19", "pile", "benchmark", "eval", "longbench", "needle", "haystack", "tokens"],
    ["reproduce", "experiment", "run", "fidelity", "smoke", "ablation", "delta", "gap", "variance", "metric"],
    ["fix", "patch", "error", "heal", "debug", "traceback", "signature", "dependency", "install", "version"],
    ["rag", "retrieval", "bm25", "vector", "chunk", "hybrid", "rerank", "citation", "hallucination", "faithfulness"],
]


def fnv_hash(text: str, length: int = 12) -> str:
    """Dual 32-bit FNV-1a hex digest matching the frontend hash helper."""
    h1 = 0x811C9DC5
    h2 = 0x9E3779B9
    for idx, ch in enumerate(text):
        c = ord(ch)
        h1 ^= c
        h1 = (h1 * 0x01000193) & 0xFFFFFFFF
        h2 ^= c + idx
        h2 = (h2 * 0x85EBCA6B) & 0xFFFFFFFF
    digest = f"{h1:08x}{h2:08x}"
    return digest[:length]


def sha256_short(text: str, length: int = 16) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:length]


def canonical_pair(a: str, b: str) -> str:
    return f"{a}::{b}" if a < b else f"{b}::{a}"


def compute_env_lock_hash(deps: Iterable[str], python_ver: str = "3.11.9", device: str = "cpu") -> str:
    normalized = ",".join(sorted(deps)) + f"@py{python_ver}@{device}"
    return f"uv-{fnv_hash(normalized, 10)}"


def compute_local_embedding(text: str) -> List[float]:
    """Deterministic 48-dim L2-normalized local CPU embedding (tokens + char trigrams + concept axes)."""
    vec = [0.0] * EMBED_DIM
    clean = re.sub(r"[^a-z0-9\s-]+", " ", text.lower())
    tokens = [t for t in clean.split() if len(t) >= 2]

    for tok in tokens:
        h = int(fnv_hash(tok, 8), 16)
        d1 = h % 32
        d2 = (h >> 5) % 32
        sign = 1.0 if (h & 1) == 0 else -1.0
        vec[d1] += 1.0 * sign
        vec[d2] += 0.45 * (-sign)

        if len(tok) >= 4:
            for i in range(len(tok) - 2):
                tri = tok[i : i + 3]
                th = int(fnv_hash(tri, 6), 16)
                vec[th % 32] += 0.25 * (1.0 if (th & 2) == 0 else -1.0)

        for g_idx, group in enumerate(DOMAIN_SYNONYM_GROUPS):
            if any(kw in tok or tok in kw for kw in group):
                dim = 32 + (g_idx % 16)
                vec[dim] += 1.9

    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 4) for v in vec]


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    if not a or not b:
        return 0.0
    n = min(len(a), len(b))
    dot = sum(a[i] * b[i] for i in range(n))
    na = math.sqrt(sum(a[i] * a[i] for i in range(n)))
    nb = math.sqrt(sum(b[i] * b[i] for i in range(n)))
    denom = na * nb
    if denom == 0.0:
        return 0.0
    return max(0.0, min(1.0, (dot / denom + 0.15) / 1.15))


def _load_or_create_vault_secret(vault_path: Path | None = None) -> bytes:
    """Loads local signing secret from OS env or local vault file (never stored in ledger)."""
    env_secret = os.environ.get("STEMMA_VAULT_SECRET") or os.environ.get("RESEARCHGRAPH_VAULT_SECRET")
    if env_secret:
        return env_secret.encode("utf-8")
    target = vault_path or (Path(__file__).resolve().parent.parent / "data" / ".vault_key")
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        return target.read_bytes().strip()
    key = secrets.token_hex(32).encode("utf-8")
    target.write_bytes(key)
    return key


def sign_deep_link_token(
    intent_id: str,
    ws: str,
    expires_iso: str,
    vault_path: Path | None = None,
) -> str:
    """Signs a short-lived deep-link approval token using HMAC-SHA256."""
    secret = _load_or_create_vault_secret(vault_path)
    msg = f"{ws}|{intent_id}|{expires_iso}".encode("utf-8")
    sig = hmac.new(secret, msg, hashlib.sha256).hexdigest()[:20]
    return f"rg_hmac_{sig}"


def verify_deep_link_token(
    token: str,
    intent_id: str,
    ws: str,
    expires_iso: str,
    vault_path: Path | None = None,
) -> bool:
    if not token:
        return False
    expected = sign_deep_link_token(intent_id, ws, expires_iso, vault_path=vault_path)
    return hmac.compare_digest(token, expected)
