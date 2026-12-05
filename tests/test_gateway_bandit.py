"""Tests for §18 Action Gateway (tiers, autonomy dial, self-escalation, kill switch, signed links)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from core.hashing import sign_deep_link_token
from gateway.policy import (
    classify_action_tier,
    evaluate_gateway_policy,
    validate_autonomy_change,
    verify_signed_intent_approval,
)


def test_tier_classification_and_dial_routing() -> None:
    assert classify_action_tier("read_node") == "T0"
    assert classify_action_tier("propose_ghost_edge") == "T1"
    assert classify_action_tier("sandbox_run_l1") == "T2"
    assert classify_action_tier("install_package") == "T3"
    assert classify_action_tier("publish_workspace") == "T4"

    # Suggest dial requires approval for T1+
    assert evaluate_gateway_policy("T0", "suggest", False)["outcome"] == "auto_execute"
    assert evaluate_gateway_policy("T1", "suggest", False)["outcome"] == "require_approval"

    # Act w/ undo allows T1 auto, blocks T2 auto
    assert evaluate_gateway_policy("T1", "act_with_undo", False)["outcome"] == "auto_execute"
    assert evaluate_gateway_policy("T2", "act_with_undo", False)["outcome"] == "require_approval"

    # Within budget allows T2 unless budget exhausted
    assert evaluate_gateway_policy("T2", "within_budget", False, over_budget=False)["outcome"] == "auto_execute"
    assert evaluate_gateway_policy("T2", "within_budget", False, over_budget=True)["outcome"] == "require_approval"


def test_agent_cannot_raise_own_tier_and_kill_switch_halts_all() -> None:
    blocked = validate_autonomy_change("agent:runner@v2", "suggest", "within_budget")
    assert blocked["allowed"] is False

    human_ok = validate_autonomy_change("human:researcher", "suggest", "within_budget")
    assert human_ok["allowed"] is True

    # Kill switch halts even T0 reads
    kill = evaluate_gateway_policy("T0", "within_budget", kill_switch_active=True)
    assert kill["outcome"] == "blocked_kill_switch"


def test_t3_t4_require_second_confirm_and_hmac_verification(tmp_path: Path) -> None:
    vault = tmp_path / ".vault"
    exp = (datetime.now(timezone.utc) + timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ")
    tok = sign_deep_link_token("int_99", "attn-study", exp, vault_path=vault)

    intent = {
        "id": "int_99",
        "tier": "T3",
        "requiresSecondConfirm": True,
        "tokenExpiresAt": exp,
        "signedToken": tok,
    }

    # Missing 2nd confirmation rejected
    no_2nd = verify_signed_intent_approval(intent, "attn-study", tok, second_confirmed=False, vault_path=vault)
    assert no_2nd["ok"] is False

    # Bad signature rejected
    bad_sig = verify_signed_intent_approval(intent, "attn-study", "rg_hmac_forged", second_confirmed=True, vault_path=vault)
    assert bad_sig["ok"] is False

    # Valid HMAC + 2nd confirmation accepted
    ok = verify_signed_intent_approval(intent, "attn-study", tok, second_confirmed=True, vault_path=vault)
    assert ok["ok"] is True
