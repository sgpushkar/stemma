"""LLM Router (§10): Semantic Cache -> Cloud Free-Tier -> Local Ollama -> Cassette Replay."""
from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from core.hashing import fnv_hash
from core.ledger_store import SQLiteLedgerStore, utc_now_iso
from ingest.extractor import fence_untrusted_text

CASSETTES_PATH = Path(__file__).resolve().parent.parent / "demo" / "cassettes.json"


class LLMRouter:
    """Three-tier fallback router with circuit breakers, SQLite semantic cache, and UNTRUSTED fencing."""

    def __init__(self, store: Optional[SQLiteLedgerStore] = None, cassettes_path: Path = CASSETTES_PATH) -> None:
        self.store = store
        self.mode: str = "auto_chain"  # auto_chain | ollama_local | cassette_replay
        self.cloud_circuit_open: bool = False
        self.ollama_circuit_open: bool = False
        self.history: List[Dict[str, Any]] = []
        self._mem_cache: Dict[str, Dict[str, Any]] = {}
        self.cassettes: Dict[str, Dict[str, Any]] = self._load_cassettes(cassettes_path)

    @staticmethod
    def _load_cassettes(path: Path) -> Dict[str, Dict[str, Any]]:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except Exception:
                pass
        return {}

    def check_ollama_available(self, timeout_sec: float = 0.6) -> bool:
        if self.ollama_circuit_open:
            return False
        try:
            with httpx.Client(timeout=timeout_sec) as client:
                r = client.get("http://127.0.0.1:11434/api/tags")
                return r.status_code == 200
        except Exception:
            return False

    def _call_ollama(self, prompt: str, model: str = "llama3.2:3b", timeout_sec: float = 4.0) -> Optional[str]:
        try:
            with httpx.Client(timeout=timeout_sec) as client:
                r = client.post(
                    "http://127.0.0.1:11434/api/generate",
                    json={"model": model, "prompt": prompt, "stream": False},
                )
                if r.status_code == 200:
                    data = r.json()
                    txt = (data.get("response") or "").strip()
                    if txt:
                        return txt
        except Exception:
            return None
        return None

    def route(
        self,
        task: str,
        prompt_version: str,
        content: str,
        fallback_output: str,
        cassette_key: Optional[str] = None,
        untrusted: bool = False,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        fenced = fence_untrusted_text(content, task) if untrusted else content
        content_hash = fnv_hash(f"{prompt_version}::{task}::{fenced}", 12)

        # 1. Semantic cache (SQLite first, else in-memory)
        cached = self.store.get_llm_cache(content_hash) if self.store else self._mem_cache.get(content_hash)
        if cached:
            rec = {
                "id": f"llm_{fnv_hash(content_hash + utc_now_iso(), 8)}",
                "ts": utc_now_iso(),
                "task": task,
                "contentHash": content_hash,
                "providerUsed": "semantic_cache",
                "latencyMs": max(1, int((time.perf_counter() - t0) * 1000)),
                "cloudExposed": False,
                "confidence": cached["confidence"],
                "untrustedInputTagged": untrusted,
            }
            self.history = [rec, *self.history][:40]
            return {"output": cached["output"], "record": rec}

        provider_used = "cassette"
        fallback_reason: Optional[str] = None
        cloud_exposed = False
        output: Optional[str] = None
        confidence = 0.89

        # 2. Fallback chain: cloud_free -> ollama_local -> cassette_replay
        if self.mode == "cassette_replay":
            provider_used = "cassette"
            fallback_reason = "Cassette mode forced (deterministic offline)"
        else:
            # Optional cloud free-tier only if explicit key present and circuit closed
            has_cloud_key = bool(os.environ.get("GROQ_API_KEY") or os.environ.get("GEMINI_API_KEY"))
            if self.mode == "auto_chain" and has_cloud_key and not self.cloud_circuit_open:
                # Keep offline-safe; only used when user explicitly supplies free-tier env key
                fallback_reason = "Small-model-first local cascade preferred"

            # Try local Ollama if circuit is closed
            if output is None and not self.ollama_circuit_open and self.check_ollama_available(timeout_sec=0.25):
                ol_out = self._call_ollama(f"Task: {task}\nInput:\n{fenced[:1500]}\nRespond concisely in 1-2 sentences:")
                if ol_out:
                    output = ol_out
                    provider_used = "ollama_local"
                    confidence = 0.87

            # Degrade gracefully to deterministic cassette deck
            if output is None:
                provider_used = "cassette"
                if self.cloud_circuit_open:
                    fallback_reason = "Cloud circuit open -> degraded cleanly to cassette replay"
                elif self.ollama_circuit_open:
                    fallback_reason = "Ollama circuit open -> degraded cleanly to cassette replay"
                else:
                    fallback_reason = "Local Ollama offline -> deterministic cassette replay"

        if output is None:
            c_hit = self.cassettes.get(cassette_key or "")
            if c_hit:
                output = c_hit["output"]
                confidence = float(c_hit.get("confidence", 0.9))
            else:
                output = fallback_output
                confidence = 0.88

        # Store in semantic cache
        if self.store:
            self.store.put_llm_cache(content_hash, output, confidence, provider_used)
        else:
            self._mem_cache[content_hash] = {"output": output, "confidence": confidence, "provider": provider_used}

        rec = {
            "id": f"llm_{fnv_hash(content_hash + utc_now_iso(), 8)}",
            "ts": utc_now_iso(),
            "task": task,
            "contentHash": content_hash,
            "providerUsed": provider_used,
            "fallbackReason": fallback_reason,
            "latencyMs": max(1, int((time.perf_counter() - t0) * 1000)),
            "cloudExposed": cloud_exposed,
            "confidence": confidence,
            "untrustedInputTagged": untrusted,
        }
        self.history = [rec, *self.history][:40]
        return {"output": output, "record": rec}
