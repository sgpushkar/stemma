import type {
  AgentGenome,
  BanditPosterior,
  InjectedFailureSpec,
  LedgerEvent,
  NodeType,
  RewardCurvePoint,
  TaskType,
  TopicCluster,
  WorkspaceMeta,
} from '../types/graph';
import type { LedgerBaseSeed } from '../core/ledger';
import { computeEnvLockHash, fnvHash, signDeepLinkToken } from '../core/hash';

export const SEED_WORKSPACES: WorkspaceMeta[] = [
  {
    id: 'attn-study',
    name: 'Long-Context Attention',
    description: 'IO-aware tiling, sparse context sinks, and CPU-scaled L0–L1 paper reproductions.',
    createdTs: '2026-11-29T21:00:00Z',
    defaultBranch: 'main',
    questionFocus: 'Can IO-aware block attention reproduce perplexity claims under CPU memory limits?',
  },
  {
    id: 'rag-eval',
    name: 'Hybrid RAG Faithfulness',
    description: 'BM25 + dense RRF retrieval fusion vs citation hallucination rate on scientific QA.',
    createdTs: '2026-11-28T16:15:00Z',
    defaultBranch: 'main',
    questionFocus: 'Does RRF fusion reduce unsupported claims versus pure vector retrieval?',
  },
];

export const ATTN_TOPICS: Record<string, TopicCluster> = {
  io_aware: {
    id: 'io_aware',
    label: 'IO-Aware & Tiled Attention',
    color: '#3B4EE8',
    tint: 'rgba(59, 78, 232, 0.048)',
    border: 'rgba(59, 78, 232, 0.22)',
    description: 'SRAM/cache tiling, online softmax fusion, and exact memory-linear attention.',
    namedBy: 'Leiden + agent:synthesizer@v2',
    purityEstimate: 0.91,
  },
  sparse_long: {
    id: 'sparse_long',
    label: 'Sparse & Ring Context',
    color: '#0D9488',
    tint: 'rgba(13, 148, 136, 0.048)',
    border: 'rgba(13, 148, 136, 0.22)',
    description: 'Sliding windows, attention sinks, and distributed blockwise sequence parallelism.',
    namedBy: 'Leiden + agent:synthesizer@v2',
    purityEstimate: 0.87,
  },
  eval_bench: {
    id: 'eval_bench',
    label: 'Benchmarks & Datasets',
    color: '#B45309',
    tint: 'rgba(180, 83, 9, 0.045)',
    border: 'rgba(180, 83, 9, 0.22)',
    description: 'Perplexity corpora, long-range retrieval tasks, and token length stress tests.',
    namedBy: 'Leiden + agent:librarian@v1',
    purityEstimate: 0.94,
  },
  repro_lab: {
    id: 'repro_lab',
    label: 'Reproductions & Fixes',
    color: '#7C3AED',
    tint: 'rgba(124, 58, 237, 0.045)',
    border: 'rgba(124, 58, 237, 0.22)',
    description: 'Executable L0–L1 CPU experiments, injected failures, self-heal patches, and diffs.',
    namedBy: 'Leiden + agent:comparator@v1',
    purityEstimate: 0.96,
  },
};

export const RAG_TOPICS: Record<string, TopicCluster> = {
  retrieval: {
    id: 'retrieval',
    label: 'Hybrid Retrieval & RRF',
    color: '#3B4EE8',
    tint: 'rgba(59, 78, 232, 0.048)',
    border: 'rgba(59, 78, 232, 0.22)',
    description: 'BM25 lexical scoring combined with dense embeddings via rank fusion.',
    namedBy: 'Leiden + agent:synthesizer@v2',
    purityEstimate: 0.89,
  },
  verification: {
    id: 'verification',
    label: 'Citation Faithfulness',
    color: '#15803D',
    tint: 'rgba(21, 128, 61, 0.045)',
    border: 'rgba(21, 128, 61, 0.22)',
    description: 'Claim grounding, entailment checks, and adversarial Critic checks.',
    namedBy: 'Leiden + agent:critic@v2',
    purityEstimate: 0.92,
  },
};

export function createSeededAgents(): Record<string, AgentGenome> {
  return {
    // Retired ancestors for realistic Genome Lineage Tree
    'agent:reader@v1': {
      id: 'agent:reader@v1',
      role: 'reader',
      displayName: 'Reader',
      version: 1,
      promptVersion: 'reader.p1.0',
      promptSummary: 'Base PDF/HTML extractor without section breadcrumb capture.',
      toolAllowlist: ['read_node', 'extract_text'],
      modelTier: 'small-local',
      budget: { tokensUsed: 18400, tokensMax: 50000, minutesUsed: 4.1, minutesMax: 20, usdUsed: 0, usdMax: 0.5 },
      autonomyLevel: 'suggest',
      defaultAutonomy: 'suggest',
      lineage: [],
      lineageOp: 'init',
      status: 'retired',
      paused: true,
      currentStep: 'Archived (superseded by reader@v2)',
      currentWhy: 'Lower citation-span recall in shadow replay (0.68 vs 0.86).',
      confidence: 0.68,
      elapsedSec: 0,
      rewardHistory: [0.54, 0.61, 0.58, 0.63, 0.65],
      honesty: 'seeded_history',
      supportedTasks: ['reading'],
    },
    'agent:debugger@v2': {
      id: 'agent:debugger@v2',
      role: 'debugger',
      displayName: 'Debugger',
      version: 2,
      promptVersion: 'debugger.p2.1',
      promptSummary: 'Trace classifier without Fix Library hash lookup.',
      toolAllowlist: ['read_logs', 'propose_patch'],
      modelTier: 'small-local',
      budget: { tokensUsed: 29200, tokensMax: 60000, minutesUsed: 6.8, minutesMax: 25, usdUsed: 0.04, usdMax: 1.0 },
      autonomyLevel: 'suggest',
      defaultAutonomy: 'suggest',
      lineage: [],
      lineageOp: 'init',
      status: 'retired',
      paused: true,
      currentStep: 'Archived (superseded by debugger@v3)',
      currentWhy: 'Repeated torch.cuda patch search instead of using Fix Library.',
      confidence: 0.71,
      elapsedSec: 0,
      rewardHistory: [0.51, 0.59, 0.64, 0.62, 0.68],
      honesty: 'seeded_history',
      supportedTasks: ['debugging'],
    },

    // Active 9-role Guild (§8) — first 4 are Real live engines in the demo loop
    'agent:reader@v2': {
      id: 'agent:reader@v2',
      role: 'reader',
      displayName: 'Reader',
      version: 2,
      promptVersion: 'reader.p2.4',
      promptSummary: 'Extracts sections, breadcrumbs, equations & tags external text UNTRUSTED.',
      toolAllowlist: ['read_node', 'extract_pdf', 'extract_web', 'suggest_ghost_edge'],
      modelTier: 'small-local',
      budget: { tokensUsed: 14200, tokensMax: 60000, minutesUsed: 2.3, minutesMax: 30, usdUsed: 0, usdMax: 0.5 },
      autonomyLevel: 'act_with_undo',
      defaultAutonomy: 'act_with_undo',
      lineage: ['agent:reader@v1'],
      lineageOp: 'refine',
      status: 'active',
      paused: false,
      currentStep: 'Indexed 18 sources · watching ingest queue',
      currentWhy: 'Embedded 48-dim local vectors and scored kNN link pairs above 0.42.',
      confidence: 0.89,
      elapsedSec: 12,
      rewardHistory: [0.71, 0.74, 0.79, 0.82, 0.84, 0.87, 0.86, 0.89],
      honesty: 'real',
      supportedTasks: ['reading', 'extraction'],
    },
    'agent:env_builder@v2': {
      id: 'agent:env_builder@v2',
      role: 'env_builder',
      displayName: 'Env Builder',
      version: 2,
      promptVersion: 'env.p2.0',
      promptSummary: 'Infers locked dependencies via uv/Docker, caches env by content hash.',
      toolAllowlist: ['inspect_imports', 'uv_resolve', 'propose_install_t3'],
      modelTier: 'small-local',
      budget: { tokensUsed: 8400, tokensMax: 40000, minutesUsed: 1.9, minutesMax: 20, usdUsed: 0, usdMax: 0.5 },
      autonomyLevel: 'suggest',
      defaultAutonomy: 'suggest',
      lineage: [],
      lineageOp: 'init',
      status: 'active',
      paused: false,
      currentStep: 'Awaiting T3 approval: triton-cpu==0.4.2',
      currentWhy: 'Optional install cuts CPU block-tiling step time ~1.8×; T3 requires human sign-off.',
      confidence: 0.84,
      elapsedSec: 47,
      rewardHistory: [0.66, 0.72, 0.76, 0.79, 0.83, 0.81, 0.85],
      honesty: 'real',
      supportedTasks: ['env_build'],
    },
    'agent:runner@v2': {
      id: 'agent:runner@v2',
      role: 'runner',
      displayName: 'Runner',
      version: 2,
      promptVersion: 'runner.p2.2',
      promptSummary: 'Executes L0–L2 experiments in non-root, no-network CPU sandbox with quotas.',
      toolAllowlist: ['sandbox_run', 'stream_logs', 'capture_metrics', 'step_fidelity'],
      modelTier: 'small-local',
      budget: { tokensUsed: 11800, tokensMax: 50000, minutesUsed: 4.6, minutesMax: 25, usdUsed: 0, usdMax: 1.0 },
      autonomyLevel: 'within_budget',
      defaultAutonomy: 'within_budget',
      lineage: [],
      lineageOp: 'init',
      status: 'active',
      paused: false,
      currentStep: 'Completed run_2 (L1 Reduced · healed ×1)',
      currentWhy: 'Sandbox CPU cap 4 cores / 3.2 GB RAM; metrics saved with env hash uv-8d2f41a9c0.',
      confidence: 0.92,
      elapsedSec: 18,
      rewardHistory: [0.69, 0.75, 0.78, 0.85, 0.88, 0.90, 0.91],
      honesty: 'real',
      supportedTasks: ['execution'],
    },
    'agent:debugger@v3': {
      id: 'agent:debugger@v3',
      role: 'debugger',
      displayName: 'Debugger',
      version: 3,
      promptVersion: 'debugger.p3.2',
      promptSummary: 'Hashes traceback signatures, hits Fix Library first, caps retries at N=3.',
      toolAllowlist: ['read_logs', 'lookup_fix_library', 'apply_sandbox_patch', 'save_fix_pattern'],
      modelTier: 'medium-free',
      budget: { tokensUsed: 16500, tokensMax: 60000, minutesUsed: 3.2, minutesMax: 25, usdUsed: 0.02, usdMax: 1.0 },
      autonomyLevel: 'suggest',
      defaultAutonomy: 'suggest',
      lineage: ['agent:debugger@v2'],
      lineageOp: 'refine',
      status: 'active',
      paused: false,
      currentStep: 'Saved fix_1 (ImportError: torch.cuda)',
      currentWhy: 'Patched device resolution to CPU & reduced batch 32→8; future runs auto-heal.',
      confidence: 0.93,
      elapsedSec: 9,
      rewardHistory: [0.73, 0.78, 0.84, 0.87, 0.91, 0.90, 0.94, 0.93],
      honesty: 'real',
      supportedTasks: ['debugging'],
    },

    // Remaining 5 roles labeled `simulated` (scripted / cassette-backed per §15)
    'agent:synthesizer@v2': {
      id: 'agent:synthesizer@v2',
      role: 'synthesizer',
      displayName: 'Synthesizer',
      version: 2,
      promptVersion: 'synth.p2.0',
      promptSummary: 'Names Leiden communities, produces literature maps & structured related work.',
      toolAllowlist: ['read_graph', 'name_cluster', 'draft_summary'],
      modelTier: 'cassette',
      budget: { tokensUsed: 9100, tokensMax: 45000, minutesUsed: 1.4, minutesMax: 20, usdUsed: 0, usdMax: 0.5 },
      autonomyLevel: 'act_with_undo',
      defaultAutonomy: 'act_with_undo',
      lineage: [],
      lineageOp: 'init',
      status: 'active',
      paused: false,
      currentStep: 'Labeled 4 Leiden clusters (purity ~0.92)',
      currentWhy: 'LLM only names clusters after deterministic kNN community assignment.',
      confidence: 0.86,
      elapsedSec: 5,
      rewardHistory: [0.68, 0.74, 0.77, 0.81, 0.83, 0.85],
      honesty: 'simulated',
      supportedTasks: ['synthesis', 'reading'],
    },
    'agent:claim_extractor@v1': {
      id: 'agent:claim_extractor@v1',
      role: 'claim_extractor',
      displayName: 'Claim Extractor',
      version: 1,
      promptVersion: 'claim.p1.3',
      promptSummary: 'Decomposes papers into testable Claim nodes with source spans & metrics.',
      toolAllowlist: ['read_node', 'propose_claim_node'],
      modelTier: 'cassette',
      budget: { tokensUsed: 7600, tokensMax: 40000, minutesUsed: 1.1, minutesMax: 20, usdUsed: 0, usdMax: 0.5 },
      autonomyLevel: 'suggest',
      defaultAutonomy: 'suggest',
      lineage: [],
      lineageOp: 'init',
      status: 'active',
      paused: false,
      currentStep: 'Extracted 4 testable claims with spans',
      currentWhy: 'Mapped FlashAttention-2 Table 1 & StreamingLLM Fig 4 to expected deltas.',
      confidence: 0.82,
      elapsedSec: 7,
      rewardHistory: [0.64, 0.69, 0.73, 0.78, 0.80, 0.82],
      honesty: 'simulated',
      supportedTasks: ['extraction'],
    },
    'agent:librarian@v1': {
      id: 'agent:librarian@v1',
      role: 'librarian',
      displayName: 'Librarian',
      version: 1,
      promptVersion: 'lib.p1.1',
      promptSummary: 'Resolves arXiv, OpenAlex, Semantic Scholar, Crossref & related repos.',
      toolAllowlist: ['query_openalex', 'query_arxiv', 'propose_ghost_edge'],
      modelTier: 'cassette',
      budget: { tokensUsed: 5200, tokensMax: 35000, minutesUsed: 0.8, minutesMax: 15, usdUsed: 0, usdMax: 0.25 },
      autonomyLevel: 'suggest',
      defaultAutonomy: 'suggest',
      lineage: [],
      lineageOp: 'init',
      status: 'active',
      paused: false,
      currentStep: 'Queued 4 ghost edges awaiting review',
      currentWhy: 'High semantic + citation proximity between Ring Attention and PG-19.',
      confidence: 0.79,
      elapsedSec: 4,
      rewardHistory: [0.62, 0.67, 0.70, 0.74, 0.76, 0.78],
      honesty: 'simulated',
      supportedTasks: ['reading', 'synthesis'],
    },
    'agent:comparator@v1': {
      id: 'agent:comparator@v1',
      role: 'comparator',
      displayName: 'Comparator',
      version: 1,
      promptVersion: 'comp.p1.2',
      promptSummary: 'Compares L0–L2 runs vs paper baselines, explains gaps & runs ablations.',
      toolAllowlist: ['read_runs', 'compute_diff', 'update_verdict'],
      modelTier: 'cassette',
      budget: { tokensUsed: 6300, tokensMax: 35000, minutesUsed: 1.0, minutesMax: 15, usdUsed: 0, usdMax: 0.5 },
      autonomyLevel: 'act_with_undo',
      defaultAutonomy: 'act_with_undo',
      lineage: [],
      lineageOp: 'init',
      status: 'active',
      paused: false,
      currentStep: 'Explained +0.42 ppl gap on run_2',
      currentWhy: 'Attributed 62% of delta to L1 reduced token budget (8k vs 103M tokens).',
      confidence: 0.88,
      elapsedSec: 6,
      rewardHistory: [0.70, 0.75, 0.79, 0.83, 0.86, 0.88],
      honesty: 'simulated',
      supportedTasks: ['verification', 'synthesis'],
    },
    'agent:critic@v2': {
      id: 'agent:critic@v2',
      role: 'critic',
      displayName: 'Critic',
      version: 2,
      promptVersion: 'critic.p2.0',
      promptSummary: 'Adversarial read-only checker for unsupported claims & citation mismatches.',
      toolAllowlist: ['read_all', 'flag_claim', 'verify_doi'],
      modelTier: 'cassette',
      budget: { tokensUsed: 9800, tokensMax: 50000, minutesUsed: 2.0, minutesMax: 30, usdUsed: 0, usdMax: 0.5 },
      autonomyLevel: 'observe',
      defaultAutonomy: 'observe',
      lineage: [],
      lineageOp: 'init',
      status: 'active',
      paused: false,
      readOnly: true,
      currentStep: 'Always-on guard · 1 claim flagged partial',
      currentWhy: 'Read-only check: L1 CPU run cannot mark a GPU-speedup claim fully verified.',
      confidence: 0.95,
      elapsedSec: 3,
      rewardHistory: [0.80, 0.84, 0.87, 0.90, 0.92, 0.94, 0.95],
      honesty: 'simulated',
      supportedTasks: ['verification'],
    },
  };
}

export function createSeededBandits(): Record<string, BanditPosterior> {
  const entries: Array<[string, TaskType, number, number, number]> = [
    ['agent:reader@v2', 'reading', 14.2, 2.4, 15],
    ['agent:reader@v2', 'extraction', 8.6, 3.1, 10],
    ['agent:synthesizer@v2', 'synthesis', 11.4, 2.6, 12],
    ['agent:synthesizer@v2', 'reading', 7.2, 3.8, 9],
    ['agent:claim_extractor@v1', 'extraction', 10.8, 2.9, 12],
    ['agent:librarian@v1', 'reading', 8.9, 3.4, 10],
    ['agent:librarian@v1', 'synthesis', 6.4, 3.9, 8],
    ['agent:env_builder@v2', 'env_build', 9.7, 2.5, 10],
    ['agent:runner@v2', 'execution', 13.5, 2.1, 14],
    ['agent:debugger@v3', 'debugging', 15.1, 1.8, 15],
    ['agent:debugger@v2', 'debugging', 6.1, 5.4, 10],
    ['agent:comparator@v1', 'verification', 11.2, 2.3, 12],
    ['agent:comparator@v1', 'synthesis', 8.1, 3.2, 9],
    ['agent:critic@v2', 'verification', 16.4, 1.4, 16],
  ];

  const out: Record<string, BanditPosterior> = {};
  for (const [agentId, taskType, alpha, beta, trials] of entries) {
    out[`${agentId}::${taskType}`] = {
      agentId,
      taskType,
      alpha,
      beta,
      trials,
      seeded: true,
    };
  }
  return out;
}

export const SEEDED_REWARD_CURVE: RewardCurvePoint[] = [
  { step: 1, banditReward: 0.53, randomReward: 0.51, source: 'seeded', label: 'Trial 1 (cold prior)' },
  { step: 2, banditReward: 0.56, randomReward: 0.49, source: 'seeded', label: 'Trial 2 (explore)' },
  { step: 3, banditReward: 0.59, randomReward: 0.54, source: 'seeded', label: 'Trial 3 (reader@v1)' },
  { step: 4, banditReward: 0.62, randomReward: 0.50, source: 'seeded', label: 'Trial 4 (debugger@v2)' },
  { step: 5, banditReward: 0.66, randomReward: 0.53, source: 'seeded', label: 'Trial 5 (refine reader@v2)' },
  { step: 6, banditReward: 0.69, randomReward: 0.48, source: 'seeded', label: 'Trial 6 (shadow test)' },
  { step: 7, banditReward: 0.72, randomReward: 0.52, source: 'seeded', label: 'Trial 7 (bandit shift)' },
  { step: 8, banditReward: 0.74, randomReward: 0.55, source: 'seeded', label: 'Trial 8 (refine debugger@v3)' },
  { step: 9, banditReward: 0.77, randomReward: 0.51, source: 'seeded', label: 'Trial 9 (fix library hit)' },
  { step: 10, banditReward: 0.80, randomReward: 0.50, source: 'seeded', label: 'Trial 10 (critic verify)' },
  { step: 11, banditReward: 0.82, randomReward: 0.53, source: 'seeded', label: 'Trial 11 (exploit)' },
  { step: 12, banditReward: 0.84, randomReward: 0.52, source: 'seeded', label: 'Trial 12 (seeded end)' },
];

export const DEFAULT_CUSTOM_CATEGORIES = [
  { id: 'core_read', label: 'Must Read', color: '#3B4EE8' },
  { id: 'baseline', label: 'Baseline', color: '#0D9488' },
  { id: 'risk_flag', label: 'Needs Check', color: '#B45309' },
  { id: 'key_evidence', label: 'Key Evidence', color: '#15803D' },
];

export function getBaseSeedForWorkspace(ws: string): LedgerBaseSeed {
  return {
    topics: ws === 'rag-eval' ? RAG_TOPICS : ATTN_TOPICS,
    agents: createSeededAgents(),
    bandits: createSeededBandits(),
    customCategories: DEFAULT_CUSTOM_CATEGORIES,
    seededRewardCurve: SEEDED_REWARD_CURVE,
  };
}

/**
 * Generates the initial append-only event ledger for both seeded workspaces.
 * Every single node, edge, ghost suggestion, fix pattern, run, and pending T3 intent
 * enters through real ledger events so time-travel from seq #1 replays the full evolution!
 */
export function buildInitialSeedEvents(): LedgerEvent[] {
  const events: LedgerEvent[] = [];
  let seq = 0;

  const pushAttn = (
    actor: string,
    type: LedgerEvent['type'],
    payload: Record<string, unknown>,
    causation: number | null = null,
    intent: string | null = null,
    minuteOffset = 0
  ) => {
    seq += 1;
    const baseMs = Date.parse('2026-11-29T21:00:00Z') + (minuteOffset || seq * 1.4) * 60000;
    events.push({
      seq,
      ws: 'attn-study',
      branch: 'main',
      actor,
      type,
      payload,
      causation,
      intent,
      ts: new Date(baseMs).toISOString(),
      version: 1,
    });
    return seq;
  };

  // --- Cluster 1: IO-Aware & Tiled Attention (top-left: x 80..620, y 70..400) ---
  const sQ1 = pushAttn('human:researcher', 'NodeAdded', {
    id: 'q_cpu_tile',
    type: 'question',
    title: 'Does IO-aware tiling reproduce under CPU cache limits?',
    summary:
      'Core research question: verify exact online-softmax equivalence and reduced memory footprint on a 4–8 GB laptop CPU without CUDA.',
    x: 80,
    y: 70,
    topicId: 'io_aware',
    tags: ['core-question', 'cpu', 'tiling'],
    category: 'core_read',
    pinned: true,
    breadcrumb: 'Root workspace question',
  });

  const sFa1 = pushAttn('human:researcher', 'NodeAdded', {
    id: 'p_flash1',
    type: 'paper',
    title: 'FlashAttention: Fast and Memory-Efficient Exact Attention',
    url: 'https://arxiv.org/abs/2205.14135',
    summary:
      'IO-aware exact attention using tiling to reduce HBM reads/writes between GPU SRAM and main memory. Avoids materializing the N×N matrix.',
    x: 360,
    y: 65,
    topicId: 'io_aware',
    tags: ['attention', 'io-aware', 'sram', 'tiling'],
    category: 'core_read',
    untrusted: true,
    breadcrumb: 'Opened from arXiv while working on question: CPU cache limits',
    meta: {
      authors: 'Dao, Fu, Ermon, Rudra, Ré',
      year: 2022,
      venue: 'NeurIPS 2022',
      arxivId: '2205.14135',
      citationCount: 4120,
    },
  }, sQ1);

  const sFa2 = pushAttn('human:researcher', 'NodeAdded', {
    id: 'p_flash2',
    type: 'paper',
    title: 'FlashAttention-2: Better Parallelism & Work Partitioning',
    url: 'https://arxiv.org/abs/2307.08691',
    summary:
      'Reduces non-matmul FLOPs, parallelizes across sequence length, and improves warp partitioning for ~2× speedup over FlashAttention-1.',
    x: 80,
    y: 235,
    topicId: 'io_aware',
    tags: ['attention', 'io-aware', 'parallelism', 'softmax'],
    category: 'core_read',
    untrusted: true,
    breadcrumb: 'Followed citation from FlashAttention (2022)',
    meta: {
      authors: 'Tri Dao',
      year: 2023,
      venue: 'ICLR 2024',
      arxivId: '2307.08691',
      citationCount: 2340,
    },
  }, sFa1);

  const sCodeFa = pushAttn('agent:reader@v2', 'NodeAdded', {
    id: 'code_flash',
    type: 'code',
    title: 'Dao-AILab/flash-attention (ref block loop)',
    url: 'https://github.com/Dao-AILab/flash-attention',
    summary:
      'Reference Python/PyTorch tiled online-softmax loop + CUDA kernels. Contains direct torch.cuda device assumptions in train_bench.py.',
    x: 360,
    y: 235,
    topicId: 'io_aware',
    tags: ['pytorch', 'cuda', 'code', 'tiling'],
    category: 'baseline',
    untrusted: true,
    breadcrumb: 'Extracted repository link from FlashAttention-2 §4',
    meta: {
      authors: 'Dao-AILab',
      year: 2024,
      language: 'Python / CUDA',
    },
  }, sFa2);

  const sClaimExact = pushAttn('agent:claim_extractor@v1', 'NodeAdded', {
    id: 'cl_exact',
    type: 'claim',
    title: 'Claim: Tiled online softmax matches naive attention (Δ < 1e-3)',
    summary:
      'Blockwise tiled attention computes numerically exact attention without materializing the quadratic N×N score matrix.',
    x: 215,
    y: 395,
    topicId: 'io_aware',
    tags: ['claim', 'softmax', 'exactness', 'tiling'],
    category: 'key_evidence',
    honesty: 'simulated',
    breadcrumb: 'Extracted from FlashAttention-2 §3.1 Theorem 1',
    meta: {
      expectedMetric: 'max|O_tile - O_naive| < 1e-3',
      verdict: 'verified',
      confidence: 0.94,
      sourceSpan: 'Section 3.1, Algorithm 1 (p. 4)',
      criticStatus: 'passed',
      criticNote: 'Verified numerically at fp32 on CPU & fp16 spec.',
    },
  }, sFa2);

  // Accepted core edges in cluster 1
  pushAttn('agent:reader@v2', 'EdgeAccepted', {
    id: 'e_fa2_fa1',
    src: 'p_flash2',
    dst: 'p_flash1',
    type: 'cites',
    confidence: 0.98,
    provenance: 'agent',
    rationale: 'FlashAttention-2 explicitly builds on and benchmarks against FlashAttention-1.',
  }, sFa2);

  pushAttn('agent:reader@v2', 'EdgeAccepted', {
    id: 'e_code_fa2',
    src: 'code_flash',
    dst: 'p_flash2',
    type: 'derived_from',
    confidence: 0.96,
    provenance: 'agent',
    rationale: 'Official implementation repository linked in paper abstract.',
  }, sCodeFa);

  pushAttn('agent:claim_extractor@v1', 'EdgeAccepted', {
    id: 'e_cl_exact_fa2',
    src: 'cl_exact',
    dst: 'p_flash2',
    type: 'derived_from',
    confidence: 0.95,
    provenance: 'agent',
    rationale: 'Claim extracted directly from Algorithm 1 forward pass guarantee.',
  }, sClaimExact);

  pushAttn('human:researcher', 'EdgeAccepted', {
    id: 'e_fa1_q1',
    src: 'p_flash1',
    dst: 'q_cpu_tile',
    type: 'related',
    confidence: 1.0,
    provenance: 'human',
    rationale: 'Primary method investigated for CPU cache question.',
  }, sFa1);

  // --- Cluster 2: Sparse & Ring Context (top-right: x 740..1240, y 65..400) ---
  pushAttn('human:researcher', 'NodeAdded', {
    id: 'p_ring',
    type: 'paper',
    title: 'Ring Attention with Blockwise Transformers',
    url: 'https://arxiv.org/abs/2310.01889',
    summary:
      'Overlaps key-value block communication across devices in a ring with blockwise attention computation for near-infinite context.',
    x: 740,
    y: 65,
    topicId: 'sparse_long',
    tags: ['ring', 'long-context', 'blockwise', 'attention'],
    untrusted: true,
    breadcrumb: 'Added while exploring scaling past single-device memory',
    meta: {
      authors: 'Liu, Zaharia, Abbeel',
      year: 2023,
      venue: 'ICLR 2024',
      arxivId: '2310.01889',
      citationCount: 890,
    },
  });

  const sStream = pushAttn('human:researcher', 'NodeAdded', {
    id: 'p_streaming',
    type: 'paper',
    title: 'Efficient Streaming LLMs with Attention Sinks',
    url: 'https://arxiv.org/abs/2309.17453',
    summary:
      'Keeping the first 4 initial tokens (attention sinks) alongside a rolling KV window stabilizes perplexity up to 4M tokens without retraining.',
    x: 1015,
    y: 65,
    topicId: 'sparse_long',
    tags: ['sparse', 'kv-cache', 'streaming', 'long-context'],
    category: 'core_read',
    untrusted: true,
    breadcrumb: 'Opened from X thread on infinite-length inference',
    meta: {
      authors: 'Xiao, Tian, Chen, Han, Lewis',
      year: 2023,
      venue: 'ICLR 2024',
      arxivId: '2309.17453',
      citationCount: 1150,
    },
  });

  const sLongf = pushAttn('agent:librarian@v1', 'NodeAdded', {
    id: 'p_longformer',
    type: 'paper',
    title: 'Longformer: The Long-Document Transformer',
    url: 'https://arxiv.org/abs/2004.05150',
    summary:
      'Combines local dilated sliding-window attention with task-motivated global attention tokens to scale linearly O(N).',
    x: 740,
    y: 235,
    topicId: 'sparse_long',
    tags: ['sparse', 'sliding-window', 'linear', 'attention'],
    untrusted: true,
    honesty: 'simulated',
    breadcrumb: 'Suggested by Librarian from StreamingLLM citations',
    meta: {
      authors: 'Beltagy, Peters, Cohan',
      year: 2020,
      venue: 'arXiv:2004.05150',
      arxivId: '2004.05150',
      citationCount: 6400,
    },
  }, sStream);

  const sClaimSink = pushAttn('agent:claim_extractor@v1', 'NodeAdded', {
    id: 'cl_sinks',
    type: 'claim',
    title: 'Claim: 4 sink tokens keep ppl < 6.0 past 100k context',
    summary:
      'Adding 4 initial KV sink tokens prevents sliding-window perplexity explosion after context length exceeds training window.',
    x: 1015,
    y: 235,
    topicId: 'sparse_long',
    tags: ['claim', 'perplexity', 'kv-cache', 'sparse'],
    honesty: 'simulated',
    breadcrumb: 'Extracted from StreamingLLM Table 2',
    meta: {
      expectedMetric: 'WikiText ppl Δ < +0.3 at 64k',
      verdict: 'untested',
      confidence: 0.77,
      sourceSpan: 'Section 3.2, Figure 4 (p. 6)',
      criticStatus: 'pending',
    },
  }, sStream);

  pushAttn('human:researcher', 'NodeAdded', {
    id: 'note_bw',
    type: 'note',
    title: 'Lab Note: CPU L2/L3 cache vs GPU SRAM',
    summary:
      'Tile size B=64 fits cleanly in laptop L2 (512 KB). Private reminder: benchmark batch=8 vs batch=4 before final writeup.',
    x: 878,
    y: 395,
    topicId: 'sparse_long',
    tags: ['memory', 'cpu', 'note', 'tiling'],
    notes: [
      {
        id: 'nt_priv_1',
        text: 'Private draft note: double-check supervisor funding note before exporting PDF.',
        author: 'human:researcher',
        ts: '2026-11-29T21:18:00Z',
        private: true,
        seq: 14,
      },
    ],
  });

  pushAttn('agent:librarian@v1', 'EdgeAccepted', {
    id: 'e_stream_longf',
    src: 'p_streaming',
    dst: 'p_longformer',
    type: 'cites',
    confidence: 0.89,
    provenance: 'agent',
    rationale: 'Contrasts rolling attention sinks against static sliding window patterns.',
  }, sLongf);

  pushAttn('agent:claim_extractor@v1', 'EdgeAccepted', {
    id: 'e_clsink_stream',
    src: 'cl_sinks',
    dst: 'p_streaming',
    type: 'derived_from',
    confidence: 0.93,
    provenance: 'agent',
    rationale: 'Claim extracted from StreamingLLM evaluation section.',
  }, sClaimSink);

  // --- Cluster 3: Benchmarks & Datasets (bottom-left: x 80..620, y 565..780) ---
  pushAttn('human:researcher', 'NodeAdded', {
    id: 'ds_wikitext',
    type: 'dataset',
    title: 'WikiText-103 (L1 slice: 8k tokens)',
    url: 'https://huggingface.co/datasets/wikitext',
    summary:
      '103M-token verified Wikipedia corpus. For laptop CPU L1 reproduction we sample deterministic 8,192-token validation split.',
    x: 80,
    y: 590,
    topicId: 'eval_bench',
    tags: ['dataset', 'wikitext', 'perplexity', 'benchmark'],
    category: 'baseline',
    meta: {
      datasetRows: '103M tokens (L1: 8k)',
      year: 2016,
      authors: 'Merity et al.',
    },
  });

  pushAttn('agent:librarian@v1', 'NodeAdded', {
    id: 'ds_pg19',
    type: 'dataset',
    title: 'PG-19 Long Book Corpus',
    url: 'https://github.com/google-deepmind/pg19',
    summary:
      'Project Gutenberg books pre-1919 used to stress-test perplexity over 32k–1M token sequences.',
    x: 360,
    y: 590,
    topicId: 'eval_bench',
    tags: ['dataset', 'pg19', 'long-context', 'perplexity'],
    honesty: 'simulated',
    meta: {
      datasetRows: '28,752 books',
      year: 2019,
      authors: 'Rae et al.',
    },
  });

  pushAttn('human:researcher', 'NodeAdded', {
    id: 'p_longbench',
    type: 'page',
    title: 'LongBench Bilingual Multi-Task Eval',
    url: 'https://github.com/THUDM/LongBench',
    summary:
      '21 long-context benchmarks across QA, summarization, and code completion showing retrieval degradation beyond 16k tokens.',
    x: 80,
    y: 755,
    topicId: 'eval_bench',
    tags: ['benchmark', 'long-context', 'eval'],
    untrusted: true,
    meta: {
      authors: 'Bai et al.',
      year: 2023,
    },
  });

  pushAttn('agent:claim_extractor@v1', 'NodeAdded', {
    id: 'cl_speedup',
    type: 'claim',
    title: 'Claim: Tiling achieves 2.0× wall-clock speedup on CPU',
    summary:
      'Hypothesis testing whether GPU-SRAM 2× speedup transfers directly to pure-Python PyTorch CPU loops without AVX/Triton kernel.',
    x: 360,
    y: 755,
    topicId: 'eval_bench',
    tags: ['claim', 'cpu', 'speedup', 'tiling'],
    category: 'risk_flag',
    meta: {
      expectedMetric: '2.0× wall-clock speedup vs naive',
      verdict: 'contradicted',
      confidence: 0.88,
      sourceSpan: 'Workspace hypothesis #H2',
      criticStatus: 'passed',
      criticNote: 'L1 CPU run measured 0.84× speed without Triton kernel (Python loop overhead), contradicting 2.0× speedup.',
    },
  });

  // --- Cluster 4: Reproductions & Fixes (bottom-right: x 760..1320, y 565..780) ---
  const envHash = computeEnvLockHash(['torch==2.3.1+cpu', 'numpy==1.26.4', 'einops==0.8.0']);

  const sClaimPpl = pushAttn('agent:claim_extractor@v1', 'NodeAdded', {
    id: 'cl_ppl',
    type: 'claim',
    title: 'Claim: Flash-Attn matches baseline WikiText ppl (18.4)',
    summary:
      'FlashAttention-2 reproduces reference autoregressive language model validation perplexity within ±0.15 across 3 seeds.',
    x: 740,
    y: 590,
    topicId: 'repro_lab',
    tags: ['claim', 'perplexity', 'wikitext', 'reproduce'],
    category: 'key_evidence',
    meta: {
      expectedMetric: 'WikiText ppl = 18.40 ± 0.15',
      verdict: 'partial',
      confidence: 0.83,
      sourceSpan: 'FlashAttention-2 §4.3 GPT-2 small',
      criticStatus: 'flagged',
      criticNote: 'Scaled L1 result (18.82 ppl on 8k slice). Cannot label "fully reproduced" below L2.',
    },
  });

  const sExp1 = pushAttn('human:researcher', 'NodeAdded', {
    id: 'exp_flash_l1',
    type: 'experiment',
    title: 'Exp #1: Flash-Attn Block Tiling (L1 CPU)',
    summary:
      'Reproduce online-softmax attention block loop on WikiText-103 8k slice. lr=3e-4, block=64, seeds=[42, 7], no-network sandbox.',
    x: 1015,
    y: 590,
    topicId: 'repro_lab',
    tags: ['experiment', 'tiling', 'wikitext', 'cpu'],
    meta: {
      experimentId: 'exp_flash_l1',
      claimId: 'cl_ppl',
      fidelity: 'L1',
      envLockHash: envHash,
      config: { lr: 0.0003, batch_size: 8, block_size: 64, epochs: 3, seeds: '42,7', device: 'cpu' },
    },
  }, sClaimPpl);

  pushAttn('agent:runner@v2', 'ExperimentCreated', {
    experimentId: 'exp_flash_l1',
    title: 'Exp #1: Flash-Attn Block Tiling (L1 CPU)',
    claimId: 'cl_ppl',
    fidelity: 'L1',
  }, sExp1);

  const sRun1 = pushAttn('agent:runner@v2', 'NodeAdded', {
    id: 'run_1_fail',
    type: 'run',
    title: 'Run #1 · Failed (torch.cuda)',
    summary:
      'Attempt 1 crashed at line 42 due to hardcoded GPU import/device assumption on CPU-only sandbox.',
    x: 740,
    y: 748,
    topicId: 'repro_lab',
    tags: ['run', 'cuda', 'error', 'injected'],
    honesty: 'injected_failure',
    meta: {
      runId: 'run_1',
      experimentId: 'exp_flash_l1',
      fidelity: 'L1',
      envLockHash: envHash,
      runStatus: 'failed',
      attempt: 1,
      durationSec: 1.4,
      costUsd: 0,
      errorSignature: 'ImportError: torch.cuda.is_available() == False',
      logs: [
        '[sandbox] non-root uid=1000 · network=DISABLED · ram_cap=4096MB',
        `[env] cached lock hash ${envHash} (0.2s)`,
        '[run_1] python train_bench.py --fidelity L1 --lr 3e-4 --batch 32',
        'Traceback (most recent call last):',
        '  File "train_bench.py", line 42, in <module>',
        '    q, k, v = q.cuda(), k.cuda(), v.cuda()',
        'ImportError: torch.cuda unavailable on CPU-only host [INJECTED FAILURE]',
        '[exit] code=1 · dispatching trace to agent:debugger@v3',
      ],
    },
  }, sExp1);

  const sig1 = 'ImportError: torch.cuda';
  const sigHash1 = fnvHash(sig1, 10);

  pushAttn('agent:runner@v2', 'RunFailed', {
    nodeId: 'run_1_fail',
    runId: 'run_1',
    signature: sig1,
    signatureHash: sigHash1,
    fidelity: 'L1',
  }, sRun1);

  const sFix1 = pushAttn('agent:debugger@v3', 'NodeAdded', {
    id: 'fix_1_node',
    type: 'fix',
    title: 'Fix #1 · patch:device=cpu + batch=8',
    summary:
      'Replaced .cuda() calls with torch.device("cpu"), lowered batch 32→8 to respect 4 GB RAM cap, saved to Fix Library.',
    x: 1015,
    y: 748,
    topicId: 'repro_lab',
    tags: ['fix', 'cuda', 'cpu', 'patch'],
    honesty: 'real',
    meta: {
      fixPatternId: 'fix_1',
      errorSignature: sig1,
      fixDiff: `--- a/train_bench.py\n+++ b/train_bench.py\n@@ -40,3 +40,4 @@\n-device = "cuda:0"\n-batch_size = 32\n+device = torch.device("cuda" if torch.cuda.is_available() else "cpu")\n+batch_size = 8  # CPU memory deviation (4GB cap)\n q, k, v = q.to(device), k.to(device), v.to(device)`,
    },
  }, sRun1);

  pushAttn('agent:debugger@v3', 'FixPatternSaved', {
    pattern: {
      id: 'fix_1',
      signature: sig1,
      signatureHash: sigHash1,
      category: 'gpu_assumption',
      summary: 'Patch hardcoded .cuda() to dynamic CPU device & shrink batch 32→8',
      fixDiff: 'patch:device=cpu, batch_size=8',
      preconditions: ['cuda_available == false', 'ram_mb <= 8192'],
      successCount: 1,
      failureCount: 0,
      lastUsedSeq: seq + 1,
      lastUsedTs: '2026-11-29T21:41:00Z',
      requiresApproval: false,
    },
  }, sFix1);

  pushAttn('agent:debugger@v3', 'FixApplied', {
    run: 'run_1',
    signature: sig1,
    fix: 'patch:device=cpu',
    fidelity: 'L1',
    pattern: 'fix_1',
    summary: 'Patched GPU assumption to CPU & flagged deviation in run metadata.',
  }, sFix1);

  const sRun2 = pushAttn('agent:runner@v2', 'NodeAdded', {
    id: 'run_2_ok',
    type: 'run',
    title: 'Run #2 · Succeeded (L1 · healed ×1)',
    summary:
      'Scaled result on WikiText-103 8k slice: val_ppl 18.82 (paper 18.40, Δ +0.42), max|Δsoftmax| = 2.1e-4, peak RAM 1.42 GB.',
    x: 878,
    y: 902,
    topicId: 'repro_lab',
    tags: ['run', 'healed', 'perplexity', 'l1'],
    category: 'key_evidence',
    meta: {
      runId: 'run_2',
      experimentId: 'exp_flash_l1',
      fidelity: 'L1',
      envLockHash: envHash,
      runStatus: 'healed',
      attempt: 2,
      healedCount: 1,
      fixPatternId: 'fix_1',
      durationSec: 11.8,
      costUsd: 0.0,
      metrics: {
        val_ppl: 18.82,
        softmax_err: '2.1e-4',
        peak_ram_gb: 1.42,
        speedup_vs_naive: '0.84×',
        seeds: '2 (42, 7)',
      },
      paperMetrics: {
        val_ppl: 18.4,
        softmax_err: '< 1e-3',
        peak_ram_gb: 1.38,
        speedup_vs_naive: '2.0× (A100)',
      },
      config: { lr: 0.0003, batch_size: 8, block_size: 64, epochs: 3, device: 'cpu' },
      gapExplanation:
        'Δppl = +0.42 vs paper (18.82 vs 18.40). Scaled L1 result — 62% attributed to 8k token subsample, 24% to 3 epochs vs 10, 14% to batch=8 CPU deviation.',
      ablationAttribution: [
        { key: 'dataset_scale (8k vs 103M)', delta: '+0.26 ppl', sharePct: 62 },
        { key: 'epochs (3 vs 10)', delta: '+0.10 ppl', sharePct: 24 },
        { key: 'batch_size (8 vs 32)', delta: '+0.06 ppl', sharePct: 14 },
      ],
      logs: [
        '[sandbox] non-root uid=1000 · network=DISABLED · ram_cap=4096MB',
        `[fix_lib] applied fix_1 (patch:device=cpu, batch_size=8)`,
        '[run_2] epoch 1/3 · loss=3.41 · ppl=30.26 · ram=1.31GB',
        '[run_2] epoch 2/3 · loss=3.08 · ppl=21.75 · ram=1.39GB',
        '[run_2] epoch 3/3 · loss=2.935 · ppl=18.82 · max|Δsoftmax|=2.1e-4',
        '[result] fidelity=L1 (SCALED RESULT — not full reproduction) · exit=0',
      ],
    },
  }, sFix1);

  pushAttn('agent:runner@v2', 'RunSucceeded', {
    nodeId: 'run_2_ok',
    runId: 'run_2',
    fidelity: 'L1',
    healedCount: 1,
    durationSec: 11.8,
  }, sRun2);

  // Accepted experiment/repro edges
  pushAttn('agent:runner@v2', 'EdgeAccepted', {
    id: 'e_exp_cl',
    src: 'exp_flash_l1',
    dst: 'cl_ppl',
    type: 'derived_from',
    confidence: 0.99,
    provenance: 'agent',
    rationale: 'Experiment spec generated to evaluate claim cl_ppl.',
  }, sExp1);

  pushAttn('agent:runner@v2', 'EdgeAccepted', {
    id: 'e_run1_exp',
    src: 'run_1_fail',
    dst: 'exp_flash_l1',
    type: 'runs',
    confidence: 1.0,
    provenance: 'agent',
    rationale: 'Attempt 1 execution of exp_flash_l1.',
  }, sRun1);

  pushAttn('agent:debugger@v3', 'EdgeAccepted', {
    id: 'e_fix1_run1',
    src: 'fix_1_node',
    dst: 'run_1_fail',
    type: 'fixes',
    confidence: 0.96,
    provenance: 'agent',
    rationale: 'Patches ImportError: torch.cuda raised by run_1.',
  }, sFix1);

  pushAttn('agent:runner@v2', 'EdgeAccepted', {
    id: 'e_run2_fix1',
    src: 'run_2_ok',
    dst: 'fix_1_node',
    type: 'derived_from',
    confidence: 0.98,
    provenance: 'agent',
    rationale: 'Retry execution incorporating fix_1 patch.',
  }, sRun2);

  pushAttn('agent:comparator@v1', 'EdgeAccepted', {
    id: 'e_run2_cl',
    src: 'run_2_ok',
    dst: 'cl_ppl',
    type: 'supports',
    confidence: 0.83,
    provenance: 'agent',
    rationale: 'Partial scaled support at L1: val_ppl 18.82 vs reported 18.40 (Δ +0.42).',
  }, sRun2);

  pushAttn('agent:comparator@v1', 'EdgeAccepted', {
    id: 'e_run2_clexact',
    src: 'run_2_ok',
    dst: 'cl_exact',
    type: 'supports',
    confidence: 0.94,
    provenance: 'agent',
    rationale: 'Measured max|O_tile - O_naive| = 2.1e-4 (< 1e-3 threshold).',
  }, sRun2);

  pushAttn('agent:comparator@v1', 'EdgeAccepted', {
    id: 'e_run2_clspd',
    src: 'run_2_ok',
    dst: 'cl_speedup',
    type: 'contradicts',
    confidence: 0.88,
    provenance: 'agent',
    rationale: 'Pure-PyTorch CPU tiled loop ran at 0.84× speed vs naive attention.',
  }, sRun2);

  pushAttn('human:researcher', 'EdgeAccepted', {
    id: 'e_wiki_exp',
    src: 'exp_flash_l1',
    dst: 'ds_wikitext',
    type: 'derived_from',
    confidence: 1.0,
    provenance: 'human',
    rationale: 'Uses deterministic 8k-token slice of WikiText-103.',
  }, sExp1);

  // --- GHOST EDGES (dashed, unaccepted — Rule #9: low-confidence AI output is a ghost!) ---
  pushAttn('agent:librarian@v1', 'EdgeSuggested', {
    id: 'g_ring_fa2',
    src: 'p_ring',
    dst: 'p_flash2',
    type: 'cites',
    confidence: 0.86,
    provenance: 'algorithm',
    state: 'ghost',
    rationale:
      'Ring Attention distributes FlashAttention-2 blockwise online softmax across devices (89% semantic similarity, shared tiling formalism).',
    features: { semantic: 0.89, citation: 0.84, llm: 0.86, cooccurrence: 0.78 },
  });

  pushAttn('agent:librarian@v1', 'EdgeSuggested', {
    id: 'g_ring_pg19',
    src: 'p_ring',
    dst: 'ds_pg19',
    type: 'related',
    confidence: 0.74,
    provenance: 'algorithm',
    state: 'ghost',
    rationale:
      'Both target >100k token sequence evaluation; PG-19 books fit Ring Attention scaling experiments.',
    features: { semantic: 0.76, citation: 0.68, llm: 0.79, cooccurrence: 0.65 },
  });

  pushAttn('agent:reader@v2', 'EdgeSuggested', {
    id: 'g_note_code',
    src: 'note_bw',
    dst: 'code_flash',
    type: 'related',
    confidence: 0.79,
    provenance: 'algorithm',
    state: 'ghost',
    rationale:
      'Lab note on B=64 L2 cache tile sizing directly informs block loop parameters in train_bench.py.',
    features: { semantic: 0.81, citation: 0.65, llm: 0.85, cooccurrence: 0.90 },
  });

  pushAttn('agent:librarian@v1', 'EdgeSuggested', {
    id: 'g_stream_longb',
    src: 'p_streaming',
    dst: 'p_longbench',
    type: 'related',
    confidence: 0.64,
    provenance: 'algorithm',
    state: 'ghost',
    rationale:
      'Potential evaluation bridge: attention sinks keep perplexity flat but may drop needle recall on LongBench QA.',
    features: { semantic: 0.69, citation: 0.48, llm: 0.74, cooccurrence: 0.60 },
  });

  // --- Pre-queued Pending T3 Intent (Action Gateway — The Leash) ---
  const expIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const intentId = 'int_12';
  pushAttn('agent:env_builder@v2', 'IntentProposed', {
    intent: {
      id: intentId,
      ws: 'attn-study',
      agentId: 'agent:env_builder@v2',
      agentRole: 'env_builder',
      action: 'install_package',
      title: 'Install triton-cpu==0.4.2 in sandbox venv',
      why: 'Optional AVX2 tiled-softmax backend cuts L1 CPU run time from ~11.8s to ~6.4s and tests whether compiled tiling fixes the 0.84× speedup gap.',
      evidence: 'Triggered by run_2 (0.84× speed) contradicting claim cl_speedup.',
      tier: 'T3',
      costEstimate: '0.00 USD · +42 MB disk · ~14s uv resolve',
      preview: 'uv pip install --locked triton-cpu==0.4.2\n# new env hash: uv-4a91ce77b2 (sandbox only, no-net after wheel fetch)',
      commandType: 'ApplyEnvInstall',
      commandPayload: {
        package: 'triton-cpu==0.4.2',
        newEnvHash: 'uv-4a91ce77b2',
        targetExpId: 'exp_flash_l1',
      },
      state: 'pending',
      requiresSecondConfirm: true,
      createdSeq: seq + 1,
      ts: new Date('2026-11-29T21:56:00Z').toISOString(),
      signedToken: signDeepLinkToken(intentId, 'attn-study', expIso),
      tokenExpiresAt: expIso,
    },
  }, sRun2, intentId);

  // --- Secondary Workspace: rag-eval ---
  let rSeq = 0;
  const pushRag = (actor: string, type: LedgerEvent['type'], payload: Record<string, unknown>) => {
    rSeq += 1;
    events.push({
      seq: rSeq,
      ws: 'rag-eval',
      branch: 'main',
      actor,
      type,
      payload,
      causation: rSeq > 1 ? rSeq - 1 : null,
      intent: null,
      ts: new Date(Date.parse('2026-11-28T16:15:00Z') + rSeq * 120000).toISOString(),
      version: 1,
    });
  };

  pushRag('human:researcher', 'NodeAdded', {
    id: 'rag_q1',
    type: 'question',
    title: 'Does RRF fusion cut citation hallucinations vs pure vector search?',
    summary: 'Measure unsupported claim rate across BM25-only, dense-only, and BM25+dense RRF (k=60).',
    x: 140,
    y: 120,
    topicId: 'retrieval',
    tags: ['rag', 'rrf', 'hallucination'],
    pinned: true,
  });
  pushRag('human:researcher', 'NodeAdded', {
    id: 'rag_p1',
    type: 'paper',
    title: 'Reciprocal Rank Fusion outperforms Condorcet & individual methods',
    summary: 'Classic Cormack et al. formulation: RRF(d) = Σ 1/(k + r(d)) with k=60 yields strong zero-tuning rank combination.',
    x: 440,
    y: 120,
    topicId: 'retrieval',
    tags: ['rrf', 'bm25', 'retrieval'],
    meta: { authors: 'Cormack, Clarke, Buettcher', year: 2009, venue: 'SIGIR 2009' },
  });
  pushRag('human:researcher', 'NodeAdded', {
    id: 'rag_p2',
    type: 'paper',
    title: 'ALCE: Enabling LLMs to Generate Text with Citations',
    summary: 'Evaluates citation recall and precision using NLI entailment models across QA benchmarks.',
    x: 820,
    y: 120,
    topicId: 'verification',
    tags: ['citation', 'faithfulness', 'eval'],
    meta: { authors: 'Gao et al.', year: 2023, venue: 'EMNLP 2023' },
  });
  pushRag('agent:claim_extractor@v1', 'NodeAdded', {
    id: 'rag_cl1',
    type: 'claim',
    title: 'Claim: Hybrid RRF improves exact-term recall +11% over dense',
    summary: 'Rare acronyms, dataset names, and error codes benefit heavily from lexical BM25 fusion.',
    x: 440,
    y: 310,
    topicId: 'retrieval',
    tags: ['claim', 'bm25', 'vector', 'rrf'],
    meta: { verdict: 'verified', confidence: 0.91, expectedMetric: 'Recall@10 +11%' },
  });
  pushRag('agent:runner@v2', 'NodeAdded', {
    id: 'rag_run1',
    type: 'run',
    title: 'Run #1 · Hybrid FTS5 + Vec Eval (L1)',
    summary: 'p95 query latency 4.2 ms local; Recall@10 = 0.89 (hybrid) vs 0.77 (dense-only).',
    x: 820,
    y: 310,
    topicId: 'verification',
    tags: ['run', 'fts5', 'benchmark'],
    meta: {
      fidelity: 'L1',
      runStatus: 'succeeded',
      envLockHash: 'uv-9c12ab44e1',
      metrics: { recall_at_10: 0.89, dense_only: 0.77, p95_ms: 4.2 },
    },
  });
  pushRag('agent:reader@v2', 'EdgeAccepted', {
    id: 're_1',
    src: 'rag_p1',
    dst: 'rag_q1',
    type: 'related',
    confidence: 0.95,
    provenance: 'agent',
    rationale: 'Core fusion formula tested by workspace question.',
  });
  pushRag('agent:comparator@v1', 'EdgeAccepted', {
    id: 're_2',
    src: 'rag_run1',
    dst: 'rag_cl1',
    type: 'supports',
    confidence: 0.91,
    provenance: 'agent',
    rationale: 'Measured +12% Recall@10 gain on rare identifiers.',
  });
  pushRag('agent:librarian@v1', 'EdgeSuggested', {
    id: 're_ghost_1',
    src: 'rag_p2',
    dst: 'rag_cl1',
    type: 'related',
    confidence: 0.78,
    provenance: 'algorithm',
    state: 'ghost',
    rationale: 'Higher retrieval recall typically boosts ALCE citation precision.',
    features: { semantic: 0.79, citation: 0.72, llm: 0.82, cooccurrence: 0.75 },
  });

  return events;
}

/**
 * 6 pre-pasted demo links from §16 (P1 acceptance: paste 6 links -> clusters + ghost edges)
 */
export interface DemoLinkPreset {
  id: string;
  type: NodeType;
  title: string;
  url: string;
  summary: string;
  tags: string[];
  suggestedTopic: string;
  authors?: string;
  year?: number;
  venue?: string;
  extractedClaim?: { title: string; expectedMetric: string };
}

export const SIX_DEMO_LINKS: DemoLinkPreset[] = [
  {
    id: 'demo_gqa',
    type: 'paper',
    title: 'GQA: Training Generalized Multi-Query Transformer Models',
    url: 'https://arxiv.org/abs/2305.13245',
    summary:
      'Shares key-value heads across query groups to slash KV-cache memory bandwidth while retaining near multi-head attention quality.',
    tags: ['attention', 'kv-cache', 'memory', 'gqa'],
    suggestedTopic: 'io_aware',
    authors: 'Ainslie et al.',
    year: 2023,
    venue: 'EMNLP 2023',
    extractedClaim: {
      title: 'Claim: GQA-8 cuts KV cache 4× with <0.3% quality drop',
      expectedMetric: 'KV RAM −75%, Δscore < 0.3%',
    },
  },
  {
    id: 'demo_paged',
    type: 'paper',
    title: 'vLLM: Efficient Memory Management with PagedAttention',
    url: 'https://arxiv.org/abs/2309.06180',
    summary:
      'Applies OS virtual memory paging to KV cache blocks, eliminating fragmentation waste during long-context batched serving.',
    tags: ['memory', 'kv-cache', 'attention', 'tiling'],
    suggestedTopic: 'io_aware',
    authors: 'Kwon et al.',
    year: 2023,
    venue: 'SOSP 2023',
  },
  {
    id: 'demo_yarn',
    type: 'paper',
    title: 'YaRN: Efficient Context Window Extension of LLMs',
    url: 'https://arxiv.org/abs/2309.00071',
    summary:
      'Frequency-aware RoPE interpolation extends context windows to 128k tokens using 10× fewer fine-tuning tokens than linear scaling.',
    tags: ['long-context', 'rope', 'perplexity', 'sparse'],
    suggestedTopic: 'sparse_long',
    authors: 'Peng et al.',
    year: 2023,
    venue: 'ICLR 2024',
  },
  {
    id: 'demo_mamba2',
    type: 'paper',
    title: 'Transformers are SSMs: Structured State Space Duality (Mamba-2)',
    url: 'https://arxiv.org/abs/2405.21060',
    summary:
      'Connects linear attention and state-space models via structured semiseparable matrices, enabling hardware-efficient blockwise matmuls.',
    tags: ['linear', 'long-context', 'attention', 'blockwise'],
    suggestedTopic: 'sparse_long',
    authors: 'Dao & Gu',
    year: 2024,
    venue: 'ICML 2024',
  },
  {
    id: 'demo_ruler',
    type: 'dataset',
    title: 'RULER: What is the Real Context Size of Your Long-Context LM?',
    url: 'https://github.com/hsiehjackson/RULER',
    summary:
      'Synthetic needle, variable-tracking, and aggregation benchmark revealing effective context drops well below claimed window size.',
    tags: ['benchmark', 'long-context', 'eval', 'dataset'],
    suggestedTopic: 'eval_bench',
    authors: 'Hsieh et al.',
    year: 2024,
    venue: 'COLM 2024',
  },
  {
    id: 'demo_miniflash',
    type: 'code',
    title: 'lucidrains/flash-attention-minimal-cpu',
    url: 'https://github.com/example/flash-attention-minimal-cpu',
    summary:
      '120-line pure-PyTorch online softmax reference designed for laptop CPU verification and ablation sweeps on WikiText slices.',
    tags: ['pytorch', 'cpu', 'code', 'softmax', 'tiling'],
    suggestedTopic: 'repro_lab',
    authors: 'Open Community',
    year: 2025,
  },
];

/**
 * 10 realistic injected-failure scenarios (§9, §17, §18)
 */
export const INJECTED_FAILURES: InjectedFailureSpec[] = [
  {
    id: 'fail_cuda_import',
    name: 'torch.cuda unavailable on CPU',
    category: 'gpu_assumption',
    signature: 'ImportError: torch.cuda',
    errorLog: [
      '  File "train_bench.py", line 42, in forward',
      '    q, k, v = q.cuda(), k.cuda(), v.cuda()',
      'ImportError: torch.cuda unavailable on CPU-only sandbox [INJECTED FAILURE]',
    ],
    fixSummary: 'Patch hardcoded .cuda() to dynamic CPU device & shrink batch 32→8',
    fixDiff: '-q.cuda()\n+q.to(torch.device("cpu")) # batch=8',
    requiresT3Approval: false,
    metricDeltaNote: 'CPU fp32 numerical match Δ=1.9e-4; throughput scaled to laptop cores.',
  },
  {
    id: 'fail_oom_ram',
    name: 'CPU RAM OOM (> 4 GB quota)',
    category: 'memory_time',
    signature: 'MemoryError: sandbox cgroup OOM killed (>4096MB)',
    errorLog: [
      '  File "train_bench.py", line 88, in attention_step',
      '    scores = torch.matmul(q, k.transpose(-1, -2))',
      'MemoryError: sandbox cgroup OOM killed (>4096MB) [INJECTED FAILURE]',
    ],
    fixSummary: 'Step down fidelity ladder (seq_len 2048→512) + enable grad accumulation ×4',
    fixDiff: '-seq_len = 2048; grad_accum = 1\n+seq_len = 512; grad_accum = 4  # fidelity step-down',
    requiresT3Approval: false,
    fidelityStepDown: 'L0',
    metricDeltaNote: 'Stepped down to L0 Smoke to honor 4 GB cgroup limit; directionally consistent.',
  },
  {
    id: 'fail_missing_einops',
    name: 'Missing dependency: einops',
    category: 'dependency',
    signature: 'ModuleNotFoundError: No module named einops',
    errorLog: [
      '  File "model.py", line 7, in <module>',
      '    from einops import rearrange',
      'ModuleNotFoundError: No module named "einops" [INJECTED FAILURE]',
    ],
    fixSummary: 'Install pinned einops==0.8.0 via uv inside locked sandbox venv',
    fixDiff: '+einops==0.8.0  # added to requirements.lock',
    requiresT3Approval: true,
    packageToInstall: 'einops==0.8.0',
    metricDeltaNote: 'Zero metric deviation after locked wheel installation.',
  },
  {
    id: 'fail_404_data',
    name: 'Dataset URL 404 / No-Network sandbox',
    category: 'missing_data',
    signature: 'FileNotFoundError: wikitext-103-raw-v1.zip (network blocked)',
    errorLog: [
      '  File "data.py", line 19, in load_corpus',
      '    urllib.request.urlopen("https://s3.example/wt103.zip")',
      'FileNotFoundError: wikitext-103-raw-v1.zip (sandbox network blocked) [INJECTED FAILURE]',
    ],
    fixSummary: 'Substitute local cached WikiText-103 8k deterministic slice & flag deviation',
    fixDiff: '-path = fetch_remote("wt103.zip")\n+path = "blob://local/wikitext103_l1_8k.bin" # flagged deviation',
    requiresT3Approval: false,
    metricDeltaNote: 'Using local 8k slice (+0.26 ppl sampling variance vs full 103M split).',
  },
  {
    id: 'fail_shape_drift',
    name: 'Head dim shape mismatch (API drift)',
    category: 'config_api',
    signature: 'RuntimeError: shape [8, 12, 512, 64] invalid for FlashAttn',
    errorLog: [
      '  File "attention.py", line 64, in tiled_fwd',
      '    assert q.shape[1] == seq_len',
      'RuntimeError: expected [B, S, H, D] got [B, H, S, D] [INJECTED FAILURE]',
    ],
    fixSummary: 'Transpose tensor layout (1, 2) before calling block_attention()',
    fixDiff: '-out = block_attention(q, k, v)\n+out = block_attention(q.transpose(1,2), k.transpose(1,2), v.transpose(1,2)).transpose(1,2)',
    requiresT3Approval: true,
    metricDeltaNote: 'Layout normalization verified against naive SDPA (Δ < 1e-4).',
  },
  {
    id: 'fail_numpy2',
    name: 'NumPy 2.0 deprecated np.float_',
    category: 'dependency',
    signature: 'AttributeError: module numpy has no attribute float_',
    errorLog: [
      'AttributeError: np.float_ was removed in NumPy 2.0 [INJECTED FAILURE]',
    ],
    fixSummary: 'Pin numpy==1.26.4 in uv lockfile or rewrite np.float_ -> np.float64',
    fixDiff: '-dtype = np.float_\n+dtype = np.float64',
    requiresT3Approval: false,
    metricDeltaNote: 'Exact float64 parity preserved.',
  },
  {
    id: 'fail_bf16_cpu',
    name: 'Unsupported fp16 matmul on old CPU',
    category: 'gpu_assumption',
    signature: 'RuntimeError: "addmm_impl_cpu_" not implemented for Half',
    errorLog: [
      'RuntimeError: addmm_impl_cpu_ not implemented for Half [INJECTED FAILURE]',
    ],
    fixSummary: 'Cast autocast dtype from float16 to float32 on CPU & log precision change',
    fixDiff: '-dtype = torch.float16\n+dtype = torch.float32 # CPU compatibility deviation',
    requiresT3Approval: false,
    metricDeltaNote: 'Slightly tighter numerical error (fp32 vs fp16).',
  },
  {
    id: 'fail_timeout',
    name: 'Wall-clock quota exceeded (> 180s)',
    category: 'memory_time',
    signature: 'TimeoutError: sandbox run exceeded 180s quota',
    errorLog: [
      'TimeoutError: sandbox wall-clock quota 180s exceeded at epoch 2 [INJECTED FAILURE]',
    ],
    fixSummary: 'Step down epochs 10→3 and enable checkpointing at epoch boundary',
    fixDiff: '-epochs = 10\n+epochs = 3 # L1 budget quota cap',
    requiresT3Approval: false,
    fidelityStepDown: 'L0',
    metricDeltaNote: 'Directional convergence recorded at epoch 3.',
  },
  {
    id: 'fail_seed_key',
    name: 'PyTorch 2.x generator device arg drift',
    category: 'config_api',
    signature: 'TypeError: manual_seed_all() unexpected CUDA call',
    errorLog: [
      'TypeError: torch.cuda.manual_seed_all() failed without GPU driver [INJECTED FAILURE]',
    ],
    fixSummary: 'Guard seed call behind torch.cuda.is_available() and set torch.manual_seed',
    fixDiff: '-torch.cuda.manual_seed_all(seed)\n+torch.manual_seed(seed)',
    requiresT3Approval: false,
    metricDeltaNote: 'Deterministic CPU seed restored.',
  },
  {
    id: 'fail_flash_wheel',
    name: 'flash-attn CUDA wheel build fail',
    category: 'dependency',
    signature: 'BuildError: nvcc not found while building flash-attn',
    errorLog: [
      'BuildError: nvcc not found; flash-attn wheel requires CUDA toolkit [INJECTED FAILURE]',
    ],
    fixSummary: 'Swap compiled flash_attn import for pure-PyTorch online softmax reference',
    fixDiff: '-from flash_attn import flash_attn_func\n+from ref_tiled import tiled_softmax_cpu as flash_attn_func',
    requiresT3Approval: false,
    metricDeltaNote: 'Exact math; wall-clock speed slower than CUDA kernel.',
  },
];

export interface DemoScriptStep {
  id: string;
  time: string;
  title: string;
  talkingPoint: string;
  whatHappened: string;
  actionLabel: string;
  actionId:
    | 'show_tabs'
    | 'ingest_paper'
    | 'accept_ghosts'
    | 'run_self_heal'
    | 'what_if_lr'
    | 'phone_approve'
    | 'replay_export'
    | 'show_comparison';
}

export const FIVE_MIN_DEMO_STEPS: DemoScriptStep[] = [
  {
    id: 's0',
    time: 'Step 1',
    title: 'See the problem: 40 messy tabs → 1 map',
    talkingPoint:
      'Do this: Click below to preview how messy 40 research tabs look, then collapse them into this organized workspace (or skip to Step 2).',
    whatHappened:
      'Previewed the 40-tab chaos overlay. Collapse it to return to your clean research map, then move to Step 2.',
    actionLabel: 'Preview 40 Messy Tabs',
    actionId: 'show_tabs',
  },
  {
    id: 's1',
    time: 'Step 2',
    title: 'Add a new paper & watch it auto-organize',
    talkingPoint:
      'Do this: Click "Add Paper" below. What happens: A new GQA paper card appears on the canvas, gets embedded locally, clusters itself, and suggests dashed AI links.',
    whatHappened:
      'Added the GQA paper with a capture breadcrumb! Notice the camera flew to it and dashed AI link suggestions appeared.',
    actionLabel: 'Add Paper (GQA)',
    actionId: 'ingest_paper',
  },
  {
    id: 's2',
    time: 'Step 3',
    title: 'Accept 2 dashed AI link suggestions',
    talkingPoint:
      'Do this: Click "Accept 2 Links" (or click ✓ on any dashed line). What happens: Unverified dashed guesses turn solid and train the link scorer.',
    whatHappened:
      'Turned 2 dashed ghost links into solid verified connections and updated the link scorer weights!',
    actionLabel: 'Accept 2 Dashed Links',
    actionId: 'accept_ghosts',
  },
  {
    id: 's3',
    time: 'Step 4',
    title: 'Run code on CPU — watch it crash & self-heal',
    talkingPoint:
      'Do this: Click "Run & Self-Heal". What happens: Look at the right panel — Attempt 1 crashes, Debugger patches it, Attempt 2 passes, and the fix is saved for next time.',
    whatHappened:
      'Started step-by-step CPU execution! Watch the Experiments panel on the right tick through Crash → Fix → Pass → Save.',
    actionLabel: 'Run & Self-Heal',
    actionId: 'run_self_heal',
  },
  {
    id: 's4',
    time: 'Step 5',
    title: 'Test a "What-If" branch (3× learning rate)',
    talkingPoint:
      'Do this: Click "Fork & Test 3× LR". What happens: Creates a safe branch on the bottom timeline, runs 3× LR on CPU, and explains why perplexity changed.',
    whatHappened:
      'Forked zero-copy branch what-if/lr-3x on the bottom timeline and opened the Diff Explainer comparison on the right.',
    actionLabel: 'Fork & Test 3× LR',
    actionId: 'what_if_lr',
  },
  {
    id: 's5',
    time: 'Step 6',
    title: 'Approve a risky package install (Human on the Leash)',
    talkingPoint:
      'Do this: Click "Open Phone Approval". What happens: Agents pause before installing packages. Tap Approve + Confirm (or open the live phone link) to update the canvas live.',
    whatHappened:
      'Opened the Remote Approval view. Approve any pending T3 item with 2nd confirmation to watch the Env Locked node appear live.',
    actionLabel: 'Open Phone Approval',
    actionId: 'phone_approve',
  },
  {
    id: 's6',
    time: 'Step 7',
    title: 'Replay your whole history & export report',
    talkingPoint:
      'Do this: Click "Replay History" to watch the bottom slider rebuild your entire project from event #1, or click Export MD/PDF.',
    whatHappened:
      'Playing back the append-only ledger from event #1 on the bottom timeline scrubber!',
    actionLabel: 'Replay History',
    actionId: 'replay_export',
  },
  {
    id: 's7',
    time: 'Step 8',
    title: 'Inspect what is Real vs. Simulated',
    talkingPoint:
      'Do this: Open the Honesty Report to see which engines run live on your laptop (SQLite, PyMuPDF, PyTorch CPU, WebSocket) vs. seeded/cassette parts.',
    whatHappened:
      'Opened the transparent Real-vs-Simulated & Comparison breakdown.',
    actionLabel: 'Open Honesty Report',
    actionId: 'show_comparison',
  },
];

export const REAL_VS_SIMULATED_TABLE = [
  {
    component: 'Ingest pipeline, local embeddings, Leiden clustering, ghost links',
    status: 'Real',
    badge: 'real',
    detail: '48-dim deterministic CPU embeddings, cosine kNN, pinned-aware label propagation, online logistic weight re-fit.',
  },
  {
    component: 'Event-sourced ledger, time-travel, branches, compensating undo',
    status: 'Real',
    badge: 'real',
    detail: 'Immutable append-only events persisted to localStorage; zero-copy branch pointers; snapshot hash verification.',
  },
  {
    component: 'Hybrid search (BM25 + vector RRF), 3 views, notes, tags, exports',
    status: 'Real',
    badge: 'real',
    detail: 'True BM25 + cosine Reciprocal Rank Fusion with sub-ms timing; MD / BibTeX / JSON-LD / PDF exports with redaction.',
  },
  {
    component: 'Action Gateway (T0–T4 tiers, autonomy dial, kill switch, 2nd confirm)',
    status: 'Real',
    badge: 'real',
    detail: 'Policy engine blocks agent self-escalation and halts all dispatches on Kill Switch; signed token preview.',
  },
  {
    component: 'Paper reproduction (L0–L1 CPU) & self-healing loop',
    status: 'Injected failure',
    badge: 'injected_failure',
    detail: 'Real Fix Library signature-hash lookup, retry cap N=3, and 2nd-run instant pre-heal; execution trace simulated in browser.',
  },
  {
    component: 'Agent fleet breadth (9 guild roles)',
    status: '4 Real / 5 Simulated',
    badge: 'simulated',
    detail: 'Reader, Env Builder, Runner & Debugger drive real state commands; Synthesizer, Claim Extractor, Librarian, Comparator & Critic use cassettes.',
  },
  {
    component: 'Evolution & Thompson Sampling bandit curve',
    status: 'Seeded history + Live',
    badge: 'seeded_history',
    detail: 'Real Marsaglia-Tsang Beta(α,β) sampler & last-agent retirement rail running over 12 seeded prior trials + your live actions.',
  },
  {
    component: 'Colab / Kaggle / Pyodide-WASM compute adapters',
    status: 'Planned (interface only)',
    badge: 'planned',
    detail: 'Shown at L3 Remote fidelity tier behind the hexagonal compute adapter port.',
  },
];

export const COMPARISON_TABLE = [
  { feature: 'Immutable event ledger + time-travel', rg: 'Yes (CQRS)', obsidian: 'No (files)', zotero: 'No', autogpt: 'No' },
  { feature: 'Zero-copy what-if research branches', rg: 'Yes (pointer)', obsidian: 'Manual copy', zotero: 'No', autogpt: 'No' },
  { feature: 'Executable evidence + fidelity badges', rg: 'Yes (L0–L3)', obsidian: 'No', zotero: 'No', autogpt: 'Unlabeled' },
  { feature: 'Self-healing Fix Library across runs', rg: 'Yes (sig hash)', obsidian: 'No', zotero: 'No', autogpt: 'Repeats loops' },
  { feature: 'Action Gateway + T0–T4 + Kill Switch', rg: 'Yes (hard rail)', obsidian: 'N/A', zotero: 'N/A', autogpt: 'Weak / none' },
  { feature: 'Ghost edges (AI never silent fact)', rg: 'Yes + trains w', obsidian: 'No', zotero: 'No', autogpt: 'Overwrites' },
  { feature: 'Bandit routing + genome evolution', rg: 'Yes + rails', obsidian: 'No', zotero: 'No', autogpt: 'Static prompt' },
  { feature: 'Offline CPU cassette fallback', rg: 'Yes (3-tier)', obsidian: 'Local files', zotero: 'Local PDF', autogpt: 'Cloud only' },
];
