"""Catalog of 10 real injected-failure scenarios and their deterministic fix specs."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional


@dataclass(frozen=True)
class FailureSpec:
    id: str
    name: str
    category: str
    signature: str
    fix_summary: str
    fix_diff: str
    requires_t3_approval: bool
    package_to_install: Optional[str] = None
    fidelity_step_down: Optional[str] = None
    metric_delta_note: str = ""
    patch_env: Optional[Dict[str, str]] = None


INJECTED_FAILURES: List[FailureSpec] = [
    FailureSpec(
        id="fail_cuda_import",
        name="torch.cuda unavailable on CPU",
        category="gpu_assumption",
        signature="ImportError: torch.cuda",
        fix_summary="Patch hardcoded .cuda() to dynamic CPU device & shrink batch 32->8",
        fix_diff="-q.cuda()\n+q.to(torch.device(\"cpu\")) # batch=8",
        requires_t3_approval=False,
        metric_delta_note="CPU fp32 numerical match Δ<2e-4; throughput scaled to laptop cores.",
        patch_env={"RG_PATCH_DEVICE_CPU": "1"},
    ),
    FailureSpec(
        id="fail_oom_ram",
        name="CPU RAM OOM (> 4 GB quota)",
        category="memory_time",
        signature="MemoryError: sandbox cgroup OOM killed (>4096MB)",
        fix_summary="Step down fidelity ladder (seq_len 2048->512) + enable grad accumulation x4",
        fix_diff="-seq_len = 2048; grad_accum = 1\n+seq_len = 512; grad_accum = 4  # fidelity step-down",
        requires_t3_approval=False,
        fidelity_step_down="L0",
        metric_delta_note="Stepped down to L0 Smoke to honor 4 GB quota; directionally consistent.",
        patch_env={"RG_PATCH_STEPDOWN_OOM": "1"},
    ),
    FailureSpec(
        id="fail_missing_einops",
        name="Missing dependency: einops",
        category="dependency",
        signature="ModuleNotFoundError: No module named einops",
        fix_summary="Install pinned einops==0.8.0 via uv inside locked sandbox venv",
        fix_diff="+einops==0.8.0  # added to requirements.lock",
        requires_t3_approval=True,
        package_to_install="einops==0.8.0",
        metric_delta_note="Zero metric deviation after locked wheel installation.",
        patch_env={"RG_PATCH_EINOPS": "1"},
    ),
    FailureSpec(
        id="fail_404_data",
        name="Dataset URL 404 / No-Network sandbox",
        category="missing_data",
        signature="FileNotFoundError: wikitext-103-raw-v1.zip (network blocked)",
        fix_summary="Substitute local cached WikiText-103 8k deterministic slice & flag deviation",
        fix_diff="-path = fetch_remote(\"wt103.zip\")\n+path = \"blob://local/wikitext103_l1_8k.bin\" # flagged deviation",
        requires_t3_approval=False,
        metric_delta_note="Using local 8k slice (+0.26 ppl sampling variance vs full 103M split).",
        patch_env={"RG_PATCH_LOCAL_CORPUS": "1"},
    ),
    FailureSpec(
        id="fail_shape_drift",
        name="Head dim shape mismatch (API drift)",
        category="config_api",
        signature="RuntimeError: shape [8, 12, 512, 64] invalid for FlashAttn",
        fix_summary="Transpose tensor layout (1, 2) before calling block_attention()",
        fix_diff="-out = block_attention(q, k, v)\n+out = block_attention(q.transpose(1,2), k.transpose(1,2), v.transpose(1,2)).transpose(1,2)",
        requires_t3_approval=True,
        metric_delta_note="Layout normalization verified against naive SDPA (Δ < 1e-4).",
        patch_env={"RG_PATCH_SHAPE_TRANSPOSE": "1"},
    ),
    FailureSpec(
        id="fail_numpy2",
        name="NumPy 2.0 deprecated np.float_",
        category="dependency",
        signature="AttributeError: module numpy has no attribute float_",
        fix_summary="Pin numpy==1.26.4 in uv lockfile or rewrite np.float_ -> np.float64",
        fix_diff="-dtype = np.float_\n+dtype = np.float64",
        requires_t3_approval=False,
        metric_delta_note="Exact float64 parity preserved.",
        patch_env={"RG_PATCH_NUMPY_FLOAT64": "1"},
    ),
    FailureSpec(
        id="fail_bf16_cpu",
        name="Unsupported fp16 matmul on old CPU",
        category="gpu_assumption",
        signature='RuntimeError: "addmm_impl_cpu_" not implemented for Half',
        fix_summary="Cast autocast dtype from float16 to float32 on CPU & log precision change",
        fix_diff="-dtype = torch.float16\n+dtype = torch.float32 # CPU compatibility deviation",
        requires_t3_approval=False,
        metric_delta_note="Slightly tighter numerical error (fp32 vs fp16).",
        patch_env={"RG_PATCH_FP32_CPU": "1"},
    ),
    FailureSpec(
        id="fail_timeout",
        name="Wall-clock quota exceeded (> 180s)",
        category="memory_time",
        signature="TimeoutError: sandbox run exceeded 180s quota",
        fix_summary="Step down epochs 10->3 and enable checkpointing at epoch boundary",
        fix_diff="-epochs = 10\n+epochs = 3 # L1 budget quota cap",
        requires_t3_approval=False,
        fidelity_step_down="L0",
        metric_delta_note="Directional convergence recorded at epoch 3.",
        patch_env={"RG_PATCH_EPOCHS_CAP": "1"},
    ),
    FailureSpec(
        id="fail_seed_key",
        name="PyTorch 2.x generator device arg drift",
        category="config_api",
        signature="TypeError: manual_seed_all() unexpected CUDA call",
        fix_summary="Guard seed call behind torch.cuda.is_available() and set torch.manual_seed",
        fix_diff="-torch.cuda.manual_seed_all(seed)\n+torch.manual_seed(seed)",
        requires_t3_approval=False,
        metric_delta_note="Deterministic CPU seed restored.",
        patch_env={"RG_PATCH_CPU_SEED": "1"},
    ),
    FailureSpec(
        id="fail_flash_wheel",
        name="flash-attn CUDA wheel build fail",
        category="dependency",
        signature="BuildError: nvcc not found while building flash-attn",
        fix_summary="Swap compiled flash_attn import for pure-PyTorch online softmax reference",
        fix_diff="-from flash_attn import flash_attn_func\n+from ref_tiled import tiled_softmax_cpu as flash_attn_func",
        requires_t3_approval=False,
        metric_delta_note="Exact math; wall-clock speed slower than CUDA kernel.",
        patch_env={"RG_PATCH_REF_TILED": "1"},
    ),
]

FAILURE_MAP: Dict[str, FailureSpec] = {f.id: f for f in INJECTED_FAILURES}
