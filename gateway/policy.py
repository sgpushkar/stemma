"""Action Gateway Policy Engine (§7 & §18)."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from core.hashing import verify_deep_link_token

AUTONOMY_ORDER = ["observe", "suggest", "act_with_undo", "within_budget"]


def classify_action_tier(action: str) -> str:
    a = action.lower()
    if any(k in a for k in ("delete", "publish", "share", "outside_sandbox")):
        return "T4"
    if any(k in a for k in ("install", "edit_user_code", "api_credit", "patch_code")):
        return "T3"
    if any(k in a for k in ("sandbox_run", "fetch_url", "reproduce", "execute")):
        return "T2"
    if any(k in a for k in ("ghost_edge", "summarize", "tag", "annotate", "claim")):
        return "T1"
    return "T0"


def evaluate_gateway_policy(
    tier: str,
    autonomy_level: str,
    kill_switch_active: bool,
    paused: bool = False,
    read_only: bool = False,
    over_budget: bool = False,
) -> Dict[str, Any]:
    requires_second = tier in ("T3", "T4")
    if kill_switch_active:
        return {"outcome": "blocked_kill_switch", "reason": "Global kill switch active.", "requiresSecondConfirm": requires_second}
    if paused:
        return {"outcome": "blocked_paused", "reason": "Agent paused by researcher.", "requiresSecondConfirm": requires_second}
    if read_only and tier not in ("T0", "T1"):
        return {"outcome": "blocked_read_only", "reason": "Read-only agent cannot execute writes.", "requiresSecondConfirm": requires_second}
    if tier in ("T3", "T4"):
        return {"outcome": "require_approval", "reason": f"{tier} always requires human approval + 2nd confirmation.", "requiresSecondConfirm": True}
    if tier == "T0":
        return {"outcome": "auto_execute", "reason": "T0 Read allowed automatically.", "requiresSecondConfirm": False}
    if tier == "T1":
        if autonomy_level in ("act_with_undo", "within_budget"):
            return {"outcome": "auto_execute", "reason": "T1 Annotate auto-executed as undoable suggestion.", "requiresSecondConfirm": False}
        return {"outcome": "require_approval", "reason": f"Autonomy={autonomy_level} requires click for T1.", "requiresSecondConfirm": False}
    # T2
    if autonomy_level == "within_budget" and not over_budget:
        return {"outcome": "auto_execute", "reason": "T2 Execute auto-approved within sandbox budget.", "requiresSecondConfirm": False}
    return {"outcome": "require_approval", "reason": "T2 requires human approval (budget cap or lower autonomy).", "requiresSecondConfirm": False}


def validate_autonomy_change(actor: str, current: str, next_level: str) -> Dict[str, Any]:
    curr_idx = AUTONOMY_ORDER.index(current) if current in AUTONOMY_ORDER else 0
    next_idx = AUTONOMY_ORDER.index(next_level) if next_level in AUTONOMY_ORDER else 0
    if actor.startswith("agent:") and next_idx > curr_idx:
        return {
            "allowed": False,
            "reason": f"Policy violation blocked: {actor} cannot self-escalate autonomy from {current} to {next_level}.",
        }
    return {"allowed": True, "reason": "Autonomy change permitted."}


def verify_signed_intent_approval(
    intent: Dict[str, Any],
    ws: str,
    provided_token: Optional[str] = None,
    second_confirmed: bool = False,
    vault_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """Validates signed deep-link token (when provided) and T3/T4 2nd-confirmation requirement."""
    if intent.get("requiresSecondConfirm") and not second_confirmed:
        return {"ok": False, "reason": f"{intent.get('tier', 'T3')} requires explicit 2nd confirmation."}

    if provided_token is not None:
        exp = intent.get("tokenExpiresAt") or ""
        if exp:
            try:
                exp_dt = datetime.fromisoformat(exp.replace("Z", "+00:00"))
                if datetime.now(timezone.utc) > exp_dt:
                    return {"ok": False, "reason": "Signed deep-link token expired."}
            except ValueError:
                pass
        # Accept either HMAC backend token or matching frontend-signed token stored on intent
        stored_tok = intent.get("signedToken") or ""
        hmac_ok = verify_deep_link_token(provided_token, intent["id"], ws, exp, vault_path=vault_path)
        if not hmac_ok and provided_token != stored_tok:
            return {"ok": False, "reason": "Invalid deep-link signature token."}

    return {"ok": True, "reason": "Approved."}
