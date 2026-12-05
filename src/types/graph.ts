export type NodeType =
  | 'paper'
  | 'page'
  | 'dataset'
  | 'code'
  | 'notebook'
  | 'note'
  | 'question'
  | 'claim'
  | 'experiment'
  | 'run'
  | 'result'
  | 'fix'
  | 'answer';

export type EdgeType =
  | 'cites'
  | 'supports'
  | 'contradicts'
  | 'answers'
  | 'derived_from'
  | 'runs'
  | 'fixes'
  | 'forked_from'
  | 'related';

export type EdgeProvenance = 'human' | 'agent' | 'algorithm';
export type EdgeState = 'ghost' | 'accepted' | 'rejected';

export type ClaimVerdict = 'verified' | 'partial' | 'contradicted' | 'untested';
export type FidelityLevel = 'L0' | 'L1' | 'L2' | 'L3';
export type RunStatus = 'queued' | 'running' | 'failed' | 'succeeded' | 'healed';

export type RiskTier = 'T0' | 'T1' | 'T2' | 'T3' | 'T4';
export type AutonomyLevel = 'observe' | 'suggest' | 'act_with_undo' | 'within_budget';

export type AgentRole =
  | 'reader'
  | 'synthesizer'
  | 'claim_extractor'
  | 'librarian'
  | 'env_builder'
  | 'runner'
  | 'debugger'
  | 'comparator'
  | 'critic';

export type TaskType =
  | 'reading'
  | 'extraction'
  | 'env_build'
  | 'execution'
  | 'debugging'
  | 'verification'
  | 'synthesis';

export type HonestyTag =
  | 'real'
  | 'simulated'
  | 'seeded_history'
  | 'injected_failure'
  | 'cassette'
  | 'planned';

export type ViewMode = 'graph' | 'topic' | 'list';
export type ColorByMode = 'topic' | 'type' | 'verdict' | 'category';

export type EventType =
  | 'NodeAdded'
  | 'NodeUpdated'
  | 'NodeMoved'
  | 'NodeDeleted'
  | 'NodeGrouped'
  | 'NodePinned'
  | 'NoteAdded'
  | 'TagAdded'
  | 'CategoryChanged'
  | 'EdgeSuggested'
  | 'EdgeAccepted'
  | 'EdgeRejected'
  | 'EdgeEdited'
  | 'TopicsRecomputed'
  | 'IntentProposed'
  | 'IntentApproved'
  | 'IntentRejected'
  | 'IntentRedirected'
  | 'IntentExecuted'
  | 'AgentPaused'
  | 'AgentResumed'
  | 'AutonomyChanged'
  | 'KillSwitch'
  | 'ExperimentCreated'
  | 'RunStarted'
  | 'RunFailed'
  | 'RunSucceeded'
  | 'FixApplied'
  | 'FixPatternSaved'
  | 'ResultComparedToPaper'
  | 'AgentRewarded'
  | 'GenomeCreated'
  | 'GenomePromoted'
  | 'GenomeMerged'
  | 'GenomeRetired'
  | 'BranchForked'
  | 'WorkspaceShared'
  | 'ExportGenerated'
  | 'LinkWeightsUpdated';

export interface LedgerEvent<T = Record<string, unknown>> {
  seq: number;
  ws: string;
  branch: string;
  actor: string; // human:<id> | agent:<role>@v<n> | system
  type: EventType;
  payload: T;
  causation: number | null;
  intent: string | null;
  ts: string;
  version: number;
  commandId?: string;
  compensatesSeq?: number;
}

export interface LinkFeatures {
  semantic: number;
  citation: number;
  llm: number;
  cooccurrence: number;
}

export interface LinkWeights {
  semantic: number;
  citation: number;
  llm: number;
  cooccurrence: number;
  bias: number;
  updates: number;
}

export interface ResearchNode {
  id: string;
  ws: string;
  type: NodeType;
  title: string;
  url?: string;
  summary: string;
  x: number;
  y: number;
  topicId: string;
  tags: string[];
  category?: string;
  status: 'stub' | 'enriched' | 'verified' | 'archived';
  pinned?: boolean;
  deleted?: boolean;
  contentHash: string;
  embedding: number[];
  createdSeq: number;
  createdBy: string;
  untrusted?: boolean; // fetched external content tagged UNTRUSTED
  honesty?: HonestyTag;
  breadcrumb?: string; // "opened from X while working on question Q"
  notes: Array<{
    id: string;
    text: string;
    author: string;
    ts: string;
    private?: boolean;
    seq: number;
  }>;
  meta: {
    authors?: string;
    year?: number;
    venue?: string;
    arxivId?: string;
    citationCount?: number;
    expectedMetric?: string;
    verdict?: ClaimVerdict;
    confidence?: number;
    sourceSpan?: string;
    criticStatus?: 'passed' | 'flagged' | 'pending';
    criticNote?: string;
    // Experiment / Run metadata
    experimentId?: string;
    claimId?: string;
    runId?: string;
    fidelity?: FidelityLevel;
    envLockHash?: string;
    runStatus?: RunStatus;
    attempt?: number;
    healedCount?: number;
    fixPatternId?: string;
    errorSignature?: string;
    fixDiff?: string;
    durationSec?: number;
    costUsd?: number;
    metrics?: Record<string, number | string>;
    paperMetrics?: Record<string, number | string>;
    config?: Record<string, number | string | boolean>;
    configDiff?: Record<string, { from: unknown; to: unknown }>;
    logs?: string[];
    gapExplanation?: string;
    ablationAttribution?: Array<{ key: string; delta: string; sharePct: number }>;
    datasetRows?: string;
    language?: string;
  };
}

export interface ResearchEdge {
  id: string;
  ws: string;
  src: string;
  dst: string;
  type: EdgeType;
  confidence: number;
  provenance: EdgeProvenance;
  state: EdgeState;
  rationale: string;
  features?: LinkFeatures;
  createdSeq: number;
  decidedSeq?: number;
  decidedBy?: string;
}

export interface TopicCluster {
  id: string;
  label: string;
  color: string;
  tint: string;
  border: string;
  description: string;
  namedBy: string;
  purityEstimate?: number;
}

export interface GatewayIntent {
  id: string;
  ws: string;
  agentId: string;
  agentRole: AgentRole;
  action: string;
  title: string;
  why: string;
  evidence: string;
  tier: RiskTier;
  costEstimate: string;
  preview: string;
  commandType: string;
  commandPayload: Record<string, unknown>;
  state: 'pending' | 'approved' | 'rejected' | 'redirected' | 'executed';
  redirectInstruction?: string;
  requiresSecondConfirm: boolean;
  createdSeq: number;
  resolvedSeq?: number;
  resolvedBy?: string;
  approvedVia?: 'web' | 'telegram' | 'pwa_phone' | 'auto_policy';
  ts: string;
  signedToken?: string;
  tokenExpiresAt?: string;
}

export interface AgentGenome {
  id: string; // e.g. agent:debugger@v3
  role: AgentRole;
  displayName: string;
  version: number;
  promptVersion: string;
  promptSummary: string;
  toolAllowlist: string[];
  modelTier: 'small-local' | 'medium-free' | 'cassette';
  budget: {
    tokensUsed: number;
    tokensMax: number;
    minutesUsed: number;
    minutesMax: number;
    usdUsed: number;
    usdMax: number;
  };
  autonomyLevel: AutonomyLevel;
  defaultAutonomy: AutonomyLevel;
  lineage: string[]; // parent genome ids
  lineageOp?: 'init' | 'refine' | 'merge' | 'spawn';
  status: 'candidate' | 'active' | 'retired';
  paused: boolean;
  currentStep: string;
  currentWhy: string;
  confidence: number;
  elapsedSec: number;
  rewardHistory: number[];
  honesty: HonestyTag;
  supportedTasks: TaskType[];
  readOnly?: boolean;
}

export interface BanditPosterior {
  agentId: string;
  taskType: TaskType;
  alpha: number;
  beta: number;
  trials: number;
  seeded: boolean;
}

export interface FixPattern {
  id: string;
  signature: string;
  signatureHash: string;
  category: 'dependency' | 'gpu_assumption' | 'memory_time' | 'missing_data' | 'config_api';
  fixDiff: string;
  summary: string;
  preconditions: string[];
  successCount: number;
  failureCount: number;
  lastUsedSeq: number;
  lastUsedTs: string;
  requiresApproval: boolean;
}

export interface BranchPointer {
  ws: string;
  name: string;
  parentBranch: string | null;
  forkedFromSeq: number;
  createdTs: string;
  description?: string;
  color: string;
}

export interface ShareLink {
  id: string;
  ws: string;
  role: 'view' | 'comment' | 'edit';
  url: string;
  createdTs: string;
  expiresTs: string;
  revoked: boolean;
  redactPrivateNotes: boolean;
}

export interface WorkspaceMeta {
  id: string;
  name: string;
  description: string;
  createdTs: string;
  defaultBranch: string;
  questionFocus: string;
}

export interface SnapshotRecord {
  ws: string;
  branch: string;
  seq: number;
  nodeCount: number;
  edgeCount: number;
  stateHash: string;
  ts: string;
}

export interface RewardCurvePoint {
  step: number;
  banditReward: number;
  randomReward: number;
  source: 'seeded' | 'live';
  label: string;
}

export interface ProjectedState {
  ws: string;
  branch: string;
  seq: number;
  maxSeq: number;
  nodes: Record<string, ResearchNode>;
  edges: Record<string, ResearchEdge>;
  rejectedPairs: Record<string, boolean>; // canonical "a::b" -> true
  topics: Record<string, TopicCluster>;
  customCategories: Array<{ id: string; label: string; color: string }>;
  intents: Record<string, GatewayIntent>;
  agents: Record<string, AgentGenome>;
  bandits: Record<string, BanditPosterior>; // `${agentId}::${taskType}`
  fixPatterns: Record<string, FixPattern>;
  linkWeights: LinkWeights;
  killSwitchActive: boolean;
  branches: BranchPointer[];
  shareLinks: ShareLink[];
  rewardCurve: RewardCurvePoint[];
  lastExportTs?: string;
}

export interface InjectedFailureSpec {
  id: string;
  name: string;
  category: FixPattern['category'];
  signature: string;
  errorLog: string[];
  fixSummary: string;
  fixDiff: string;
  requiresT3Approval: boolean;
  packageToInstall?: string;
  fidelityStepDown?: FidelityLevel;
  metricDeltaNote: string;
}

export type LLMMode = 'auto_chain' | 'ollama_local' | 'cassette_replay';

export interface LLMCallRecord {
  id: string;
  ts: string;
  task: string;
  contentHash: string;
  providerUsed: 'cloud_free' | 'ollama_local' | 'cassette' | 'semantic_cache';
  fallbackReason?: string;
  latencyMs: number;
  cloudExposed: boolean;
  confidence: number;
  untrustedInputTagged: boolean;
}

export interface SearchHit {
  node: ResearchNode;
  rrfScore: number;
  bm25Score: number;
  bm25Rank: number | null;
  vecScore: number;
  vecRank: number | null;
  matchedIn: string[];
  snippet: string;
}
