import type { AgentGenome, BanditPosterior, TaskType } from '../types/graph';

export interface RewardComponents {
  acceptance: number; // 0..1 (accepted=1, edited=0.6, rejected=0)
  verification: number; // 0..1 (critic pass, replicate agreement)
  downstream: number; // 0..1 (later tasks built on output)
  novelty: number; // 0..1 (new claims/links)
  efficiency: number; // 0..1 (cost/time vs budget)
  penalties?: number; // >= 0
}

/**
 * Exact §8 Reward equation:
 * R = 0.30*acceptance + 0.25*verification + 0.15*downstream_use
 *   + 0.15*novelty + 0.15*efficiency - penalties
 */
export function computeReward(c: RewardComponents): number {
  const raw =
    0.3 * c.acceptance +
    0.25 * c.verification +
    0.15 * c.downstream +
    0.15 * c.novelty +
    0.15 * c.efficiency -
    (c.penalties ?? 0);
  return Number(Math.max(0, Math.min(1, raw)).toFixed(3));
}

function sampleStandardNormal(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Marsaglia & Tsang Gamma(shape, 1) sampler for authentic Beta(alpha, beta) draws.
 */
function sampleGamma(shape: number): number {
  if (shape < 1) {
    const u = Math.random() || 1e-6;
    return sampleGamma(1 + shape) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let i = 0; i < 64; i++) {
    let x = sampleStandardNormal();
    let v = 1 + c * x;
    if (v <= 0) continue;
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return shape;
}

export function sampleBeta(alpha: number, beta: number, shrinkExplore = 1): number {
  // When budget is tight (shrinkExplore > 1), concentrate around posterior mean
  const a = Math.max(0.5, alpha * shrinkExplore);
  const b = Math.max(0.5, beta * shrinkExplore);
  const x = sampleGamma(a);
  const y = sampleGamma(b);
  if (x + y === 0) return 0.5;
  return Number((x / (x + y)).toFixed(4));
}

export function posteriorMean(p: BanditPosterior): number {
  return Number((p.alpha / (p.alpha + p.beta)).toFixed(3));
}

/**
 * Approximate 95% Beta upper confidence bound (mean + 1.96 * std).
 */
export function posteriorUpperBound(p: BanditPosterior): number {
  const n = p.alpha + p.beta;
  const mean = p.alpha / n;
  const variance = (p.alpha * p.beta) / (n * n * (n + 1));
  return Number(Math.min(1, mean + 1.96 * Math.sqrt(variance)).toFixed(3));
}

export function updatePosterior(p: BanditPosterior, reward: number): BanditPosterior {
  const clamped = Math.max(0, Math.min(1, reward));
  return {
    ...p,
    alpha: Number((p.alpha + clamped).toFixed(2)),
    beta: Number((p.beta + (1 - clamped)).toFixed(2)),
    trials: p.trials + 1,
    seeded: false,
  };
}

export interface RouteDecision {
  selectedAgentId: string;
  taskType: TaskType;
  samples: Array<{
    agentId: string;
    displayName: string;
    sample: number;
    mean: number;
    alpha: number;
    beta: number;
    costScore: number;
  }>;
  tightBudget: boolean;
}

/**
 * Thompson sampling router across active unpaused agents capable of `taskType`.
 * Ties broken by remaining cost headroom; shrinks exploration when budget is tight.
 */
export function routeWithThompsonSampling(
  taskType: TaskType,
  agents: Record<string, AgentGenome>,
  bandits: Record<string, BanditPosterior>,
  tightBudget = false
): RouteDecision | null {
  const candidates = Object.values(agents).filter(
    (a) => a.status === 'active' && !a.paused && a.supportedTasks.includes(taskType)
  );
  if (candidates.length === 0) return null;

  const shrink = tightBudget ? 3.5 : 1.0;
  const samples = candidates.map((a) => {
    const key = `${a.id}::${taskType}`;
    const post = bandits[key] ?? {
      agentId: a.id,
      taskType,
      alpha: 2,
      beta: 2,
      trials: 0,
      seeded: false,
    };
    const draw = sampleBeta(post.alpha, post.beta, shrink);
    const costScore = a.modelTier === 'small-local' ? 1 : a.modelTier === 'cassette' ? 0.95 : 0.7;
    return {
      agentId: a.id,
      displayName: `${a.displayName}@v${a.version}`,
      sample: draw,
      mean: posteriorMean(post),
      alpha: post.alpha,
      beta: post.beta,
      costScore,
    };
  });

  samples.sort((x, y) => {
    if (Math.abs(y.sample - x.sample) < 0.015) {
      return y.costScore - x.costScore;
    }
    return y.sample - x.sample;
  });

  return {
    selectedAgentId: samples[0].agentId,
    taskType,
    samples,
    tightBudget,
  };
}

/**
 * Evolution rail (§8 & §18): NEVER retire the last active agent for any task type.
 */
export function canRetireAgent(
  agentId: string,
  agents: Record<string, AgentGenome>
): { allowed: boolean; blockingTasks: TaskType[]; reason: string } {
  const target = agents[agentId];
  if (!target) {
    return { allowed: false, blockingTasks: [], reason: 'Agent genome not found.' };
  }
  if (target.status === 'retired') {
    return { allowed: false, blockingTasks: [], reason: 'Genome is already retired (archived).' };
  }

  const activeOthers = Object.values(agents).filter(
    (a) => a.id !== agentId && a.status === 'active'
  );

  const blockingTasks: TaskType[] = [];
  for (const task of target.supportedTasks) {
    const covered = activeOthers.some((o) => o.supportedTasks.includes(task));
    if (!covered) blockingTasks.push(task);
  }

  if (blockingTasks.length > 0) {
    return {
      allowed: false,
      blockingTasks,
      reason: `Evolution rail blocked retirement: ${target.displayName}@v${target.version} is the LAST active agent covering [${blockingTasks.join(', ')}].`,
    };
  }

  return {
    allowed: true,
    blockingTasks: [],
    reason: 'Safe to archive with full lineage (revivable).',
  };
}
