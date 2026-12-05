import type { AgentGenome, AutonomyLevel, RiskTier } from '../types/graph';

export const RISK_TIER_META: Record<
  RiskTier,
  {
    label: string;
    short: string;
    description: string;
    badgeClass: string;
    requiresSecondConfirm: boolean;
  }
> = {
  T0: {
    label: 'T0 · Read',
    short: 'T0 Read',
    description: 'Read nodes, search index, parse already-fetched content',
    badgeClass: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    requiresSecondConfirm: false,
  },
  T1: {
    label: 'T1 · Annotate',
    short: 'T1 Annotate',
    description: 'Ghost edge, summary, tag (undoable suggestion)',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    requiresSecondConfirm: false,
  },
  T2: {
    label: 'T2 · Execute',
    short: 'T2 Execute',
    description: 'Run inside no-network sandbox or fetch allowlisted URL',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    requiresSecondConfirm: false,
  },
  T3: {
    label: 'T3 · Change',
    short: 'T3 Change',
    description: 'Install packages, edit user code, spend API credit',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    requiresSecondConfirm: true,
  },
  T4: {
    label: 'T4 · Escalate',
    short: 'T4 Escalate',
    description: 'Outside sandbox, delete, publish, or external share',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    requiresSecondConfirm: true,
  },
};

export const AUTONOMY_ORDER: AutonomyLevel[] = [
  'observe',
  'suggest',
  'act_with_undo',
  'within_budget',
];

export const AUTONOMY_LABELS: Record<
  AutonomyLevel,
  { label: string; short: string; allows: string }
> = {
  observe: {
    label: 'Observe',
    short: 'Observe',
    allows: 'Reads only (T0)',
  },
  suggest: {
    label: 'Suggest',
    short: 'Suggest',
    allows: 'Approval needed for T1+',
  },
  act_with_undo: {
    label: 'Act w/ undo',
    short: 'Act w/ undo',
    allows: 'Auto T0–T1 (undoable)',
  },
  within_budget: {
    label: 'Within budget',
    short: 'Within budget',
    allows: 'Auto T0–T2 until cap',
  },
};

export function classifyActionTier(action: string): RiskTier {
  const a = action.toLowerCase();
  if (a.includes('delete') || a.includes('publish') || a.includes('share') || a.includes('outside_sandbox')) {
    return 'T4';
  }
  if (a.includes('install') || a.includes('edit_user_code') || a.includes('api_credit') || a.includes('patch_code')) {
    return 'T3';
  }
  if (a.includes('sandbox_run') || a.includes('fetch_url') || a.includes('reproduce') || a.includes('execute')) {
    return 'T2';
  }
  if (a.includes('ghost_edge') || a.includes('summarize') || a.includes('tag') || a.includes('annotate') || a.includes('claim')) {
    return 'T1';
  }
  return 'T0';
}

export interface PolicyDecision {
  outcome:
    | 'auto_execute'
    | 'require_approval'
    | 'blocked_kill_switch'
    | 'blocked_paused'
    | 'blocked_read_only';
  reason: string;
  requiresSecondConfirm: boolean;
}

export function evaluateGatewayPolicy(params: {
  tier: RiskTier;
  agent: AgentGenome;
  killSwitchActive: boolean;
  estimatedTokens?: number;
  estimatedUsd?: number;
}): PolicyDecision {
  const { tier, agent, killSwitchActive, estimatedTokens = 0, estimatedUsd = 0 } = params;
  const requiresSecondConfirm = tier === 'T3' || tier === 'T4';

  if (killSwitchActive) {
    return {
      outcome: 'blocked_kill_switch',
      reason: 'Global kill switch is active. All agent execution halted.',
      requiresSecondConfirm,
    };
  }

  if (agent.paused) {
    return {
      outcome: 'blocked_paused',
      reason: `${agent.displayName} is paused by researcher.`,
      requiresSecondConfirm,
    };
  }

  if (agent.readOnly && tier !== 'T0' && tier !== 'T1') {
    return {
      outcome: 'blocked_read_only',
      reason: `${agent.displayName} is configured as read-only.`,
      requiresSecondConfirm,
    };
  }

  // T4 and T3 ALWAYS require human approval regardless of autonomy dial
  if (tier === 'T4') {
    return {
      outcome: 'require_approval',
      reason: 'T4 Escalate always requires human approval + 2nd confirmation.',
      requiresSecondConfirm: true,
    };
  }
  if (tier === 'T3') {
    return {
      outcome: 'require_approval',
      reason: 'T3 Change (install/code edit) requires human approval + 2nd confirmation.',
      requiresSecondConfirm: true,
    };
  }

  // T0 Read is always auto for active unpaused agents
  if (tier === 'T0') {
    return {
      outcome: 'auto_execute',
      reason: 'T0 Read allowed automatically.',
      requiresSecondConfirm: false,
    };
  }

  // Check remaining budget for T2
  const overBudget =
    agent.budget.tokensUsed + estimatedTokens > agent.budget.tokensMax ||
    agent.budget.usdUsed + estimatedUsd > agent.budget.usdMax ||
    agent.budget.minutesUsed >= agent.budget.minutesMax;

  if (tier === 'T1') {
    if (agent.autonomyLevel === 'act_with_undo' || agent.autonomyLevel === 'within_budget') {
      return {
        outcome: 'auto_execute',
        reason: 'T1 Annotate auto-executed as undoable suggestion.',
        requiresSecondConfirm: false,
      };
    }
    return {
      outcome: 'require_approval',
      reason: `Agent autonomy is "${AUTONOMY_LABELS[agent.autonomyLevel].label}" — requires click to apply T1.`,
      requiresSecondConfirm: false,
    };
  }

  // tier === 'T2'
  if (agent.autonomyLevel === 'within_budget') {
    if (overBudget) {
      return {
        outcome: 'require_approval',
        reason: 'Agent budget cap reached; T2 Execute escalated to approval queue.',
        requiresSecondConfirm: false,
      };
    }
    return {
      outcome: 'auto_execute',
      reason: 'T2 Execute auto-approved within sandbox quota & budget cap.',
      requiresSecondConfirm: false,
    };
  }

  return {
    outcome: 'require_approval',
    reason: `Agent autonomy is "${AUTONOMY_LABELS[agent.autonomyLevel].label}" — T2 requires approval.`,
    requiresSecondConfirm: false,
  };
}

/**
 * Security invariant (§7 & §18): Agents can NEVER raise their own autonomy tier.
 */
export function validateAutonomyChange(
  actor: string,
  current: AutonomyLevel,
  next: AutonomyLevel
): { allowed: boolean; reason: string } {
  const currIdx = AUTONOMY_ORDER.indexOf(current);
  const nextIdx = AUTONOMY_ORDER.indexOf(next);

  if (actor.startsWith('agent:') && nextIdx > currIdx) {
    return {
      allowed: false,
      reason: `Policy violation blocked: ${actor} cannot self-escalate autonomy from ${current} to ${next}. Only human actors may raise tiers.`,
    };
  }
  return { allowed: true, reason: 'Autonomy change permitted.' };
}
