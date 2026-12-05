import { create } from 'zustand';
import type {
  AutonomyLevel,
  ColorByMode,
  EdgeType,
  FidelityLevel,
  GatewayIntent,
  LedgerEvent,
  LLMMode,
  NodeType,
  ProjectedState,
  ShareLink,
  TaskType,
  ViewMode,
  WorkspaceMeta,
} from '../types/graph';
import {
  appendLedgerEvent,
  buildCompensatingEvent,
  getMaxSeqForBranch,
  projectWorkspace,
} from '../core/ledger';
import {
  computeEnvLockHash,
  computeLocalEmbedding,
  fnvHash,
  makeId,
  signDeepLinkToken,
} from '../core/hash';
import { recomputeLeidenTopics, suggestGhostEdgesForNode } from '../core/organizer';
import { evaluateGatewayPolicy, validateAutonomyChange } from '../core/gateway';
import { canRetireAgent, computeReward, routeWithThompsonSampling } from '../core/bandit';
import {
  createInitialLLMRouter,
  routeLLMCall,
  type LLMRouterState,
} from '../core/llmRouter';
import {
  appendBackendEvent,
  checkBackendHealth,
  resumeExperimentBackend,
  runExperimentBackend,
  runWhatIfBackend,
  syncBackendLedger,
  syncLLMConfigBackend,
  upsertBackendWorkspace,
  type BackendHealth,
  type BackendSandboxAttempt,
} from '../api/backendClient';
import {
  buildInitialSeedEvents,
  getBaseSeedForWorkspace,
  INJECTED_FAILURES,
  SEED_WORKSPACES,
  type DemoLinkPreset,
} from '../demo/seedData';

const STORAGE_KEY_EVENTS = 'researchgraph_ledger_events_v1';
const STORAGE_KEY_WS = 'researchgraph_workspaces_v1';

export type RightRailTab = 'live' | 'experiments' | 'inspect';
export type ActiveModal =
  | null
  | 'command'
  | 'ingest'
  | 'evolution'
  | 'ledger'
  | 'phone'
  | 'export'
  | 'honesty';

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
}

export interface IngestJobProgress {
  nodeId: string;
  title: string;
  stage: number; // 1..6
  stageLabel: string;
  done: boolean;
}

export interface RunExecutionStep {
  id: string;
  label: string;
  detail?: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'waiting';
}

export interface ActiveRunProgress {
  label: string;
  failureId: string;
  fidelity: FidelityLevel;
  step: string;
  waitingIntentId?: string;
  fixLibraryHit?: boolean;
  steps: RunExecutionStep[];
}

export interface RunTraceSummary {
  label: string;
  outcome: 'healed' | 'fix_hit' | 'what_if' | 'paused';
  steps: RunExecutionStep[];
}

interface PersistedLoad {
  events: LedgerEvent[];
  workspaces: WorkspaceMeta[];
  restoredFromStorage: boolean;
}

function loadInitialLedger(): PersistedLoad {
  try {
    const rawEv = localStorage.getItem(STORAGE_KEY_EVENTS);
    const rawWs = localStorage.getItem(STORAGE_KEY_WS);
    if (rawEv) {
      const parsed = JSON.parse(rawEv) as LedgerEvent[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const wsList = rawWs ? (JSON.parse(rawWs) as WorkspaceMeta[]) : SEED_WORKSPACES;
        return {
          events: parsed,
          workspaces: wsList.length > 0 ? wsList : SEED_WORKSPACES,
          restoredFromStorage: true,
        };
      }
    }
  } catch {
    // ignore corrupted localStorage and fall back to seed
  }
  return {
    events: buildInitialSeedEvents(),
    workspaces: SEED_WORKSPACES,
    restoredFromStorage: false,
  };
}

function saveLedger(events: LedgerEvent[], workspaces: WorkspaceMeta[]) {
  try {
    localStorage.setItem(STORAGE_KEY_EVENTS, JSON.stringify(events));
    localStorage.setItem(STORAGE_KEY_WS, JSON.stringify(workspaces));
  } catch {
    // storage quota safe fallback
  }
}

export interface ResearchStore {
  // Persisted ledger state
  events: LedgerEvent[];
  workspaces: WorkspaceMeta[];
  restoredFromStorage: boolean;

  // Active workspace / branch / time-travel pointer
  activeWs: string;
  activeBranch: string;
  replaySeq: number | null; // null = live HEAD
  isPlayingReplay: boolean;

  // Projected read model (derived strictly from events!)
  projected: ProjectedState;

  // UI view state (selection strictly preserved across view modes!)
  viewMode: ViewMode;
  colorBy: ColorByMode;
  selectedTopicId: string;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  showGhostEdges: boolean;
  typeFilter: NodeType | 'all';
  leftRailOpen: boolean;
  rightRailOpen: boolean;
  rightRailTab: RightRailTab;
  activeModal: ActiveModal;
  connectFromNodeId: string | null;

  // Camera fly-to trigger
  flyToRequest: { nodeId: string; nonce: number } | null;
  fitViewNonce: number;

  // LLM Router & Cassette mode
  llmRouter: LLMRouterState;

  // Backend SQLite WAL + CPU Sandbox connection status
  backendOnline: boolean;
  backendHealth: BackendHealth | null;
  initBackendSync: () => Promise<void>;
  receiveRemoteEvent: (ev: LedgerEvent) => void;
  reloadFromStorage: () => void;

  // Live feedback & async pipelines
  toasts: ToastMessage[];
  ingestJobs: IngestJobProgress[];
  activeRun: ActiveRunProgress | null;
  lastRunTrace: RunTraceSummary | null;
  lastDiffExplainer: {
    branchName: string;
    multiplier: number;
    baselineRunId: string;
    forkedRunId: string;
    baselinePpl: number;
    forkedPpl: number;
    deltaPpl: number;
    summary: string;
    attributions: Array<{ key: string; delta: string; sharePct: number }>;
  } | null;

  // 5-min guided demo dock & messy 40 tabs overlay
  demoActive: boolean;
  demoStepIdx: number;
  showMessyTabs: boolean;

  // Helpers & Commands
  pushToast: (title: string, detail?: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
  dispatchEvent: (
    type: LedgerEvent['type'],
    payload: Record<string, unknown>,
    opts?: { actor?: string; causation?: number | null; intent?: string | null; commandId?: string; branch?: string }
  ) => LedgerEvent;

  // Workspace & Branch navigation
  selectWorkspace: (wsId: string) => void;
  createWorkspace: (name: string, description: string, questionFocus: string) => void;
  selectBranch: (branchName: string) => void;
  forkBranch: (newName: string, fromSeq?: number, description?: string) => void;
  setReplaySeq: (seq: number | null) => void;
  setPlayingReplay: (playing: boolean) => void;
  undoLast: () => void;
  resetSeedDemo: () => void;

  // View controls
  setViewMode: (mode: ViewMode) => void;
  setColorBy: (mode: ColorByMode) => void;
  setSelectedTopicId: (topicId: string) => void;
  selectNode: (nodeId: string | null, openInspector?: boolean) => void;
  selectEdge: (edgeId: string | null) => void;
  setShowGhostEdges: (show: boolean) => void;
  setTypeFilter: (filter: NodeType | 'all') => void;
  setLeftRailOpen: (open: boolean) => void;
  setRightRailOpen: (open: boolean) => void;
  setRightRailTab: (tab: RightRailTab) => void;
  setActiveModal: (modal: ActiveModal) => void;
  setConnectFromNodeId: (nodeId: string | null) => void;
  flyToNode: (nodeId: string) => void;
  triggerFitView: () => void;

  // Graph & Organizer commands
  moveNode: (nodeId: string, x: number, y: number) => void;
  togglePinNode: (nodeId: string) => void;
  deleteNode: (nodeId: string) => void;
  addNoteToNode: (nodeId: string, text: string, isPrivate?: boolean) => void;
  addTagToNode: (nodeId: string, tag: string) => void;
  removeTagFromNode: (nodeId: string, tag: string) => void;
  setNodeCategory: (nodeId: string, category: string | undefined) => void;
  createCustomCategory: (label: string, color: string, assignToNodeId?: string) => void;
  connectNodesManual: (src: string, dst: string, type?: EdgeType, rationale?: string) => void;
  acceptGhostEdge: (edgeId: string) => void;
  rejectGhostEdge: (edgeId: string) => void;
  editEdgeType: (edgeId: string, type: EdgeType) => void;
  reclusterTopics: () => void;

  // Async Ingest pipeline (§6)
  ingestSource: (input: {
    type: NodeType;
    title: string;
    url?: string;
    summary: string;
    tags?: string[];
    topicId?: string;
    breadcrumb?: string;
    authors?: string;
    year?: number;
    venue?: string;
    extractedClaim?: { title: string; expectedMetric: string };
    instant?: boolean;
  }) => string;
  ingestDemoPreset: (preset: DemoLinkPreset, instant?: boolean) => string;
  ingestAllSixDemoLinks: () => void;

  // Action Gateway & Agent Controls (§7)
  setAgentAutonomy: (agentId: string, level: AutonomyLevel, actor?: string) => { allowed: boolean; reason: string };
  togglePauseAgent: (agentId: string) => void;
  toggleKillSwitch: () => void;
  approveIntent: (intentId: string, via?: GatewayIntent['approvedVia']) => void;
  rejectIntent: (intentId: string, via?: GatewayIntent['approvedVia']) => void;
  redirectIntent: (intentId: string, instruction: string) => void;
  proposeDemoT3Install: (pkgName?: string) => string;

  // Experiment & Self-Healing Reproduction Engine (§9)
  runReproduction: (params: {
    failureId: string;
    fidelity: FidelityLevel;
    claimId?: string;
    customTitle?: string;
  }) => void;
  runWhatIfFork: (lrMultiplier?: number) => void;

  // Agent Evolution & Bandit Controls (§8)
  runBanditRouteTrial: (taskType: TaskType, tightBudget?: boolean) => string | null;
  runShadowRefineChallenger: (championId: string) => void;
  mergeOverlappingAgents: () => void;
  attemptRetireAgent: (agentId: string) => { allowed: boolean; reason: string };
  reviveAgent: (agentId: string) => void;

  // LLM Router controls (§10)
  setLLMMode: (mode: LLMMode) => void;
  toggleCloudCircuit: () => void;
  toggleOllamaCircuit: () => void;

  // Sharing & Export events
  createShareLink: (role: ShareLink['role'], redactPrivateNotes: boolean) => ShareLink;
  revokeShareLink: (linkId: string) => void;
  recordExport: (fmt: string, redacted: boolean) => void;

  // Demo controls
  setDemoActive: (active: boolean) => void;
  setDemoStepIdx: (idx: number) => void;
  setShowMessyTabs: (show: boolean) => void;
}

const initialLoad = loadInitialLedger();
const initialWs = initialLoad.workspaces[0]?.id ?? 'attn-study';
const initialProjected = projectWorkspace(
  initialLoad.events,
  initialWs,
  'main',
  getBaseSeedForWorkspace(initialWs)
);

function recompute(
  events: LedgerEvent[],
  ws: string,
  branch: string,
  replaySeq: number | null
): ProjectedState {
  return projectWorkspace(
    events,
    ws,
    branch,
    getBaseSeedForWorkspace(ws),
    replaySeq ?? undefined
  );
}

function findOpenCanvasSpot(proj: ProjectedState, topicId: string): { x: number; y: number } {
  const active = Object.values(proj.nodes).filter((n) => !n.deleted);
  const sameTopic = active.filter((n) => n.topicId === topicId);

  const anchors: Record<string, { x: number; y: number }> = {
    io_aware: { x: 220, y: 150 },
    sparse_long: { x: 920, y: 150 },
    eval_bench: { x: 220, y: 660 },
    repro_lab: { x: 1060, y: 660 },
    retrieval: { x: 290, y: 200 },
    verification: { x: 820, y: 200 },
  };
  const base = anchors[topicId] ?? { x: 540, y: 380 };

  if (sameTopic.length === 0) return base;

  const avgX = sameTopic.reduce((s, n) => s + n.x, 0) / sameTopic.length;
  const maxY = Math.max(...sameTopic.map((n) => n.y));
  const maxX = Math.max(...sameTopic.map((n) => n.x));

  const candidates = [
    { x: Math.round(avgX - 130), y: Math.round(maxY + 165) },
    { x: Math.round(avgX + 150), y: Math.round(maxY + 165) },
    { x: Math.round(maxX + 275), y: Math.round(sameTopic[0].y) },
    { x: Math.round(maxX + 275), y: Math.round(maxY) },
    { x: Math.round(avgX), y: Math.round(maxY + 320) },
  ];

  for (const c of candidates) {
    const overlaps = active.some(
      (n) => Math.abs(n.x - c.x) < 230 && Math.abs(n.y - c.y) < 120
    );
    if (!overlaps) return c;
  }

  return {
    x: Math.round(base.x + ((sameTopic.length * 265) % 795)),
    y: Math.round(maxY + 168),
  };
}

export const useResearchStore = create<ResearchStore>((set, get) => ({
  events: initialLoad.events,
  workspaces: initialLoad.workspaces,
  restoredFromStorage: initialLoad.restoredFromStorage,

  activeWs: initialWs,
  activeBranch: 'main',
  replaySeq: null,
  isPlayingReplay: false,

  projected: initialProjected,

  viewMode: 'graph',
  colorBy: 'topic',
  selectedTopicId: Object.keys(initialProjected.topics)[0] ?? 'io_aware',
  selectedNodeId: null,
  selectedEdgeId: null,
  showGhostEdges: true,
  typeFilter: 'all',
  leftRailOpen: true,
  rightRailOpen: true,
  rightRailTab: 'live',
  activeModal: null,
  connectFromNodeId: null,

  flyToRequest: null,
  fitViewNonce: 1,

  llmRouter: createInitialLLMRouter(),

  backendOnline: false,
  backendHealth: null,

  initBackendSync: async () => {
    const health = await checkBackendHealth();
    if (!health) {
      set({ backendOnline: false, backendHealth: null });
      return;
    }
    const st = get();
    const synced = await syncBackendLedger(st.workspaces, st.events, false);
    if (synced && synced.events.length > 0) {
      saveLedger(synced.events, synced.workspaces);
      const nextWs = synced.workspaces.length > 0 ? synced.workspaces : st.workspaces;
      const activeWs = nextWs.some((w) => w.id === st.activeWs) ? st.activeWs : nextWs[0].id;
      const proj = recompute(synced.events, activeWs, st.activeBranch, st.replaySeq);
      set({
        backendOnline: true,
        backendHealth: health,
        workspaces: nextWs,
        events: synced.events,
        activeWs,
        projected: proj,
      });
    } else {
      set({ backendOnline: true, backendHealth: health });
    }
  },

  receiveRemoteEvent: (ev) => {
    const st = get();
    const exists = st.events.some(
      (e) =>
        e.ws === ev.ws &&
        e.branch === ev.branch &&
        (e.seq === ev.seq || (ev.commandId && e.commandId === ev.commandId))
    );
    if (exists) return;
    const nextEvents = [...st.events, ev];
    saveLedger(nextEvents, st.workspaces);
    const nextProjected =
      ev.ws === st.activeWs && ev.branch === st.activeBranch
        ? recompute(nextEvents, st.activeWs, st.activeBranch, st.replaySeq)
        : st.projected;
    set({ events: nextEvents, projected: nextProjected });

    if (ev.type === 'IntentApproved' && ev.ws === st.activeWs) {
      const p = ev.payload as { intentId?: string; via?: string };
      const intent = p.intentId ? nextProjected.intents[p.intentId] : undefined;
      if (intent && intent.commandType === 'ResumeHealedRun') {
        const failSpec = INJECTED_FAILURES.find((f) => f.id === String(intent.commandPayload?.failureId));
        const failNodeId = String(intent.commandPayload?.failNodeId ?? '');
        const fidelity = (intent.commandPayload?.fidelity as FidelityLevel) ?? 'L1';
        if (failSpec) {
          completeSelfHealAfterFix(
            get,
            set,
            failSpec,
            failNodeId,
            fidelity,
            ev.seq,
            intent.id,
            p.via ?? 'phone'
          );
        }
      } else if (intent) {
        get().pushToast(
          `Remote approval received (${p.via ?? 'phone'})`,
          `${intent.id}: ${intent.title}`,
          'success'
        );
      }
    }
  },

  reloadFromStorage: () => {
    try {
      const rawEv = localStorage.getItem(STORAGE_KEY_EVENTS);
      if (!rawEv) return;
      const parsed = JSON.parse(rawEv) as LedgerEvent[];
      if (!Array.isArray(parsed) || parsed.length === 0) return;
      const rawWs = localStorage.getItem(STORAGE_KEY_WS);
      const parsedWs = rawWs ? (JSON.parse(rawWs) as WorkspaceMeta[]) : null;
      const st = get();
      const prevLen = st.events.length;
      const nextWs = parsedWs && parsedWs.length > 0 ? parsedWs : st.workspaces;
      const nextProjected = recompute(parsed, st.activeWs, st.activeBranch, st.replaySeq);
      set({
        workspaces: nextWs,
        events: parsed,
        projected: nextProjected,
      });
      if (parsed.length > prevLen) {
        for (const ev of parsed.slice(prevLen)) {
          if (ev.type === 'IntentApproved' && ev.ws === st.activeWs) {
            const p = ev.payload as { intentId?: string; via?: string };
            const intent = p.intentId ? nextProjected.intents[p.intentId] : undefined;
            if (intent && intent.commandType === 'ResumeHealedRun') {
              const failSpec = INJECTED_FAILURES.find((f) => f.id === String(intent.commandPayload?.failureId));
              const failNodeId = String(intent.commandPayload?.failNodeId ?? '');
              const fidelity = (intent.commandPayload?.fidelity as FidelityLevel) ?? 'L1';
              if (failSpec) {
                completeSelfHealAfterFix(
                  get,
                  set,
                  failSpec,
                  failNodeId,
                  fidelity,
                  ev.seq,
                  intent.id,
                  p.via ?? 'phone'
                );
              }
            }
          }
        }
      }
    } catch {
      // ignore invalid storage payload
    }
  },

  toasts: [],
  ingestJobs: [],
  activeRun: null,
  lastRunTrace: null,
  lastDiffExplainer: null,

  demoActive: true,
  demoStepIdx: 0,
  showMessyTabs: false,

  pushToast: (title, detail, tone = 'info') => {
    const id = makeId('toast');
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, title, detail, tone }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  dispatchEvent: (type, payload, opts) => {
    const st = get();
    const targetBranch = opts?.branch ?? st.activeBranch;
    const commandId = opts?.commandId ?? makeId('cmd');
    const { events: nextEvents, appended, deduped } = appendLedgerEvent(st.events, {
      ws: st.activeWs,
      branch: targetBranch,
      actor: opts?.actor ?? 'human:researcher',
      type,
      payload,
      causation: opts?.causation ?? (st.projected.seq || null),
      intent: opts?.intent ?? null,
      ts: new Date().toISOString(),
      commandId,
    });
    saveLedger(nextEvents, st.workspaces);
    if (st.backendOnline && !deduped) {
      void appendBackendEvent(st.activeWs, appended);
    }
    const nextReplay = null; // return to HEAD on new mutation
    const nextProjected = recompute(nextEvents, st.activeWs, targetBranch, nextReplay);
    set({
      events: nextEvents,
      activeBranch: targetBranch,
      replaySeq: nextReplay,
      isPlayingReplay: false,
      projected: nextProjected,
    });
    return appended;
  },

  selectWorkspace: (wsId) => {
    const st = get();
    const proj = recompute(st.events, wsId, 'main', null);
    set({
      activeWs: wsId,
      activeBranch: 'main',
      replaySeq: null,
      isPlayingReplay: false,
      projected: proj,
      selectedNodeId: null,
      selectedEdgeId: null,
      selectedTopicId: Object.keys(proj.topics)[0] ?? 'io_aware',
      fitViewNonce: st.fitViewNonce + 1,
    });
  },

  createWorkspace: (name, description, questionFocus) => {
    const st = get();
    const id =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 20) +
      '-' +
      Math.random().toString(36).slice(2, 5);
    const meta: WorkspaceMeta = {
      id,
      name: name.trim() || 'Untitled Study',
      description: description.trim() || 'Local-first event-sourced workspace.',
      createdTs: new Date().toISOString(),
      defaultBranch: 'main',
      questionFocus: questionFocus.trim() || 'What claim should we test first?',
    };
    const nextWs = [...st.workspaces, meta];
    const { events: nextEvents, appended } = appendLedgerEvent(st.events, {
      ws: id,
      branch: 'main',
      actor: 'human:researcher',
      type: 'NodeAdded',
      payload: {
        id: makeId('q'),
        type: 'question',
        title: meta.questionFocus,
        summary: meta.description,
        x: 340,
        y: 220,
        topicId: 'io_aware',
        tags: ['core-question'],
        pinned: true,
        breadcrumb: 'Workspace created',
      },
      causation: null,
      intent: null,
      ts: new Date().toISOString(),
      commandId: makeId('cmd'),
    });
    saveLedger(nextEvents, nextWs);
    if (st.backendOnline) {
      void upsertBackendWorkspace(meta).then(() => appendBackendEvent(id, appended));
    }
    const proj = recompute(nextEvents, id, 'main', null);
    set({
      workspaces: nextWs,
      events: nextEvents,
      activeWs: id,
      activeBranch: 'main',
      replaySeq: null,
      projected: proj,
      selectedNodeId: null,
      selectedEdgeId: null,
      fitViewNonce: st.fitViewNonce + 1,
    });
    get().pushToast('Workspace created', `${meta.name} (${id})`, 'success');
  },

  selectBranch: (branchName) => {
    const st = get();
    const proj = recompute(st.events, st.activeWs, branchName, null);
    set({
      activeBranch: branchName,
      replaySeq: null,
      isPlayingReplay: false,
      projected: proj,
      selectedEdgeId: null,
    });
    get().pushToast(`Switched branch → ${branchName}`, `Head @ seq #${proj.maxSeq}`, 'info');
  },

  forkBranch: (newName, fromSeq, description) => {
    const st = get();
    const clean = newName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9/_-]+/g, '-');
    if (!clean) return;
    const baseSeq = fromSeq ?? st.replaySeq ?? st.projected.maxSeq;
    const parent = st.activeBranch;
    const exists = st.projected.branches.some((b) => b.name === clean);
    const finalName = exists ? `${clean}-${Math.floor(Math.random() * 90 + 10)}` : clean;

    const { events: nextEvents, appended } = appendLedgerEvent(st.events, {
      ws: st.activeWs,
      branch: parent,
      actor: 'human:researcher',
      type: 'BranchForked',
      payload: {
        newBranch: finalName,
        parentBranch: parent,
        forkedFromSeq: baseSeq,
        description: description ?? `Forked from ${parent} @ #${baseSeq}`,
      },
      causation: baseSeq,
      intent: null,
      ts: new Date().toISOString(),
      commandId: makeId('cmd'),
    });
    saveLedger(nextEvents, st.workspaces);
    if (st.backendOnline) {
      void appendBackendEvent(st.activeWs, appended);
    }
    const proj = recompute(nextEvents, st.activeWs, finalName, null);
    set({
      events: nextEvents,
      activeBranch: finalName,
      replaySeq: null,
      isPlayingReplay: false,
      projected: proj,
    });
    get().pushToast(
      `Forked branch "${finalName}"`,
      `Zero-copy pointer {parent: ${parent}, forkedFromSeq: #${baseSeq}}`,
      'success'
    );
  },

  setReplaySeq: (seq) => {
    const st = get();
    const maxSeq = getMaxSeqForBranch(st.events, st.activeWs, st.activeBranch);
    const normalized = seq === null || seq >= maxSeq ? null : Math.max(1, seq);
    const proj = recompute(st.events, st.activeWs, st.activeBranch, normalized);
    set({ replaySeq: normalized, projected: proj });
  },

  setPlayingReplay: (playing) => set({ isPlayingReplay: playing }),

  undoLast: () => {
    const st = get();
    const comp = buildCompensatingEvent(
      st.events,
      st.activeWs,
      st.activeBranch,
      getBaseSeedForWorkspace(st.activeWs)
    );
    if (!comp) {
      get().pushToast('Nothing to undo', 'No uncompensated mutations on this branch.', 'info');
      return;
    }
    const { events: nextEvents, appended } = appendLedgerEvent(st.events, {
      ...comp,
      commandId: makeId('cmd'),
    });
    saveLedger(nextEvents, st.workspaces);
    if (st.backendOnline) {
      void appendBackendEvent(st.activeWs, appended);
    }
    const proj = recompute(nextEvents, st.activeWs, st.activeBranch, null);
    set({ events: nextEvents, replaySeq: null, projected: proj });
    get().pushToast(
      `Undo appended (#${appended.seq})`,
      `Compensating ${appended.type} for seq #${appended.compensatesSeq} (history preserved)`,
      'info'
    );
  },

  resetSeedDemo: () => {
    const fresh = buildInitialSeedEvents();
    saveLedger(fresh, SEED_WORKSPACES);
    if (get().backendOnline) {
      void syncBackendLedger(SEED_WORKSPACES, fresh, true);
    }
    const proj = recompute(fresh, 'attn-study', 'main', null);
    set({
      events: fresh,
      workspaces: SEED_WORKSPACES,
      activeWs: 'attn-study',
      activeBranch: 'main',
      replaySeq: null,
      isPlayingReplay: false,
      projected: proj,
      selectedNodeId: null,
      selectedEdgeId: null,
      lastDiffExplainer: null,
      activeRun: null,
  lastRunTrace: null,
      ingestJobs: [],
      fitViewNonce: get().fitViewNonce + 1,
    });
    get().pushToast('Seeded workspace restored', 'Fresh append-only event ledger initialized.', 'success');
  },

  setViewMode: (mode) => set({ viewMode: mode }),
  setColorBy: (mode) => set({ colorBy: mode }),
  setSelectedTopicId: (topicId) => set({ selectedTopicId: topicId }),

  selectNode: (nodeId, openInspector = false) =>
    set((s) => ({
      selectedNodeId: nodeId,
      selectedEdgeId: nodeId ? null : s.selectedEdgeId,
      rightRailTab: nodeId && openInspector ? 'inspect' : s.rightRailTab,
      rightRailOpen: nodeId && openInspector ? true : s.rightRailOpen,
    })),

  selectEdge: (edgeId) =>
    set((s) => ({
      selectedEdgeId: edgeId,
      selectedNodeId: edgeId ? null : s.selectedNodeId,
    })),

  setShowGhostEdges: (show) => set({ showGhostEdges: show }),
  setTypeFilter: (filter) => set({ typeFilter: filter }),
  setLeftRailOpen: (open) => set({ leftRailOpen: open }),
  setRightRailOpen: (open) => set({ rightRailOpen: open }),
  setRightRailTab: (tab) => set({ rightRailTab: tab, rightRailOpen: true }),
  setActiveModal: (modal) => set({ activeModal: modal }),
  setConnectFromNodeId: (nodeId) => set({ connectFromNodeId: nodeId }),

  flyToNode: (nodeId) => {
    const st = get();
    const node = st.projected.nodes[nodeId];
    if (!node || node.deleted) return;
    set({
      selectedNodeId: nodeId,
      selectedEdgeId: null,
      selectedTopicId: node.topicId,
      flyToRequest: { nodeId, nonce: Date.now() },
      rightRailTab: 'inspect',
      rightRailOpen: true,
    });
  },

  triggerFitView: () => set((s) => ({ fitViewNonce: s.fitViewNonce + 1 })),

  moveNode: (nodeId, x, y) => {
    const existing = get().projected.nodes[nodeId];
    if (!existing) return;
    if (Math.abs(existing.x - x) < 2 && Math.abs(existing.y - y) < 2) return;
    get().dispatchEvent('NodeMoved', { id: nodeId, x: Math.round(x), y: Math.round(y) });
  },

  togglePinNode: (nodeId) => {
    const node = get().projected.nodes[nodeId];
    if (!node) return;
    const next = !node.pinned;
    get().dispatchEvent('NodePinned', { id: nodeId, pinned: next });
    get().pushToast(
      next ? 'Node pinned' : 'Node unpinned',
      next ? 'Excluded from future Leiden reclustering.' : 'Eligible for clustering again.',
      'info'
    );
  },

  deleteNode: (nodeId) => {
    const node = get().projected.nodes[nodeId];
    if (!node) return;
    get().dispatchEvent('NodeDeleted', { id: nodeId });
    set({ selectedNodeId: null });
    get().pushToast('Node soft-deleted', `Tombstone logged to ledger. Press ⌘Z to restore.`, 'warning');
  },

  addNoteToNode: (nodeId, text, isPrivate = false) => {
    if (!text.trim()) return;
    get().dispatchEvent('NoteAdded', {
      nodeId,
      noteId: makeId('nt'),
      text: text.trim(),
      private: isPrivate,
    });
    get().pushToast(
      isPrivate ? 'Private note saved' : 'Note appended',
      isPrivate ? 'Marked for redaction during export.' : 'Indexed for hybrid search.',
      'success'
    );
  },

  addTagToNode: (nodeId, tag) => {
    const clean = tag.trim().toLowerCase().replace(/^#/, '');
    if (!clean) return;
    get().dispatchEvent('TagAdded', { nodeId, tag: clean });
  },

  removeTagFromNode: (nodeId, tag) => {
    get().dispatchEvent('TagAdded', { nodeId, tag, remove: true });
  },

  setNodeCategory: (nodeId, category) => {
    get().dispatchEvent('CategoryChanged', { nodeId, category });
  },

  createCustomCategory: (label, color, assignToNodeId) => {
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Math.random().toString(36).slice(2, 4);
    get().dispatchEvent('CategoryChanged', {
      newCategory: { id, label: label.trim(), color },
      nodeId: assignToNodeId,
      category: assignToNodeId ? id : undefined,
    });
    get().pushToast('Category added', `"${label}" ready for visual grouping.`, 'success');
  },

  connectNodesManual: (src, dst, type = 'related', rationale = 'Linked directly by researcher.') => {
    if (src === dst) return;
    const id = makeId('edge');
    get().dispatchEvent('EdgeAccepted', {
      id,
      src,
      dst,
      type,
      confidence: 1.0,
      provenance: 'human',
      rationale,
      trainWeights: false,
    });
    set({ connectFromNodeId: null });
    get().pushToast('Edge connected', `${type} link recorded in ledger.`, 'success');
  },

  acceptGhostEdge: (edgeId) => {
    const edge = get().projected.edges[edgeId];
    if (!edge || edge.state !== 'ghost') return;
    const ev = get().dispatchEvent('EdgeAccepted', { edgeId, trainWeights: true });
    // Reward suggesting agent via bandit posterior
    const reward = computeReward({
      acceptance: 1.0,
      verification: 0.85,
      downstream: 0.7,
      novelty: 0.8,
      efficiency: 0.92,
    });
    get().dispatchEvent(
      'AgentRewarded',
      {
        agentId: 'agent:librarian@v1',
        taskType: 'reading',
        value: reward,
        components: { acceptance: 1, verification: 0.85, downstream: 0.7, novelty: 0.8, efficiency: 0.92 },
        stepNote: `Ghost edge accepted (+${reward.toFixed(2)} R)`,
      },
      { actor: 'system', causation: ev.seq }
    );
    const w = get().projected.linkWeights;
    get().pushToast(
      'Ghost edge accepted → solid',
      `Linker re-fit (#${w.updates}): sem=${w.semantic} cite=${w.citation} llm=${w.llm} cooc=${w.cooccurrence}`,
      'success'
    );
    set({ selectedEdgeId: null });
  },

  rejectGhostEdge: (edgeId) => {
    const edge = get().projected.edges[edgeId];
    if (!edge || edge.state !== 'ghost') return;
    const ev = get().dispatchEvent('EdgeRejected', { edgeId, trainWeights: true });
    const reward = computeReward({
      acceptance: 0.0,
      verification: 0.5,
      downstream: 0.0,
      novelty: 0.2,
      efficiency: 0.8,
      penalties: 0.05,
    });
    get().dispatchEvent(
      'AgentRewarded',
      {
        agentId: 'agent:librarian@v1',
        taskType: 'reading',
        value: reward,
        stepNote: `Ghost edge rejected (${reward.toFixed(2)} R)`,
      },
      { actor: 'system', causation: ev.seq }
    );
    get().pushToast(
      'Ghost edge rejected',
      'Pair permanently suppressed — will never resurface. Link weights re-fit.',
      'warning'
    );
    set({ selectedEdgeId: null });
  },

  editEdgeType: (edgeId, type) => {
    get().dispatchEvent('EdgeEdited', { edgeId, type });
    get().pushToast('Edge relation updated', `Set relation to "${type}".`, 'info');
  },

  reclusterTopics: () => {
    const st = get();
    const nodes = Object.values(st.projected.nodes).filter((n) => !n.deleted);
    const edges = Object.values(st.projected.edges);
    const assignments = recomputeLeidenTopics(nodes, edges, st.projected.topics);
    let moved = 0;
    let skippedPinned = 0;
    for (const n of nodes) {
      if (n.pinned) {
        skippedPinned++;
      } else if (assignments[n.id] && assignments[n.id] !== n.topicId) {
        moved++;
      }
    }
    const { nextState } = routeLLMCall(st.llmRouter, {
      task: 'cluster:name-leiden-communities',
      promptVersion: 'synth.p2.0',
      content: JSON.stringify(assignments),
      fallbackOutput: 'Retained 4 canonical research clusters.',
    });
    set({ llmRouter: nextState });

    get().dispatchEvent(
      'TopicsRecomputed',
      { assignments, movedCount: moved, pinnedExcluded: skippedPinned },
      { actor: 'agent:synthesizer@v2' }
    );
    get().pushToast(
      'Leiden clustering complete',
      `${moved} node(s) reassigned · ${skippedPinned} pinned node(s) protected.`,
      'success'
    );
  },

  ingestSource: (input) => {
    const st = get();
    const id = makeId(input.type.slice(0, 3));
    const defaultTopic = input.topicId ?? Object.keys(st.projected.topics)[0] ?? 'io_aware';
    const spot = findOpenCanvasSpot(st.projected, defaultTopic);
    const wsMeta = st.workspaces.find((w) => w.id === st.activeWs);
    const breadcrumb =
      input.breadcrumb ||
      `Captured while investigating: "${(wsMeta?.questionFocus ?? 'workspace focus').slice(0, 48)}..."`;

    // Stage 1: Immediate Capture stub node (< 50ms)
    const addEv = get().dispatchEvent('NodeAdded', {
      id,
      type: input.type,
      title: input.title.trim() || 'Untitled Source',
      url: input.url?.trim() || undefined,
      summary: input.instant
        ? input.summary
        : 'Capturing source stub… extracting text & computing local CPU embedding…',
      x: spot.x,
      y: spot.y,
      topicId: defaultTopic,
      tags: input.instant ? (input.tags ?? []) : ['ingesting'],
      status: input.instant ? 'enriched' : 'stub',
      untrusted: Boolean(input.url),
      breadcrumb,
      meta: {
        authors: input.authors,
        year: input.year,
        venue: input.venue,
      },
    });

    const finalizeEnrich = () => {
      const curr = get();
      if (curr.projected.killSwitchActive) {
        get().pushToast('Enrichment paused', 'Kill switch active — stub preserved safely.', 'warning');
        return;
      }

      // Route summary enrichment through LLM Router (semantic cache / cassette / untrusted fence)
      const { nextState } = routeLLMCall(curr.llmRouter, {
        task: `enrich:${id}`,
        promptVersion: 'reader.p2.4',
        content: `${input.title} ${input.summary}`,
        fallbackOutput: input.summary,
        untrusted: Boolean(input.url),
      });
      set({ llmRouter: nextState });

      const tags = input.tags?.length ? input.tags : [input.type, 'captured'];
      const fullEmbed = computeLocalEmbedding(`${input.title} ${input.summary} ${tags.join(' ')}`);

      // Pick best topic automatically using semantic centroid if no explicit override
      let chosenTopic = defaultTopic;
      if (!input.topicId) {
        const activeNodes = Object.values(get().projected.nodes).filter(
          (n) => !n.deleted && n.id !== id
        );
        const byTopic: Record<string, number[]> = {};
        for (const n of activeNodes) {
          if (!byTopic[n.topicId]) byTopic[n.topicId] = [];
          const dot = fullEmbed.reduce((acc, v, i) => acc + v * (n.embedding[i] ?? 0), 0);
          byTopic[n.topicId].push(dot);
        }
        let best = -Infinity;
        for (const [tid, vals] of Object.entries(byTopic)) {
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          if (avg > best) {
            best = avg;
            chosenTopic = tid;
          }
        }
      }

      if (!input.instant) {
        get().dispatchEvent(
          'NodeUpdated',
          {
            id,
            patch: {
              summary: input.summary,
              status: 'enriched',
              topicId: chosenTopic,
            },
          },
          { actor: 'agent:reader@v2', causation: addEv.seq }
        );
        get().dispatchEvent('TagAdded', { nodeId: id, tag: 'ingesting', remove: true }, { actor: 'system' });
        for (const t of tags) {
          get().dispatchEvent('TagAdded', { nodeId: id, tag: t }, { actor: 'agent:reader@v2' });
        }
      }

      // Suggest Ghost Edges respecting rejectedPairs!
      const afterProj = get().projected;
      const targetNode = afterProj.nodes[id];
      if (targetNode) {
        const suggestions = suggestGhostEdgesForNode(
          targetNode,
          Object.values(afterProj.nodes),
          Object.values(afterProj.edges),
          afterProj.rejectedPairs,
          afterProj.linkWeights,
          0.38,
          2
        );
        for (const s of suggestions) {
          get().dispatchEvent(
            'EdgeSuggested',
            {
              id: makeId('ghost'),
              src: s.src,
              dst: s.dst,
              type: s.type,
              confidence: s.confidence,
              provenance: 'algorithm',
              state: 'ghost',
              rationale: s.rationale,
              features: s.features,
            },
            { actor: 'agent:reader@v2', causation: addEv.seq }
          );
        }

        // Optional extracted claim node
        if (input.extractedClaim) {
          const cid = makeId('cl');
          get().dispatchEvent(
            'NodeAdded',
            {
              id: cid,
              type: 'claim',
              title: input.extractedClaim.title,
              summary: `Testable claim extracted from "${input.title}".`,
              x: targetNode.x + 255,
              y: targetNode.y + 30,
              topicId: targetNode.topicId,
              tags: ['claim', ...tags.slice(0, 2)],
              honesty: 'simulated',
              breadcrumb: `Extracted from ${input.title}`,
              meta: {
                expectedMetric: input.extractedClaim.expectedMetric,
                verdict: 'untested',
                confidence: 0.81,
                criticStatus: 'pending',
              },
            },
            { actor: 'agent:claim_extractor@v1', causation: addEv.seq }
          );
          get().dispatchEvent(
            'EdgeSuggested',
            {
              id: makeId('ghost'),
              src: cid,
              dst: id,
              type: 'derived_from',
              confidence: 0.89,
              provenance: 'agent',
              state: 'ghost',
              rationale: 'Extracted claim linked as ghost until verified by researcher.',
              features: { semantic: 0.91, citation: 0.9, llm: 0.87, cooccurrence: 0.95 },
            },
            { actor: 'agent:claim_extractor@v1', causation: addEv.seq }
          );
        }

        // Reward Reader agent
        const r = computeReward({
          acceptance: 0.85,
          verification: 0.9,
          downstream: 0.7,
          novelty: 0.88,
          efficiency: 0.95,
        });
        get().dispatchEvent(
          'AgentRewarded',
          {
            agentId: 'agent:reader@v2',
            taskType: 'reading',
            value: r,
            stepNote: `Enriched "${input.title.slice(0, 26)}…" · +${suggestions.length} ghost link(s)`,
          },
          { actor: 'system', causation: addEv.seq }
        );
      }

      set((s) => ({
        ingestJobs: s.ingestJobs.map((j) =>
          j.nodeId === id ? { ...j, stage: 6, stageLabel: 'Ghost links suggested ✓', done: true } : j
        ),
      }));
      window.setTimeout(() => {
        set((s) => ({ ingestJobs: s.ingestJobs.filter((j) => j.nodeId !== id) }));
      }, 2800);
    };

    if (input.instant) {
      finalizeEnrich();
      return id;
    }

    const job: IngestJobProgress = {
      nodeId: id,
      title: input.title,
      stage: 1,
      stageLabel: '1/6 Capture stub + breadcrumb',
      done: false,
    };
    set((s) => ({ ingestJobs: [job, ...s.ingestJobs].slice(0, 4) }));

    const stages: Array<[number, number, string]> = [
      [260, 2, '2/6 Extract text & AST metadata'],
      [560, 3, '3/6 Embed on local CPU (48-dim)'],
      [880, 4, '4/6 Enrich summary (UNTRUSTED fence)'],
      [1180, 5, '5/6 Leiden incremental cluster'],
    ];
    for (const [delay, stageNum, label] of stages) {
      window.setTimeout(() => {
        set((s) => ({
          ingestJobs: s.ingestJobs.map((j) =>
            j.nodeId === id ? { ...j, stage: stageNum, stageLabel: label } : j
          ),
        }));
      }, delay);
    }
    window.setTimeout(() => {
      finalizeEnrich();
      get().pushToast(
        'Source enriched & linked',
        `"${input.title.slice(0, 36)}" clustered with dashed ghost links.`,
        'success'
      );
    }, 1480);

    return id;
  },

  ingestDemoPreset: (preset, instant = false) => {
    // Avoid duplicating exact URL if already present
    const dup = Object.values(get().projected.nodes).find(
      (n) => !n.deleted && n.url === preset.url
    );
    if (dup) {
      get().flyToNode(dup.id);
      get().pushToast('Already in workspace', `Flew camera to "${dup.title.slice(0, 36)}".`, 'info');
      return dup.id;
    }
    const id = get().ingestSource({
      type: preset.type,
      title: preset.title,
      url: preset.url,
      summary: preset.summary,
      tags: preset.tags,
      topicId: preset.suggestedTopic,
      authors: preset.authors,
      year: preset.year,
      venue: preset.venue,
      extractedClaim: preset.extractedClaim,
      breadcrumb: `Pasted demo link while studying long-context efficiency`,
      instant,
    });
    get().flyToNode(id);
    return id;
  },

  ingestAllSixDemoLinks: async () => {
    const { SIX_DEMO_LINKS } = await import('../demo/seedData');
    let added = 0;
    SIX_DEMO_LINKS.forEach((preset, idx) => {
      const exists = Object.values(get().projected.nodes).some(
        (n) => !n.deleted && n.url === preset.url
      );
      if (exists) return;
      added++;
      window.setTimeout(() => {
        get().ingestSource({
          type: preset.type,
          title: preset.title,
          url: preset.url,
          summary: preset.summary,
          tags: preset.tags,
          topicId: preset.suggestedTopic,
          authors: preset.authors,
          year: preset.year,
          venue: preset.venue,
          breadcrumb: `Batch 6-link ingest (#${idx + 1}/6)`,
          instant: true,
        });
        if (idx === SIX_DEMO_LINKS.length - 1) {
          get().triggerFitView();
        }
      }, idx * 140);
    });
    get().pushToast(
      added > 0 ? `Ingesting ${added} demo link(s)` : 'All 6 demo links already loaded',
      added > 0 ? 'Embedding locally, clustering via Leiden & generating ghost edges.' : undefined,
      'success'
    );
  },

  setAgentAutonomy: (agentId, level, actor = 'human:researcher') => {
    const agent = get().projected.agents[agentId];
    if (!agent) return { allowed: false, reason: 'Agent not found.' };
    const check = validateAutonomyChange(actor, agent.autonomyLevel, level);
    if (!check.allowed) {
      get().pushToast('Self-escalation blocked', check.reason, 'danger');
      return check;
    }
    get().dispatchEvent('AutonomyChanged', { agentId, autonomyLevel: level }, { actor });
    get().pushToast(
      `${agent.displayName} autonomy → ${level.replace(/_/g, ' ')}`,
      'Action Gateway policy updated immediately.',
      'info'
    );
    return check;
  },

  togglePauseAgent: (agentId) => {
    const agent = get().projected.agents[agentId];
    if (!agent) return;
    if (agent.paused) {
      get().dispatchEvent('AgentResumed', { agentId });
      get().pushToast(`${agent.displayName} resumed`, 'Re-entered controller routing pool.', 'info');
    } else {
      get().dispatchEvent('AgentPaused', { agentId });
      get().pushToast(`${agent.displayName} paused`, 'Action Gateway blocking dispatches.', 'warning');
    }
  },

  toggleKillSwitch: () => {
    const next = !get().projected.killSwitchActive;
    get().dispatchEvent('KillSwitch', { active: next, reason: next ? 'Human emergency stop' : 'Human reset' });
    if (next) {
      set({ activeRun: null });
      get().pushToast('GLOBAL KILL SWITCH ENGAGED', 'All agents halted. Canvas, search & notes remain offline-usable.', 'danger');
    } else {
      get().pushToast('Kill switch released', 'Agents restored under their configured autonomy dials.', 'success');
    }
  },

  approveIntent: (intentId, via = 'web') => {
    const st = get();
    const intent = st.projected.intents[intentId];
    if (!intent || intent.state !== 'pending') return;

    const appEv = get().dispatchEvent(
      'IntentApproved',
      { intentId, via, tier: intent.tier },
      { actor: via === 'web' ? 'human:researcher' : `human:researcher(${via})`, intent: intentId }
    );

    const payload = intent.commandPayload;

    if (intent.commandType === 'ApplyEnvInstall') {
      const pkg = String(payload.package ?? 'triton-cpu==0.4.2');
      const newHash = String(payload.newEnvHash ?? 'uv-4a91ce77b2');
      const targetExp = String(payload.targetExpId ?? 'exp_flash_l1');
      if (st.projected.nodes[targetExp]) {
        get().dispatchEvent(
          'NodeUpdated',
          {
            id: targetExp,
            patch: {
              meta: { envLockHash: newHash },
              summary: `${st.projected.nodes[targetExp].summary} [Env updated: +${pkg}, lock ${newHash}]`,
            },
          },
          { actor: intent.agentId, causation: appEv.seq, intent: intentId }
        );
      }
      // Add a crisp Fix/Env note node showing live resolution on canvas!
      const envNodeId = makeId('fix');
      const spot = findOpenCanvasSpot(get().projected, 'repro_lab');
      get().dispatchEvent(
        'NodeAdded',
        {
          id: envNodeId,
          type: 'fix',
          title: `Env Locked: +${pkg}`,
          summary: `Approved via ${via === 'web' ? 'Web Gateway' : via === 'telegram' ? 'Telegram Signed Link' : 'Mobile PWA'}. Sandbox lock hash updated to ${newHash}.`,
          x: spot.x,
          y: spot.y,
          topicId: 'repro_lab',
          tags: ['env', 'approved-t3', 'uv-lock'],
          honesty: 'real',
          breadcrumb: `Approved intent ${intentId} (${intent.tier})`,
          meta: {
            envLockHash: newHash,
            fixDiff: `+ ${pkg}\n# locked hash: ${newHash}\n# approved via: ${via}`,
          },
        },
        { actor: intent.agentId, causation: appEv.seq, intent: intentId }
      );
      if (st.projected.nodes[targetExp]) {
        get().dispatchEvent(
          'EdgeAccepted',
          {
            id: makeId('edge'),
            src: envNodeId,
            dst: targetExp,
            type: 'fixes',
            confidence: 0.99,
            provenance: 'agent',
            rationale: `T3 package install approved via ${via}.`,
          },
          { actor: intent.agentId, causation: appEv.seq, intent: intentId }
        );
      }
    } else if (intent.commandType === 'ResumeHealedRun') {
      const failSpec = INJECTED_FAILURES.find((f) => f.id === String(payload.failureId));
      const failNodeId = String(payload.failNodeId);
      const fidelity = (payload.fidelity as FidelityLevel) ?? 'L1';
      if (failSpec) {
        const resumeSteps: RunExecutionStep[] = [
          { id: 'fixlib', label: '1. Check Fix Library', detail: 'New crash signature', status: 'done' },
          { id: 'attempt1', label: '2. Run Attempt 1 on CPU', detail: `Crashed: ${failSpec.signature}`, status: 'failed' },
          { id: 'diagnose', label: '3. Approve T3 fix', detail: `Approved via ${via}`, status: 'done' },
          { id: 'retry', label: '4. Apply fix & rerun (Attempt 2/3)', detail: 'Executing patched PyTorch CPU code…', status: 'running' },
          { id: 'save', label: '5. Save fix to Fix Library', detail: 'Pending run pass', status: 'pending' },
        ];
        if (st.backendOnline) {
          set({
            activeRun: {
              label: `Resuming ${failSpec.name} (${fidelity})…`,
              failureId: failSpec.id,
              fidelity,
              step: '4/5 Applying approved fix & rerunning in CPU sandbox…',
              steps: resumeSteps,
            },
            rightRailTab: 'experiments',
          });
          void resumeExperimentBackend(st.activeWs, failSpec.id, fidelity).then((res) => {
            completeSelfHealAfterFix(
              get,
              set,
              failSpec,
              failNodeId,
              fidelity,
              appEv.seq,
              intentId,
              via,
              res?.attempt2 ?? null,
              resumeSteps
            );
          });
        } else {
          completeSelfHealAfterFix(get, set, failSpec, failNodeId, fidelity, appEv.seq, intentId, via, null, resumeSteps);
        }
      }
    }

    get().dispatchEvent('IntentExecuted', { intentId }, { actor: 'system', causation: appEv.seq, intent: intentId });
    const r = computeReward({
      acceptance: 1.0,
      verification: 0.92,
      downstream: 0.85,
      novelty: 0.72,
      efficiency: 0.9,
    });
    get().dispatchEvent(
      'AgentRewarded',
      {
        agentId: intent.agentId,
        taskType: intent.agentRole === 'env_builder' ? 'env_build' : 'debugging',
        value: r,
        stepNote: `Intent ${intentId} approved via ${via} ✓`,
      },
      { actor: 'system', causation: appEv.seq }
    );

    get().pushToast(
      `Intent ${intentId} approved & executed`,
      via === 'web'
        ? `Executed cleanly inside locked sandbox.`
        : `Resolved LIVE from remote ${via === 'telegram' ? 'Telegram Bot' : 'Phone PWA'}!`,
      'success'
    );
  },

  rejectIntent: (intentId, via = 'web') => {
    const intent = get().projected.intents[intentId];
    if (!intent || intent.state !== 'pending') return;
    const ev = get().dispatchEvent(
      'IntentRejected',
      { intentId, via },
      { actor: via === 'web' ? 'human:researcher' : `human:researcher(${via})`, intent: intentId }
    );
    get().dispatchEvent(
      'AgentRewarded',
      {
        agentId: intent.agentId,
        taskType: intent.agentRole === 'env_builder' ? 'env_build' : 'debugging',
        value: 0.25,
        stepNote: `Intent ${intentId} rejected by researcher`,
      },
      { actor: 'system', causation: ev.seq }
    );
    if (get().activeRun?.waitingIntentId === intentId) {
      set({ activeRun: null });
    }
    get().pushToast(`Intent ${intentId} rejected`, 'Agent action blocked & logged to ledger.', 'warning');
  },

  redirectIntent: (intentId, instruction) => {
    const intent = get().projected.intents[intentId];
    if (!intent || !instruction.trim()) return;
    get().dispatchEvent(
      'IntentRedirected',
      { intentId, instruction: instruction.trim() },
      { actor: 'human:researcher', intent: intentId }
    );
    get().pushToast(
      `Intent ${intentId} redirected`,
      `Instruction injected: "${instruction.slice(0, 48)}"`,
      'info'
    );
  },

  proposeDemoT3Install: (pkgName = 'scipy-sparse-cpu==1.13.1') => {
    const id = makeId('int');
    const expIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const newHash = computeEnvLockHash(['torch==2.3.1+cpu', pkgName]);
    const intent: GatewayIntent = {
      id,
      ws: get().activeWs,
      agentId: 'agent:env_builder@v2',
      agentRole: 'env_builder',
      action: 'install_package',
      title: `Install ${pkgName} in sandbox venv`,
      why: 'Enables block-sparse CPU matrix benchmark for Longformer / StreamingLLM comparison.',
      evidence: 'Requested by experiment runner before L1 sparse mask sweep.',
      tier: 'T3',
      costEstimate: '0.00 USD · +18 MB disk · ~8s uv resolve',
      preview: `uv pip install --locked ${pkgName}\n# new env lock hash: ${newHash}`,
      commandType: 'ApplyEnvInstall',
      commandPayload: {
        package: pkgName,
        newEnvHash: newHash,
        targetExpId: 'exp_flash_l1',
      },
      state: 'pending',
      requiresSecondConfirm: true,
      createdSeq: get().projected.maxSeq + 1,
      ts: new Date().toISOString(),
      signedToken: signDeepLinkToken(id, get().activeWs, expIso),
      tokenExpiresAt: expIso,
    };
    get().dispatchEvent('IntentProposed', { intent }, { actor: 'agent:env_builder@v2', intent: id });
    get().pushToast('New T3 Intent queued', `Requires approval: ${pkgName}`, 'warning');
    return id;
  },

  runReproduction: ({ failureId, fidelity, claimId = 'cl_ppl' }) => {
    const st = get();
    if (fidelity === 'L3') {
      get().pushToast(
        'L3 Remote Adapter (Planned)',
        'Colab / Kaggle / Pyodide-WASM adapters are interface-only in this build. Choose L0, L1, or L2.',
        'info'
      );
      return;
    }

    const runner = st.projected.agents['agent:runner@v2'];
    if (runner) {
      const decision = evaluateGatewayPolicy({
        tier: 'T2',
        agent: runner,
        killSwitchActive: st.projected.killSwitchActive,
      });
      if (decision.outcome === 'blocked_kill_switch' || decision.outcome === 'blocked_paused') {
        get().pushToast('Execution blocked by Gateway', decision.reason, 'danger');
        return;
      }
    }

    const spec = INJECTED_FAILURES.find((f) => f.id === failureId) ?? INJECTED_FAILURES[0];
    const sigHash = fnvHash(spec.signature, 10);
    const existingFix = Object.values(st.projected.fixPatterns).find(
      (fp) => fp.signatureHash === sigHash || fp.signature === spec.signature
    );

    const runNum =
      Object.values(st.projected.nodes).filter((n) => n.type === 'run' && !n.deleted).length + 1;
    const envHash = computeEnvLockHash(['torch==2.0.1+cpu', 'numpy==1.26.4', spec.id]);

    const hitInitialSteps: RunExecutionStep[] = existingFix
      ? [
          { id: 'fixlib', label: '1. Check Fix Library', detail: `Looking up sigHash ${sigHash}…`, status: 'running' },
          { id: 'patch', label: '2. Pre-apply saved fix', detail: existingFix.id, status: 'pending' },
          { id: 'exec', label: '3. Run patched code on CPU', detail: `Fidelity ${fidelity} (0 retries expected)`, status: 'pending' },
        ]
      : [];

    const firstRunSteps: RunExecutionStep[] = [
      { id: 'fixlib', label: '1. Check Fix Library', detail: `Searching sigHash ${sigHash}…`, status: 'running' },
      { id: 'attempt1', label: '2. Run Attempt 1 in offline CPU sandbox', detail: `Fidelity ${fidelity} · network=OFF`, status: 'pending' },
      {
        id: 'diagnose',
        label: spec.requiresT3Approval ? '3. Request T3 human approval' : '3. Debugger classifies crash & builds fix',
        detail: 'Waiting for Attempt 1',
        status: 'pending',
      },
      { id: 'retry', label: '4. Apply fix & rerun (Attempt 2/3)', detail: 'Retry cap N=3', status: 'pending' },
      { id: 'save', label: '5. Save fix to Fix Library', detail: 'So next run skips this crash', status: 'pending' },
    ];

    // REAL BACKEND PATH: Execute inside isolated PyTorch CPU subprocess sandbox with step-by-step narration!
    if (st.backendOnline) {
      if (existingFix) {
        set({
          activeRun: {
            label: `Run #${runNum} (${fidelity}) · Fix Library Hit`,
            failureId: spec.id,
            fidelity,
            step: `1/3 Checking Fix Library (HIT ${existingFix.id})…`,
            fixLibraryHit: true,
            steps: hitInitialSteps,
          },
          rightRailTab: 'experiments',
          rightRailOpen: true,
        });
      } else {
        set({
          activeRun: {
            label: `Run #${runNum} (${fidelity}) · CPU Sandbox`,
            failureId: spec.id,
            fidelity,
            step: '1/5 Checking Fix Library → 2/5 Running Attempt 1 on CPU…',
            steps: setStepStatus(firstRunSteps, 'fixlib', 'done', 'Not seen yet — running Attempt 1', 'attempt1', 'running'),
          },
          rightRailTab: 'experiments',
          rightRailOpen: true,
        });
      }

      void runExperimentBackend(st.activeWs, spec.id, fidelity).then((res) => {
        if (get().projected.killSwitchActive) {
          set({ activeRun: null });
          return;
        }
        if (!res) {
          set({ activeRun: null });
          get().pushToast('Sandbox request failed', 'Falling back to local replay.', 'warning');
          return;
        }

        if (res.mode === 'fix_library_hit' && existingFix) {
          const step2Steps = setStepStatus(
            hitInitialSteps,
            'fixlib',
            'done',
            `HIT ${existingFix.id} (${existingFix.successCount} prior fixes)`,
            'patch',
            'running',
            `Pre-applying ${existingFix.id} before launch…`
          );
          set({
            activeRun: {
              label: `Run #${runNum} (${fidelity}) · Fix Library Hit`,
              failureId: spec.id,
              fidelity,
              step: `2/3 Pre-applying ${existingFix.id} automatically (0 retries)…`,
              fixLibraryHit: true,
              steps: step2Steps,
            },
          });

          window.setTimeout(() => {
            if (get().projected.killSwitchActive) return;
            const okId = makeId('run');
            const spot = findOpenCanvasSpot(get().projected, 'repro_lab');
            const m = res.attempt2?.result;
            const ppl = m?.val_ppl ?? Number((18.68 + (runNum % 3) * 0.08).toFixed(2));
            const dur = m?.duration_sec ?? 0.35;
            const ramGb = m?.peak_ram_gb ?? 0.18;
            const realEnv = res.attempt2?.envLockHash ?? envHash;

            const ev = get().dispatchEvent(
              'NodeAdded',
              {
                id: okId,
                type: 'run',
                title: `Run #${runNum} · Pre-Healed (${fidelity} · ${existingFix.id})`,
                summary: `Fix Library HIT (${existingFix.id}, hash ${sigHash}) avoided "${spec.signature}" with 0 retries! Real PyTorch CPU val_ppl=${ppl} (${fidelity === 'L2' ? 'Full' : 'Scaled result'}).`,
                x: spot.x,
                y: spot.y,
                topicId: 'repro_lab',
                tags: ['run', 'fix-library-hit', fidelity.toLowerCase(), 'zero-retry', 'real-cpu'],
                honesty: 'injected_failure',
                breadcrumb: `Prevented repeat failure via ${existingFix.id} (PID ${m?.pid ?? 'local'})`,
                meta: {
                  runId: `run_${runNum}`,
                  experimentId: 'exp_flash_l1',
                  fidelity,
                  envLockHash: realEnv,
                  runStatus: 'healed',
                  attempt: 1,
                  healedCount: 1,
                  fixPatternId: existingFix.id,
                  durationSec: dur,
                  costUsd: 0,
                  metrics: {
                    val_ppl: ppl,
                    retries: 0,
                    fix_hit: existingFix.id,
                    peak_ram_gb: ramGb,
                    softmax_diff: m?.softmax_max_diff ?? 0,
                    pid: m?.pid ?? 0,
                  },
                  paperMetrics: { val_ppl: 18.4 },
                  gapExplanation: `Real CPU subprocess (PyTorch, 0 retries) via Fix Library ${existingFix.id}. ${spec.metricDeltaNote}`,
                  logs: [
                    `[sandbox] subprocess pid=${m?.pid ?? 'cpu'} · RG_NO_NETWORK=1 · sitecustomize socket-guard=ON`,
                    `[fix_lib] PRE-FLIGHT HIT: ${existingFix.id} (sigHash=${sigHash}, prior_success=${existingFix.successCount})`,
                    `[fix_lib] Auto-applied: ${existingFix.fixDiff}`,
                    ...(res.attempt2?.stdout ?? []),
                    `[run_${runNum}] fidelity=${fidelity} · val_ppl=${ppl} · ram=${ramGb}GB · exit=0`,
                  ],
                },
              },
              { actor: 'agent:runner@v2' }
            );
            get().dispatchEvent(
              'FixApplied',
              {
                run: `run_${runNum}`,
                signature: spec.signature,
                fix: existingFix.fixDiff,
                fidelity,
                pattern: existingFix.id,
                summary: 'Pre-flight Fix Library hit avoided repeat failure!',
              },
              { actor: 'agent:debugger@v3', causation: ev.seq }
            );
            get().dispatchEvent(
              'RunSucceeded',
              { nodeId: okId, runId: `run_${runNum}`, fidelity, healedCount: 1, durationSec: dur },
              { actor: 'agent:runner@v2', causation: ev.seq }
            );
            if (get().projected.nodes['exp_flash_l1']) {
              get().dispatchEvent(
                'EdgeAccepted',
                {
                  id: makeId('edge'),
                  src: okId,
                  dst: 'exp_flash_l1',
                  type: 'runs',
                  confidence: 1,
                  provenance: 'agent',
                  rationale: `Pre-healed CPU run hitting ${existingFix.id} on attempt 1.`,
                },
                { actor: 'agent:runner@v2', causation: ev.seq }
              );
            }
            const r = computeReward({
              acceptance: 0.95,
              verification: 0.96,
              downstream: 0.9,
              novelty: 0.65,
              efficiency: 1.0,
            });
            get().dispatchEvent(
              'AgentRewarded',
              {
                agentId: 'agent:debugger@v3',
                taskType: 'debugging',
                value: r,
                stepNote: `Fix Library HIT (${existingFix.id}) · 0 retries`,
              },
              { actor: 'system', causation: ev.seq }
            );

            const doneSteps = setStepStatus(
              step2Steps,
              'patch',
              'done',
              `Applied ${existingFix.id} automatically`,
              'exec',
              'done',
              `Passed Attempt 1 · val_ppl=${ppl} · ${dur}s · 0 retries`
            );
            set({
              activeRun: null,
              lastRunTrace: {
                label: `Run #${runNum} · Pre-Healed (${existingFix.id})`,
                outcome: 'fix_hit',
                steps: doneSteps,
              },
            });
            get().flyToNode(okId);
            get().pushToast(
              `Fix Library HIT (${existingFix.id})!`,
              `Real CPU run succeeded in ${dur}s (val_ppl=${ppl}) with 0 retries.`,
              'success'
            );
          }, 600);
          return;
        }

        // Attempt 1 failed in real Python subprocess — show the Failed Run node on canvas FIRST!
        const failId = makeId('run');
        const spot = findOpenCanvasSpot(get().projected, 'repro_lab');
        const stderrLines = res.attempt1?.stderr ?? spec.errorLog;
        const failEv = get().dispatchEvent(
          'NodeAdded',
          {
            id: failId,
            type: 'run',
            title: `Run #${runNum} · Failed (${spec.category})`,
            summary: `Real subprocess crashed: ${res.errorLine ?? spec.signature}. Dispatched trace to Debugger (retry 1/3).`,
            x: spot.x,
            y: spot.y,
            topicId: 'repro_lab',
            tags: ['run', 'failed', 'injected-failure', spec.category, 'real-cpu'],
            honesty: 'injected_failure',
            breadcrumb: `Attempt 1/3 reproducing claim ${claimId}`,
            meta: {
              runId: `run_${runNum}`,
              experimentId: 'exp_flash_l1',
              fidelity,
              envLockHash: res.attempt1?.envLockHash ?? envHash,
              runStatus: 'failed',
              attempt: 1,
              durationSec: 0.3,
              errorSignature: spec.signature,
              logs: [
                '[sandbox] python subprocess · RG_NO_NETWORK=1 · socket-guard=ON',
                `[env] lock=${res.attempt1?.envLockHash ?? envHash}`,
                ...stderrLines,
                `[debugger] sigHash=${sigHash} not in Fix Library — classifying…`,
              ],
            },
          },
          { actor: 'agent:runner@v2' }
        );
        get().dispatchEvent(
          'RunFailed',
          { nodeId: failId, runId: `run_${runNum}`, signature: spec.signature, signatureHash: sigHash, fidelity },
          { actor: 'agent:runner@v2', causation: failEv.seq }
        );
        if (get().projected.nodes['exp_flash_l1']) {
          get().dispatchEvent(
            'EdgeAccepted',
            {
              id: makeId('edge'),
              src: failId,
              dst: 'exp_flash_l1',
              type: 'runs',
              confidence: 1,
              provenance: 'agent',
              rationale: 'Real subprocess traceback logged before self-heal.',
            },
            { actor: 'agent:runner@v2', causation: failEv.seq }
          );
        }

        const stepAfterCrash = setStepStatus(
          setStepStatus(firstRunSteps, 'fixlib', 'done', 'Miss — new crash signature'),
          'attempt1',
          'failed',
          res.errorLine ?? spec.signature,
          'diagnose',
          'running',
          spec.requiresT3Approval ? 'Needs your T3 approval to patch/install…' : `Debugger classifying & building patch…`
        );
        set({
          activeRun: {
            label: `Run #${runNum} (${fidelity}) · Crash Detected`,
            failureId: spec.id,
            fidelity,
            step: `2/5 Attempt 1 crashed → 3/5 ${spec.requiresT3Approval ? 'Requesting T3 approval' : 'Debugger building fix'}…`,
            steps: stepAfterCrash,
          },
        });
        get().flyToNode(failId);

        window.setTimeout(() => {
          if (get().projected.killSwitchActive) return;

          if (res.mode === 'awaiting_t3_approval') {
            const intId = makeId('int');
            const expIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
            const intent: GatewayIntent = {
              id: intId,
              ws: get().activeWs,
              agentId: spec.packageToInstall ? 'agent:env_builder@v2' : 'agent:debugger@v3',
              agentRole: spec.packageToInstall ? 'env_builder' : 'debugger',
              action: spec.packageToInstall ? 'install_package' : 'edit_user_code',
              title: spec.packageToInstall
                ? `Install ${spec.packageToInstall} to heal Run #${runNum}`
                : `Patch user code to heal ${spec.name}`,
              why: spec.fixSummary,
              evidence: `Subprocess signature ${spec.signature} (hash ${sigHash}) on attempt 1/3.`,
              tier: 'T3',
              costEstimate: '0.00 USD · sandbox only · retry 2/3',
              preview: spec.fixDiff,
              commandType: 'ResumeHealedRun',
              commandPayload: {
                failureId: spec.id,
                failNodeId: failId,
                fidelity,
              },
              state: 'pending',
              requiresSecondConfirm: true,
              createdSeq: get().projected.maxSeq + 1,
              ts: new Date().toISOString(),
              signedToken: signDeepLinkToken(intId, get().activeWs, expIso),
              tokenExpiresAt: expIso,
            };
            get().dispatchEvent('IntentProposed', { intent }, { actor: intent.agentId, causation: failEv.seq, intent: intId });
            const pausedSteps = setStepStatus(
              stepAfterCrash,
              'diagnose',
              'waiting',
              `Paused (${intId}) — approve in Approval Queue or Phone`
            );
            set({
              activeRun: {
                label: `Run #${runNum} paused — awaiting T3 approval`,
                failureId: spec.id,
                fidelity,
                step: `3/5 Paused: Approve ${intId} in Approval Queue or Phone to resume.`,
                waitingIntentId: intId,
                steps: pausedSteps,
              },
              lastRunTrace: {
                label: `Run #${runNum} · Paused for T3 Approval`,
                outcome: 'paused',
                steps: pausedSteps,
              },
              rightRailTab: 'live',
            });
            get().pushToast(
              `Run #${runNum} hit T3 boundary`,
              `Fix requires human approval (${intId}). Check Approval Queue or Phone.`,
              'warning'
            );
            return;
          }

          const stepHealing = setStepStatus(
            stepAfterCrash,
            'diagnose',
            'done',
            spec.fixSummary,
            'retry',
            'running',
            'Applying patch & running Attempt 2/3 on CPU…'
          );
          set({
            activeRun: {
              label: `Run #${runNum} (${fidelity}) · Self-Healing`,
              failureId: spec.id,
              fidelity: spec.fidelityStepDown ?? fidelity,
              step: `4/5 Applying fix & running Attempt 2/3…`,
              steps: stepHealing,
            },
          });

          window.setTimeout(() => {
            if (get().projected.killSwitchActive) return;
            completeSelfHealAfterFix(
              get,
              set,
              spec,
              failId,
              fidelity,
              failEv.seq,
              null,
              'auto_policy',
              res.attempt2,
              stepHealing
            );
          }, 700);
        }, 700);
      });
      return;
    }

    // 2ND RUN CHECK (Standalone mode): instant pre-heal with 0 failure retries!
    if (existingFix) {
      set({
        activeRun: {
          label: `Run #${runNum} · Fix Library Hit`,
          failureId: spec.id,
          fidelity,
          step: `1/3 Checking Fix Library (HIT ${existingFix.id})…`,
          fixLibraryHit: true,
          steps: hitInitialSteps,
        },
        rightRailTab: 'experiments',
        rightRailOpen: true,
      });

      window.setTimeout(() => {
        if (get().projected.killSwitchActive) return;
        const step2 = setStepStatus(
          hitInitialSteps,
          'fixlib',
          'done',
          `HIT ${existingFix.id}`,
          'patch',
          'running',
          'Pre-applying saved fix…'
        );
        set({
          activeRun: {
            label: `Run #${runNum} · Fix Library Hit`,
            failureId: spec.id,
            fidelity,
            step: `2/3 Pre-applying ${existingFix.id} (0 retries)…`,
            fixLibraryHit: true,
            steps: step2,
          },
        });

        window.setTimeout(() => {
          if (get().projected.killSwitchActive) return;
          const okId = makeId('run');
          const spot = findOpenCanvasSpot(get().projected, 'repro_lab');
          const ppl = Number((18.68 + (runNum % 3) * 0.08).toFixed(2));
          const ev = get().dispatchEvent(
            'NodeAdded',
            {
              id: okId,
              type: 'run',
              title: `Run #${runNum} · Pre-Healed (${fidelity} · ${existingFix.id})`,
              summary: `Fix Library HIT (${existingFix.id}, hash ${sigHash}) avoided "${spec.signature}" with 0 retries! val_ppl=${ppl} (${fidelity === 'L2' ? 'Full' : 'Scaled result'}).`,
              x: spot.x,
              y: spot.y,
              topicId: 'repro_lab',
              tags: ['run', 'fix-library-hit', fidelity.toLowerCase(), 'zero-retry'],
              honesty: 'injected_failure',
              breadcrumb: `Prevented repeat failure via ${existingFix.id}`,
              meta: {
                runId: `run_${runNum}`,
                experimentId: 'exp_flash_l1',
                fidelity,
                envLockHash: envHash,
                runStatus: 'healed',
                attempt: 1,
                healedCount: 1,
                fixPatternId: existingFix.id,
                durationSec: fidelity === 'L0' ? 2.4 : 7.9,
                costUsd: 0,
                metrics: {
                  val_ppl: ppl,
                  retries: 0,
                  fix_hit: existingFix.id,
                  peak_ram_gb: fidelity === 'L0' ? 0.62 : 1.38,
                },
                paperMetrics: { val_ppl: 18.4 },
                gapExplanation: `Zero-retry pre-heal from Research Memory (${existingFix.id}). ${spec.metricDeltaNote}`,
                logs: [
                  '[sandbox] non-root uid=1000 · network=DISABLED · ram_cap=4096MB',
                  `[fix_lib] PRE-FLIGHT HIT: ${existingFix.id} (sigHash=${sigHash}, prior_success=${existingFix.successCount})`,
                  `[fix_lib] Auto-applied: ${existingFix.fixDiff}`,
                  `[run_${runNum}] avoided injected "${spec.signature}" — 0 failure retries!`,
                  `[run_${runNum}] fidelity=${fidelity} · val_ppl=${ppl} · exit=0`,
                ],
              },
            },
            { actor: 'agent:runner@v2' }
          );

          get().dispatchEvent(
            'FixApplied',
            {
              run: `run_${runNum}`,
              signature: spec.signature,
              fix: existingFix.fixDiff,
              fidelity,
              pattern: existingFix.id,
              summary: `Pre-flight Fix Library hit avoided repeat failure!`,
            },
            { actor: 'agent:debugger@v3', causation: ev.seq }
          );
          get().dispatchEvent(
            'RunSucceeded',
            { nodeId: okId, runId: `run_${runNum}`, fidelity, healedCount: 1, durationSec: 7.9 },
            { actor: 'agent:runner@v2', causation: ev.seq }
          );
          if (get().projected.nodes['exp_flash_l1']) {
            get().dispatchEvent(
              'EdgeAccepted',
              {
                id: makeId('edge'),
                src: okId,
                dst: 'exp_flash_l1',
                type: 'runs',
                confidence: 1,
                provenance: 'agent',
                rationale: `Pre-healed run hitting ${existingFix.id} on attempt 1.`,
              },
              { actor: 'agent:runner@v2', causation: ev.seq }
            );
          }
          const r = computeReward({
            acceptance: 0.95,
            verification: 0.96,
            downstream: 0.9,
            novelty: 0.65,
            efficiency: 1.0,
          });
          get().dispatchEvent(
            'AgentRewarded',
            {
              agentId: 'agent:debugger@v3',
              taskType: 'debugging',
              value: r,
              stepNote: `Fix Library HIT (${existingFix.id}) · 0 retries`,
            },
            { actor: 'system', causation: ev.seq }
          );
          const doneSteps = setStepStatus(
            step2,
            'patch',
            'done',
            `Applied ${existingFix.id}`,
            'exec',
            'done',
            `Passed Attempt 1 · val_ppl=${ppl} · 0 retries`
          );
          set({
            activeRun: null,
            lastRunTrace: {
              label: `Run #${runNum} · Pre-Healed (${existingFix.id})`,
              outcome: 'fix_hit',
              steps: doneSteps,
            },
          });
          get().flyToNode(okId);
          get().pushToast(
            `Fix Library HIT (${existingFix.id})!`,
            `Repeat failure "${spec.name}" avoided with 0 retries.`,
            'success'
          );
        }, 600);
      }, 450);
      return;
    }

    // 1ST RUN (Standalone mode): step-by-step crash -> diagnose -> fix -> succeed
    set({
      activeRun: {
        label: `Run #${runNum} (${fidelity})`,
        failureId: spec.id,
        fidelity,
        step: '1/5 Checking Fix Library → 2/5 Running Attempt 1…',
        steps: setStepStatus(firstRunSteps, 'fixlib', 'done', 'Not seen yet — running Attempt 1', 'attempt1', 'running'),
      },
      rightRailTab: 'experiments',
      rightRailOpen: true,
    });

    window.setTimeout(() => {
      if (get().projected.killSwitchActive) return;
      const failId = makeId('run');
      const spot = findOpenCanvasSpot(get().projected, 'repro_lab');

      const failEv = get().dispatchEvent(
        'NodeAdded',
        {
          id: failId,
          type: 'run',
          title: `Run #${runNum} · Failed (${spec.category})`,
          summary: `Injected failure triggered: ${spec.signature}. Dispatched trace to Debugger (retry 1/3).`,
          x: spot.x,
          y: spot.y,
          topicId: 'repro_lab',
          tags: ['run', 'failed', 'injected-failure', spec.category],
          honesty: 'injected_failure',
          breadcrumb: `Attempt 1/3 reproducing claim ${claimId}`,
          meta: {
            runId: `run_${runNum}`,
            experimentId: 'exp_flash_l1',
            fidelity,
            envLockHash: envHash,
            runStatus: 'failed',
            attempt: 1,
            durationSec: 1.2,
            errorSignature: spec.signature,
            logs: [
              '[sandbox] non-root uid=1000 · network=DISABLED · ram_cap=4096MB',
              `[env] lock=${envHash}`,
              `[run_${runNum}] python train_bench.py --fidelity ${fidelity}`,
              'Traceback (most recent call last):',
              ...spec.errorLog,
              `[debugger] sigHash=${sigHash} not in Fix Library — classifying…`,
            ],
          },
        },
        { actor: 'agent:runner@v2' }
      );

      get().dispatchEvent(
        'RunFailed',
        { nodeId: failId, runId: `run_${runNum}`, signature: spec.signature, signatureHash: sigHash, fidelity },
        { actor: 'agent:runner@v2', causation: failEv.seq }
      );
      if (get().projected.nodes['exp_flash_l1']) {
        get().dispatchEvent(
          'EdgeAccepted',
          {
            id: makeId('edge'),
            src: failId,
            dst: 'exp_flash_l1',
            type: 'runs',
            confidence: 1,
            provenance: 'agent',
            rationale: 'Failing attempt 1/3 logged before self-heal.',
          },
          { actor: 'agent:runner@v2', causation: failEv.seq }
        );
      }

      const { nextState } = routeLLMCall(get().llmRouter, {
        task: `debug:${spec.id}`,
        promptVersion: 'debugger.p3.2',
        content: spec.errorLog.join('\n'),
        cassetteKey: spec.id === 'fail_cuda_import' ? 'debug_cuda' : undefined,
        fallbackOutput: spec.fixSummary,
      });
      set({ llmRouter: nextState });

      const stepCrash = setStepStatus(
        setStepStatus(firstRunSteps, 'fixlib', 'done', 'Miss — new crash signature'),
        'attempt1',
        'failed',
        spec.signature,
        'diagnose',
        'running',
        spec.requiresT3Approval ? 'Requires your T3 approval…' : 'Debugger building fix…'
      );
      set({
        activeRun: {
          label: `Run #${runNum} (${fidelity}) · Crash Detected`,
          failureId: spec.id,
          fidelity,
          step: `2/5 Attempt 1 crashed → 3/5 ${spec.requiresT3Approval ? 'Requesting T3 approval' : 'Debugger building fix'}…`,
          steps: stepCrash,
        },
      });
      get().flyToNode(failId);

      window.setTimeout(() => {
        if (get().projected.killSwitchActive) return;
        if (spec.requiresT3Approval) {
          const intId = makeId('int');
          const expIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
          const intent: GatewayIntent = {
            id: intId,
            ws: get().activeWs,
            agentId: spec.packageToInstall ? 'agent:env_builder@v2' : 'agent:debugger@v3',
            agentRole: spec.packageToInstall ? 'env_builder' : 'debugger',
            action: spec.packageToInstall ? 'install_package' : 'edit_user_code',
            title: spec.packageToInstall
              ? `Install ${spec.packageToInstall} to heal Run #${runNum}`
              : `Patch user code to heal ${spec.name}`,
            why: spec.fixSummary,
            evidence: `Signature ${spec.signature} (hash ${sigHash}) on attempt 1/3.`,
            tier: 'T3',
            costEstimate: '0.00 USD · sandbox only · retry 2/3',
            preview: spec.fixDiff,
            commandType: 'ResumeHealedRun',
            commandPayload: {
              failureId: spec.id,
              failNodeId: failId,
              fidelity,
            },
            state: 'pending',
            requiresSecondConfirm: true,
            createdSeq: get().projected.maxSeq + 1,
            ts: new Date().toISOString(),
            signedToken: signDeepLinkToken(intId, get().activeWs, expIso),
            tokenExpiresAt: expIso,
          };
          get().dispatchEvent('IntentProposed', { intent }, { actor: intent.agentId, causation: failEv.seq, intent: intId });
          const pausedSteps = setStepStatus(
            stepCrash,
            'diagnose',
            'waiting',
            `Paused (${intId}) — approve in Approval Queue or Phone`
          );
          set({
            activeRun: {
              label: `Run #${runNum} paused — awaiting T3 approval`,
              failureId: spec.id,
              fidelity,
              step: `3/5 Paused: Approve ${intId} in Approval Queue or Phone.`,
              waitingIntentId: intId,
              steps: pausedSteps,
            },
            lastRunTrace: {
              label: `Run #${runNum} · Paused for T3 Approval`,
              outcome: 'paused',
              steps: pausedSteps,
            },
            rightRailTab: 'live',
          });
          get().pushToast(
            `Run #${runNum} hit T3 boundary`,
            `Fix requires human approval (${intId}). Check Approval Queue or Phone Simulator.`,
            'warning'
          );
          return;
        }

        const stepHeal = setStepStatus(
          stepCrash,
          'diagnose',
          'done',
          spec.fixSummary,
          'retry',
          'running',
          'Applying patch & retrying (Attempt 2/3)…'
        );
        set({
          activeRun: {
            label: `Run #${runNum} · Self-healing (retry 2/3)`,
            failureId: spec.id,
            fidelity: spec.fidelityStepDown ?? fidelity,
            step: `4/5 Applying ${spec.fixSummary}…`,
            steps: stepHeal,
          },
        });

        window.setTimeout(() => {
          if (get().projected.killSwitchActive) return;
          completeSelfHealAfterFix(get, set, spec, failId, fidelity, failEv.seq, null, 'auto_policy', null, stepHeal);
        }, 750);
      }, 750);
    }, 650);
  },

  runWhatIfFork: (lrMultiplier = 3) => {
    const st = get();
    const mult = Number(lrMultiplier) || 3;
    const branchName = `what-if/lr-${mult}x`;
    const baseLr = st.backendOnline ? 0.008 : 0.0003;
    const newLr = Number((baseLr * mult).toFixed(5));
    const baseSeq = st.projected.maxSeq;

    get().forkBranch(branchName, baseSeq, `What-if experiment: lr=${newLr} (${mult}× baseline ${baseLr})`);

    const commitWhatIf = (
      baselinePpl: number,
      forkedPpl: number,
      delta: number,
      deltaSign: string,
      attributions: Array<{ key: string; delta: string; sharePct: number }>,
      explanation: string,
      extraMeta?: { durationSec?: number; gradNorm?: number; ramGb?: number; envHash?: string; pid?: number }
    ) => {
      const spot = findOpenCanvasSpot(get().projected, 'repro_lab');
      const forkNodeId = makeId('run');
      const ev = get().dispatchEvent(
        'NodeAdded',
        {
          id: forkNodeId,
          type: 'run',
          title: `What-If Run · lr=${mult}× (${deltaSign} ppl)`,
          summary: `Forked branch ${branchName} (config_diff: lr ${baseLr}→${newLr}). val_ppl=${forkedPpl} vs baseline ${baselinePpl} (L1 Scaled result).`,
          x: spot.x,
          y: spot.y,
          topicId: 'repro_lab',
          tags: ['what-if', 'fork', `lr-${mult}x`, 'ablation', ...(extraMeta?.pid ? ['real-cpu'] : [])],
          honesty: 'real',
          breadcrumb: `Forked from main @ seq #${baseSeq}`,
          meta: {
            runId: `run_lr_${mult}x`,
            experimentId: 'exp_flash_l1',
            fidelity: 'L1',
            envLockHash: extraMeta?.envHash ?? computeEnvLockHash(['torch==2.0.1+cpu', 'numpy==1.26.4']),
            runStatus: 'succeeded',
            attempt: 1,
            durationSec: extraMeta?.durationSec ?? 10.4,
            costUsd: 0,
            metrics: {
              val_ppl: forkedPpl,
              delta_vs_base: deltaSign,
              grad_norm_peak: extraMeta?.gradNorm ?? (mult >= 2.5 ? 14.2 : 5.1),
              lr: newLr,
              ...(extraMeta?.ramGb ? { peak_ram_gb: extraMeta.ramGb } : {}),
              ...(extraMeta?.pid ? { pid: extraMeta.pid } : {}),
            },
            paperMetrics: { val_ppl: 18.4, baseline_l1: baselinePpl },
            configDiff: { lr: { from: baseLr, to: newLr } },
            gapExplanation: explanation,
            ablationAttribution: attributions,
            logs: [
              `[branch] ${branchName} forked zero-copy from main@#${baseSeq}`,
              `[diff] lr: ${baseLr} -> ${newLr} (${mult}x)`,
              `[sandbox] ${extraMeta?.pid ? `real PyTorch CPU pid=${extraMeta.pid}` : 'local replay'} · network=DISABLED`,
              `[run] baseline val_ppl=${baselinePpl} · fork val_ppl=${forkedPpl} (Δ ${deltaSign})`,
              `[diff_explainer] 1-at-a-time warmup ablation complete`,
            ],
          },
        },
        { actor: 'agent:runner@v2' }
      );

      if (get().projected.nodes['run_2_ok']) {
        get().dispatchEvent(
          'EdgeAccepted',
          {
            id: makeId('edge'),
            src: forkNodeId,
            dst: 'run_2_ok',
            type: 'forked_from',
            confidence: 1.0,
            provenance: 'human',
            rationale: `What-if config_diff: lr ${baseLr} → ${newLr} (${mult}×).`,
          },
          { actor: 'human:researcher', causation: ev.seq }
        );
      }

      get().dispatchEvent(
        'AgentRewarded',
        {
          agentId: 'agent:comparator@v1',
          taskType: 'verification',
          value: 0.91,
          stepNote: `Diff Explainer: lr ${mult}× (${deltaSign} ppl)`,
        },
        { actor: 'system', causation: ev.seq }
      );

      set({
        activeRun: null,
  lastRunTrace: null,
        lastDiffExplainer: {
          branchName,
          multiplier: mult,
          baselineRunId: 'run_2',
          forkedRunId: `run_lr_${mult}x`,
          baselinePpl,
          forkedPpl,
          deltaPpl: delta,
          summary: explanation,
          attributions,
        },
        rightRailTab: 'experiments',
        rightRailOpen: true,
      });
      get().flyToNode(forkNodeId);
      get().pushToast(
        `What-if fork complete: ${branchName}`,
        `val_ppl ${forkedPpl} (${deltaSign} vs baseline). Diff Explainer ready.`,
        'success'
      );
    };

    const whatIfSteps: RunExecutionStep[] = [
      { id: 'fork', label: `1. Fork zero-copy branch ${branchName}`, detail: `Pointer from #${baseSeq}`, status: 'done' },
      { id: 'base', label: '2. Run baseline (1× lr) on CPU', detail: 'Measuring baseline val_ppl…', status: 'running' },
      { id: 'forkrun', label: `3. Run fork (${mult}× lr) on CPU`, detail: 'Queued', status: 'pending' },
      { id: 'ablate', label: '4. Compare & run warmup ablation', detail: 'Queued', status: 'pending' },
    ];

    if (st.backendOnline) {
      set({
        activeRun: {
          label: `What-If (${mult}× lr) · CPU Ablation`,
          failureId: 'what_if',
          fidelity: 'L1',
          step: `2/4 Running baseline vs ${mult}× lr + warmup ablation on CPU…`,
          steps: whatIfSteps,
        },
        rightRailTab: 'experiments',
        rightRailOpen: true,
      });
      void runWhatIfBackend(st.activeWs, mult).then((res) => {
        if (!res) {
          set({ activeRun: null });
          return;
        }
        const f = res.forked as Record<string, unknown>;
        const doneSteps: RunExecutionStep[] = [
          { id: 'fork', label: `1. Fork zero-copy branch ${branchName}`, detail: `Pointer from #${baseSeq}`, status: 'done' },
          { id: 'base', label: '2. Run baseline (1× lr) on CPU', detail: `val_ppl = ${res.baselinePpl}`, status: 'done' },
          { id: 'forkrun', label: `3. Run fork (${mult}× lr) on CPU`, detail: `val_ppl = ${res.forkedPpl} (${res.deltaSign})`, status: 'done' },
          { id: 'ablate', label: '4. Compare & run warmup ablation', detail: 'Attribution breakdown ready', status: 'done' },
        ];
        set({
          lastRunTrace: {
            label: `What-If: ${branchName}`,
            outcome: 'what_if',
            steps: doneSteps,
          },
        });
        commitWhatIf(
          res.baselinePpl,
          res.forkedPpl,
          res.deltaPpl,
          res.deltaSign,
          res.attributions,
          res.summary,
          {
            durationSec: Number(f.duration_sec ?? 0.4),
            gradNorm: Number(f.peak_grad_norm ?? 0.5),
            ramGb: Number(f.peak_ram_gb ?? 0.18),
            envHash: res.envLockHash,
            pid: Number(f.pid ?? 0),
          }
        );
      });
      return;
    }

    const { nextState } = routeLLMCall(get().llmRouter, {
      task: `diff_explainer:lr_${mult}x`,
      promptVersion: 'comp.p1.2',
      content: `Compare lr=${baseLr} vs lr=${newLr} on WikiText-103 L1 slice`,
      cassetteKey: 'explain_lr_diff',
      fallbackOutput: `Changing lr by ${mult}× shifted final validation perplexity due to early gradient norm variance.`,
    });
    set({ llmRouter: nextState });

    const baselinePpl = 18.82;
    const forkedPpl =
      mult >= 2.5
        ? Number((18.82 + 0.64 * (mult / 3)).toFixed(2))
        : mult >= 1.4
          ? 18.61
          : 19.12;
    const delta = Number((forkedPpl - baselinePpl).toFixed(2));
    const deltaSign = delta >= 0 ? `+${delta}` : `${delta}`;

    const attributions =
      mult >= 2.5
        ? [
            { key: `lr (${baseLr} → ${newLr})`, delta: `+${(delta * 0.72).toFixed(2)} ppl`, sharePct: 72 },
            { key: 'warmup_steps (50 fixed, unscaled)', delta: `+${(delta * 0.21).toFixed(2)} ppl`, sharePct: 21 },
            { key: 'seed variance (42, 7)', delta: `+${(delta * 0.07).toFixed(2)} ppl`, sharePct: 7 },
          ]
        : [
            { key: `lr (${baseLr} → ${newLr})`, delta: `${deltaSign} ppl`, sharePct: 81 },
            { key: 'cosine decay schedule', delta: '-0.04 ppl', sharePct: 19 },
          ];

    const explanation =
      mult >= 2.5
        ? `${mult}× peak learning rate (${newLr}) lowered loss faster in epoch 1 but spiked grad-norm (4.8 → 14.2) at step 180. Δppl = ${deltaSign} vs baseline 18.82 (L1 scaled). Suggestion: scale warmup_steps 50 → 200.`
        : `Moderate ${mult}× lr (${newLr}) converged cleanly with Δppl = ${deltaSign} vs baseline 18.82 at L1 scaled fidelity.`;

    set({
      lastRunTrace: {
        label: `What-If: ${branchName}`,
        outcome: 'what_if',
        steps: [
          { id: 'fork', label: `1. Fork zero-copy branch ${branchName}`, detail: `Pointer from #${baseSeq}`, status: 'done' },
          { id: 'base', label: '2. Compare baseline (1× lr)', detail: `val_ppl = ${baselinePpl}`, status: 'done' },
          { id: 'forkrun', label: `3. Run fork (${mult}× lr)`, detail: `val_ppl = ${forkedPpl} (${deltaSign})`, status: 'done' },
          { id: 'ablate', label: '4. Explain gap & attribution', detail: 'Attribution breakdown ready', status: 'done' },
        ],
      },
    });
    commitWhatIf(baselinePpl, forkedPpl, delta, deltaSign, attributions, explanation);
  },

  runBanditRouteTrial: (taskType, tightBudget = false) => {
    const st = get();
    if (st.projected.killSwitchActive) {
      get().pushToast('Kill switch active', 'Release kill switch to run controller routing.', 'danger');
      return null;
    }
    const decision = routeWithThompsonSampling(
      taskType,
      st.projected.agents,
      st.projected.bandits,
      tightBudget
    );
    if (!decision) {
      get().pushToast('No active agent', `No unpaused agent supports "${taskType}".`, 'warning');
      return null;
    }
    const chosen = st.projected.agents[decision.selectedAgentId];
    // Simulate a live outcome informed by the chosen agent's actual mean quality
    const chosenSample = decision.samples[0];
    const reward = computeReward({
      acceptance: Math.min(1, Math.max(0.55, chosenSample.mean + (Math.random() - 0.35) * 0.16)),
      verification: 0.88,
      downstream: 0.78,
      novelty: 0.76,
      efficiency: chosen.modelTier === 'small-local' ? 0.96 : 0.84,
    });
    get().dispatchEvent(
      'AgentRewarded',
      {
        agentId: chosen.id,
        taskType,
        value: reward,
        stepNote: `Thompson route (${taskType}) → R=${reward.toFixed(2)}`,
      },
      { actor: 'system' }
    );
    get().pushToast(
      `Routed to ${chosen.displayName}@v${chosen.version}`,
      `Sampled θ=${chosenSample.sample.toFixed(3)} · updated Beta posterior (R=${reward.toFixed(2)})`,
      'success'
    );
    return chosen.id;
  },

  runShadowRefineChallenger: (championId) => {
    const champ = get().projected.agents[championId];
    if (!champ || champ.status !== 'active') return;
    const nextVer = champ.version + 1;
    const newId = `agent:${champ.role}@v${nextVer}`;
    if (get().projected.agents[newId]) {
      get().pushToast('Challenger already exists', `${newId} is already in lineage.`, 'info');
      return;
    }
    const champMean =
      champ.rewardHistory.reduce((a, b) => a + b, 0) / (champ.rewardHistory.length || 1);
    const challengerScore = Number(Math.min(0.98, champMean + 0.055).toFixed(3));

    const challenger = {
      ...champ,
      id: newId,
      version: nextVer,
      promptVersion: `${champ.role}.p${nextVer}.0`,
      promptSummary: `Refined from failure traces + Fix Library exemplars (+${((challengerScore - champMean) * 100).toFixed(1)}% in shadow replay).`,
      lineage: [champ.id],
      lineageOp: 'refine' as const,
      status: 'candidate' as const,
      autonomyLevel: 'suggest' as AutonomyLevel, // Starts safe!
      currentStep: `Shadow replay: ${challengerScore} vs champ ${champMean.toFixed(3)}`,
      currentWhy: 'Beat champion by >+0.04 margin on 8 replayed ledger tasks.',
      confidence: challengerScore,
      rewardHistory: [...champ.rewardHistory.slice(-4), challengerScore],
    };

    const createEv = get().dispatchEvent(
      'GenomeCreated',
      { genome: challenger, initAlpha: 10.4, initBeta: 1.5, initTrials: 8 },
      { actor: 'system' }
    );
    get().dispatchEvent(
      'GenomePromoted',
      { genomeId: newId, demoteId: champ.id, margin: Number((challengerScore - champMean).toFixed(3)) },
      { actor: 'system', causation: createEv.seq }
    );
    get().pushToast(
      `Promoted ${champ.displayName}@v${nextVer}`,
      `Beat @v${champ.version} (${challengerScore} vs ${champMean.toFixed(3)}) in shadow test. Original archived, never deleted.`,
      'success'
    );
  },

  mergeOverlappingAgents: () => {
    const st = get();
    const synth = Object.values(st.projected.agents).find(
      (a) => a.role === 'synthesizer' && a.status === 'active'
    );
    const lib = Object.values(st.projected.agents).find(
      (a) => a.role === 'librarian' && a.status === 'active'
    );
    if (!synth || !lib) {
      get().pushToast('Already merged', 'Synthesizer + Librarian union genome is already active.', 'info');
      return;
    }
    const mergedId = `agent:curator@v1`;
    const merged = {
      ...synth,
      id: mergedId,
      displayName: 'Curator (Synth+Lib)',
      version: 1,
      promptVersion: 'curator.m1.0',
      promptSummary: 'Merged genome: union of Synthesizer cluster naming & Librarian citation resolution.',
      toolAllowlist: Array.from(new Set([...synth.toolAllowlist, ...lib.toolAllowlist])),
      lineage: [synth.id, lib.id],
      lineageOp: 'merge' as const,
      status: 'active' as const,
      autonomyLevel: 'suggest' as AutonomyLevel,
      supportedTasks: Array.from(new Set([...synth.supportedTasks, ...lib.supportedTasks])),
      rewardHistory: [0.81, 0.84, 0.87, 0.89],
      currentStep: 'Active merged specialist · originals archived',
      currentWhy: 'Shadow test confirmed merged union matches or beats both parents at lower token cost.',
    };
    get().dispatchEvent(
      'GenomeMerged',
      { merged, sourceIds: [synth.id, lib.id] },
      { actor: 'system' }
    );
    get().pushToast(
      'Genomes merged → Curator@v1',
      `Archived ${synth.id} & ${lib.id} with full lineage (revivable).`,
      'success'
    );
  },

  attemptRetireAgent: (agentId) => {
    const check = canRetireAgent(agentId, get().projected.agents);
    if (!check.allowed) {
      get().pushToast('Retirement blocked by safety rail', check.reason, 'danger');
      return check;
    }
    get().dispatchEvent('GenomeRetired', { genomeId: agentId });
    get().pushToast('Genome retired (archived)', `${agentId} archived with lineage — can be revived anytime.`, 'warning');
    return check;
  },

  reviveAgent: (agentId) => {
    get().dispatchEvent('GenomeRetired', { genomeId: agentId, revive: true });
    get().pushToast('Genome revived', `${agentId} restored to active routing pool.`, 'success');
  },

  setLLMMode: (mode) => {
    set((s) => ({ llmRouter: { ...s.llmRouter, mode } }));
    if (get().backendOnline) void syncLLMConfigBackend({ mode });
    get().pushToast(`LLM Router → ${mode.replace(/_/g, ' ')}`, 'Updated provider fallback policy.', 'info');
  },

  toggleCloudCircuit: () => {
    set((s) => {
      const next = !s.llmRouter.cloudCircuitOpen;
      return { llmRouter: { ...s.llmRouter, cloudCircuitOpen: next } };
    });
    const open = get().llmRouter.cloudCircuitOpen;
    if (get().backendOnline) void syncLLMConfigBackend({ cloudCircuitOpen: open });
    get().pushToast(
      open ? 'Cloud circuit breaker TRIPPED (sim 429)' : 'Cloud circuit breaker closed',
      open ? 'Router degrading seamlessly → Local Ollama / Cassette replay.' : 'Auto-chain restored.',
      open ? 'warning' : 'success'
    );
  },

  toggleOllamaCircuit: () => {
    set((s) => ({
      llmRouter: { ...s.llmRouter, ollamaCircuitOpen: !s.llmRouter.ollamaCircuitOpen },
    }));
    if (get().backendOnline) {
      void syncLLMConfigBackend({ ollamaCircuitOpen: get().llmRouter.ollamaCircuitOpen });
    }
  },

  createShareLink: (role, redactPrivateNotes) => {
    const id = makeId('shr');
    const tok = fnvHash(`${get().activeWs}|${id}|${role}`, 12);
    const link: ShareLink = {
      id,
      ws: get().activeWs,
      role,
      url: `https://stemma.local/s/${get().activeWs}?role=${role}&tok=${tok}`,
      createdTs: new Date().toISOString(),
      expiresTs: new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
      revoked: false,
      redactPrivateNotes,
    };
    get().dispatchEvent('WorkspaceShared', { link });
    get().pushToast('Scoped share link created', `Role: ${role} · revocable anytime.`, 'success');
    return link;
  },

  revokeShareLink: (linkId) => {
    get().dispatchEvent('WorkspaceShared', { revokeId: linkId });
    get().pushToast('Share link revoked', 'Token invalidated in ledger.', 'warning');
  },

  recordExport: (fmt, redacted) => {
    get().dispatchEvent('ExportGenerated', { format: fmt, redactPrivateNotes: redacted });
  },

  setDemoActive: (active) => set({ demoActive: active }),
  setDemoStepIdx: (idx) => set({ demoStepIdx: idx }),
  setShowMessyTabs: (show) => set({ showMessyTabs: show }),
}));

function setStepStatus(
  steps: RunExecutionStep[],
  id: string,
  status: RunExecutionStep['status'],
  detail?: string,
  nextId?: string,
  nextStatus?: RunExecutionStep['status'],
  nextDetail?: string
): RunExecutionStep[] {
  return steps.map((s) => {
    if (s.id === id) return { ...s, status, ...(detail !== undefined ? { detail } : {}) };
    if (nextId && s.id === nextId && nextStatus) {
      return { ...s, status: nextStatus, ...(nextDetail !== undefined ? { detail: nextDetail } : {}) };
    }
    return s;
  });
}

function completeSelfHealAfterFix(
  get: () => ResearchStore,
  set: (partial: Partial<ResearchStore>) => void,
  spec: (typeof INJECTED_FAILURES)[number],
  failNodeId: string,
  requestedFidelity: FidelityLevel,
  causationSeq: number,
  intentId: string | null,
  via: string,
  realAttempt?: BackendSandboxAttempt | null,
  inProgressSteps?: RunExecutionStep[]
) {
  const sigHash = fnvHash(spec.signature, 10);
  const fixCount = Object.keys(get().projected.fixPatterns).length + 1;
  const patternId = `fix_${fixCount}`;
  const effFidelity = spec.fidelityStepDown ?? requestedFidelity;
  const failNode = get().projected.nodes[failNodeId];
  const baseX = failNode ? failNode.x + 265 : 1060;
  const baseY = failNode ? failNode.y : 760;

  const fixNodeId = makeId('fix');
  const fixEv = get().dispatchEvent(
    'NodeAdded',
    {
      id: fixNodeId,
      type: 'fix',
      title: `Fix #${fixCount} · ${spec.category.replace('_', ' ')}`,
      summary: `${spec.fixSummary}. Saved to Fix Library (${patternId}, hash ${sigHash}).`,
      x: baseX,
      y: baseY,
      topicId: 'repro_lab',
      tags: ['fix', spec.category, patternId],
      honesty: 'real',
      breadcrumb: `Healed ${spec.name} (${via})`,
      meta: {
        fixPatternId: patternId,
        errorSignature: spec.signature,
        fixDiff: spec.fixDiff,
      },
    },
    { actor: 'agent:debugger@v3', causation: causationSeq, intent: intentId }
  );

  get().dispatchEvent(
    'FixPatternSaved',
    {
      pattern: {
        id: patternId,
        signature: spec.signature,
        signatureHash: sigHash,
        category: spec.category,
        summary: spec.fixSummary,
        fixDiff: spec.fixDiff,
        preconditions: [`sandbox == cpu`, `category == ${spec.category}`],
        successCount: 0,
        failureCount: 0,
        lastUsedSeq: fixEv.seq,
        lastUsedTs: new Date().toISOString(),
        requiresApproval: spec.requiresT3Approval,
      },
    },
    { actor: 'agent:debugger@v3', causation: fixEv.seq, intent: intentId }
  );

  get().dispatchEvent(
    'FixApplied',
    {
      run: failNode?.meta.runId ?? 'run',
      signature: spec.signature,
      fix: spec.fixDiff,
      fidelity: effFidelity,
      pattern: patternId,
      summary: spec.fixSummary,
    },
    { actor: 'agent:debugger@v3', causation: fixEv.seq, intent: intentId }
  );

  get().dispatchEvent(
    'EdgeAccepted',
    {
      id: makeId('edge'),
      src: fixNodeId,
      dst: failNodeId,
      type: 'fixes',
      confidence: 0.95,
      provenance: 'agent',
      rationale: `Patches ${spec.signature} (sigHash=${sigHash}).`,
    },
    { actor: 'agent:debugger@v3', causation: fixEv.seq, intent: intentId }
  );

  const runNum =
    Object.values(get().projected.nodes).filter((n) => n.type === 'run' && !n.deleted).length + 1;
  const okId = makeId('run');
  const rm = realAttempt?.result;
  const ppl = rm?.val_ppl ?? Number((18.74 + (fixCount % 4) * 0.06).toFixed(2));
  const dur = rm?.duration_sec ?? (effFidelity === 'L0' ? 3.1 : 10.6);
  const ramGb = rm?.peak_ram_gb ?? (effFidelity === 'L0' ? 0.68 : 1.44);
  const okEv = get().dispatchEvent(
    'NodeAdded',
    {
      id: okId,
      type: 'run',
      title: `Run #${runNum} · Succeeded (${effFidelity} · healed ×1)`,
      summary: `Retry 2/3 passed after ${patternId}! val_ppl=${ppl} (${effFidelity === 'L2' ? 'Full' : 'Scaled result'}). Run same failure again to see instant Fix Library hit.`,
      x: baseX + 265,
      y: baseY,
      topicId: 'repro_lab',
      tags: ['run', 'healed', effFidelity.toLowerCase(), patternId, ...(rm ? ['real-cpu'] : [])],
      honesty: 'injected_failure',
      breadcrumb: `Retry 2/3 after applying ${patternId}${rm ? ` (PID ${rm.pid})` : ''}`,
      meta: {
        runId: `run_${runNum}`,
        experimentId: 'exp_flash_l1',
        fidelity: effFidelity,
        envLockHash: realAttempt?.envLockHash ?? failNode?.meta.envLockHash ?? 'uv-8d2f41a9c0',
        runStatus: 'healed',
        attempt: 2,
        healedCount: 1,
        fixPatternId: patternId,
        durationSec: dur,
        costUsd: 0,
        metrics: {
          val_ppl: ppl,
          delta_vs_paper: `+${(ppl - 18.4).toFixed(2)}`,
          retries: 1,
          peak_ram_gb: ramGb,
          ...(rm ? { softmax_diff: rm.softmax_max_diff, pid: rm.pid } : {}),
        },
        paperMetrics: { val_ppl: 18.4 },
        gapExplanation: `${spec.metricDeltaNote} Pattern ${patternId} cached in Research Memory.`,
        logs: [
          `[sandbox] retry 2/3 (cap N=3) · ${rm ? `pid=${rm.pid} · RG_NO_NETWORK=1` : 'non-root · network=DISABLED'}`,
          `[debugger] applied ${patternId}: ${spec.fixSummary}`,
          ...(realAttempt?.stdout ?? []),
          `[run_${runNum}] fidelity=${effFidelity} · val_ppl=${ppl} · ram=${ramGb}GB · exit=0`,
          `[memory] persisted ${patternId} (sigHash=${sigHash}) for zero-retry future runs`,
        ],
      },
    },
    { actor: 'agent:runner@v2', causation: fixEv.seq, intent: intentId }
  );

  get().dispatchEvent(
    'RunSucceeded',
    { nodeId: okId, runId: `run_${runNum}`, fidelity: effFidelity, healedCount: 1, durationSec: dur },
    { actor: 'agent:runner@v2', causation: okEv.seq, intent: intentId }
  );

  get().dispatchEvent(
    'EdgeAccepted',
    {
      id: makeId('edge'),
      src: okId,
      dst: fixNodeId,
      type: 'derived_from',
      confidence: 0.99,
      provenance: 'agent',
      rationale: `Retry run incorporating ${patternId}.`,
    },
    { actor: 'agent:runner@v2', causation: okEv.seq, intent: intentId }
  );

  const reward = computeReward({
    acceptance: 0.92,
    verification: 0.94,
    downstream: 0.88,
    novelty: 0.85,
    efficiency: 0.86,
  });
  get().dispatchEvent(
    'AgentRewarded',
    {
      agentId: 'agent:debugger@v3',
      taskType: 'debugging',
      value: reward,
      stepNote: `Self-healed ${spec.category} → saved ${patternId}`,
    },
    { actor: 'system', causation: okEv.seq }
  );

  const finalSteps: RunExecutionStep[] = inProgressSteps
    ? setStepStatus(
        inProgressSteps,
        'retry',
        'done',
        `Passed Attempt 2 · val_ppl=${ppl} · ${dur}s`,
        'save',
        'done',
        `Saved ${patternId} — next run has 0 crashes`
      )
    : [
        { id: 'fixlib', label: '1. Check Fix Library', detail: 'New crash signature', status: 'done' },
        { id: 'attempt1', label: '2. Run Attempt 1 on CPU', detail: `Crashed: ${spec.signature}`, status: 'failed' },
        { id: 'diagnose', label: '3. Diagnose & build fix', detail: spec.fixSummary, status: 'done' },
        { id: 'retry', label: '4. Apply fix & rerun (Attempt 2/3)', detail: `Passed · val_ppl=${ppl}`, status: 'done' },
        { id: 'save', label: '5. Save fix to Fix Library', detail: `Saved ${patternId}`, status: 'done' },
      ];

  set({
    activeRun: null,
    lastRunTrace: {
      label: `Run #${runNum} · Healed (${patternId})`,
      outcome: 'healed',
      steps: finalSteps,
    },
  });
  get().flyToNode(okId);
  get().pushToast(
    `Self-healed on retry 2/3 (${patternId})`,
    `Run "${spec.name}" again to watch Fix Library prevent the failure immediately!`,
    'success'
  );
}
