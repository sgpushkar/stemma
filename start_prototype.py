"""One-command launcher for Stemma (serves built UI + FastAPI + SQLite WAL + CPU Sandbox)."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> None:
    dist_index = ROOT / "dist" / "index.html"
    if not dist_index.exists():
        print("[Stemma] Building frontend bundle (dist/index.html)...")
        subprocess.run(["npm", "run", "build"], cwd=str(ROOT), check=True, shell=os.name == "nt")

    port = int(os.environ.get("PORT", "8000"))
    print(f"[Stemma] Starting FastAPI + SQLite WAL + PyTorch CPU Sandbox at http://127.0.0.1:{port}")
    print(f"[Stemma] Remote Mobile Approval view available at http://127.0.0.1:{port}/?phone=1")
    import uvicorn

    uvicorn.run("apps.api.main:app", host="0.0.0.0", port=port, reload=False)


if __name__ == "__main__":
    main()
