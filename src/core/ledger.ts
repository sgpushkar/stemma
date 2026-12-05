import type {
  AgentGenome,
  AutonomyLevel,
  BanditPosterior,
  BranchPointer,
  ClaimVerdict,
  EdgeType,
  FixPattern,
  GatewayIntent,
  LedgerEvent,
  LinkFeatures,
  ProjectedState,
  ResearchEdge,
  ResearchNode,
  ShareLink,
  SnapshotRecord,
  TaskType,
  TopicCluster,
} from '../types/graph';
import { canonicalPair, computeLocalEmbedding, fnvHash } from './hash';
import { DEFAULT_LINK_WEIGHTS, refitLinkWeights } from './organizer';
import { updatePosterior } from './bandit';

export interface LedgerBaseSeed {
  topics: Record<string, TopicCluster>;
  agents: Record<string, AgentGenome>;
  bandits: Record<string, BanditPosterior>;
  customCategories: Array<{ id: string; label: string; color: string }>;
  seededRewardCurve: ProjectedState['rewardCurve'];
}

export function upcastEvent(ev: LedgerEvent): LedgerEvent {
  // Event versioning with upcasters (§4)
  if (!ev.version || ev.version < 1) {
    return { ...ev, version: 1 };
  }
  return ev;
}

/**
 * Extracts all branch pointers known in a workspace (always contains `main`).
 */
export function collectBranches(events: LedgerEvent[], ws: string): BranchPointer[] {
  const map = new Map<string, BranchPointer>();
  map.set('main', {
    ws,
    name: 'main',
    parentBranch: null,
    forkedFromSeq: 0,
    createdTs: '2026-11-29T21:00:00Z',
    description: 'Primary research ledger track',
    color: '#3B4EE8',
  });

  const palette = ['#0D9488', '#D97706', '#7C3AED', '#BE123C', '#0284C7'];
  let idx = 0;

  for (const ev of events) {
    if (ev.ws !== ws) continue;
    if (ev.type === 'BranchForked') {
      const p = ev.payload as {
        newBranch: string;
        parentBranch: string;
        forkedFromSeq: number;
        description?: string;
        color?: string;
      };
      if (p.newBranch && !map.has(p.newBranch)) {
        map.set(p.newBranch, {
          ws,
          name: p.newBranch,
          parentBranch: p.parentBranch || ev.branch,
          forkedFromSeq: p.forkedFromSeq ?? ev.seq,
          createdTs: ev.ts,
          description: p.description,
          color: p.color || palette[idx % palette.length],
        });
        idx++;
      }
    }
  }
  return Array.from(map.values());
}

/**
 * Resolves the zero-copy event lineage for a branch up to `upToSeq`.
 * A branch is a pointer `{ws, parentBranch, forkedFromSeq}` — NEVER a copy of events!
 */
export function getBranchEventLineage(
  allEvents: LedgerEvent[],
  ws: string,
  branch: string,
  upToSeq?: number
): LedgerEvent[] {
  const branches = collectBranches(allEvents, ws);
  const byName = new Map(branches.map((b) => [b.name, b]));

  // Walk ancestor chain from root -> target branch
  const chain: BranchPointer[] = [];
  const visited = new Set<string>();
  let curr: BranchPointer | undefined = byName.get(branch) ?? byName.get('main');
  while (curr && !visited.has(curr.name)) {
    visited.add(curr.name);
    chain.unshift(curr);
    curr = curr.parentBranch ? byName.get(curr.parentBranch) : undefined;
  }

  const lineage: LedgerEvent[] = [];
  for (let i = 0; i < chain.length; i++) {
    const bp = chain[i];
    const nextChild = chain[i + 1];
    const maxForSegment = nextChild ? nextChild.forkedFromSeq : (upToSeq ?? Infinity);
    const minForSegment = i === 0 ? 0 : bp.forkedFromSeq;

    const seg = allEvents
      .filter(
        (e) =>
          e.ws === ws &&
          e.branch === bp.name &&
          e.seq > minForSegment &&
          e.seq <= maxForSegment
      )
      .sort((a, b) => a.seq - b.seq);

    for (const ev of seg) {
      if (upToSeq !== undefined && ev.seq > upToSeq) continue;
      lineage.push(ev);
    }
  }

  return lineage.sort((a, b) => a.seq - b.seq);
}

export function getMaxSeqForBranch(allEvents: LedgerEvent[], ws: string, branch: string): number {
  const lineage = getBranchEventLineage(allEvents, ws, branch);
  return lineage.length > 0 ? lineage[lineage.length - 1].seq : 0;
}

/**
 * Idempotent append to append-only ledger (§4).
 * Duplicate `commandId` inside the same (ws, branch) returns existing event with `deduped: true`.
 */
export function appendLedgerEvent(
  allEvents: LedgerEvent[],
  input: Omit<LedgerEvent, 'seq' | 'version'>
): { events: LedgerEvent[]; appended: LedgerEvent; deduped: boolean } {
  if (input.commandId) {
    const existing = allEvents.find(
      (e) => e.ws === input.ws && e.branch === input.branch && e.commandId === input.commandId
    );
    if (existing) {
      return { events: allEvents, appended: existing, deduped: true };
    }
  }

  const maxLineageSeq = getMaxSeqForBranch(allEvents, input.ws, input.branch);
  const branches = collectBranches(allEvents, input.ws);
  const bp = branches.find((b) => b.name === input.branch);
  const floorSeq = bp ? bp.forkedFromSeq : 0;
  const nextSeq = Math.max(maxLineageSeq, floorSeq) + 1;

  const ev: LedgerEvent = {
    ...input,
    seq: nextSeq,
    version: 1,
  };

  return {
    events: [...allEvents, ev],
    appended: ev,
    deduped: false,
  };
}

function cloneBase(base: LedgerBaseSeed): {
  topics: Record<string, TopicCluster>;
  agents: Record<string, AgentGenome>;
  bandits: Record<string, BanditPosterior>;
  customCategories: Array<{ id: string; label: string; color: string }>;
  rewardCurve: ProjectedState['rewardCurve'];
} {
  const topics: Record<string, TopicCluster> = {};
  for (const [k, v] of Object.entries(base.topics)) topics[k] = { ...v };

  const agents: Record<string, AgentGenome> = {};
  for (const [k, v] of Object.entries(base.agents)) {
    agents[k] = {
      ...v,
      budget: { ...v.budget },
      toolAllowlist: [...v.toolAllowlist],
      lineage: [...v.lineage],
      rewardHistory: [...v.rewardHistory],
      supportedTasks: [...v.supportedTasks],
    };
  }

  const bandits: Record<string, BanditPosterior> = {};
  for (const [k, v] of Object.entries(base.bandits)) bandits[k] = { ...v };

  return {
    topics,
    agents,
    bandits,
    customCategories: base.customCategories.map((c) => ({ ...c })),
    rewardCurve: base.seededRewardCurve.map((p) => ({ ...p })),
  };
}

/**
 * Pure single-event reducer applied during projection or incremental snapshot replay.
 */
export function applyEventToState(state: ProjectedState, rawEv: LedgerEvent): ProjectedState {
  const ev = upcastEvent(rawEv);
  const p = ev.payload as Record<string, unknown>;
  state.seq = ev.seq;

  switch (ev.type) {
    case 'NodeAdded': {
      const id = String(p.id);
      const title = String(p.title ?? 'Untitled');
      const summary = String(p.summary ?? '');
      const tags = Array.isArray(p.tags) ? (p.tags as string[]) : [];
      const textForEmbed = `${title} ${summary} ${tags.join(' ')} ${String(p.type ?? '')}`;
      const existingEmbed = Array.isArray(p.embedding) && p.embedding.length > 0
        ? (p.embedding as number[])
        : computeLocalEmbedding(textForEmbed);

      const node: ResearchNode = {
        id,
        ws: ev.ws,
        type: (p.type as ResearchNode['type']) ?? 'note',
        title,
        url: p.url ? String(p.url) : undefined,
        summary,
        x: Number(p.x ?? 0),
        y: Number(p.y ?? 0),
        topicId: String(p.topicId ?? Object.keys(state.topics)[0] ?? 'general'),
        tags: [...tags],
        category: p.category ? String(p.category) : undefined,
        status: (p.status as ResearchNode['status']) ?? 'enriched',
        pinned: Boolean(p.pinned ?? false),
        deleted: false,
        contentHash: p.contentHash ? String(p.contentHash) : fnvHash(textForEmbed, 12),
        embedding: existingEmbed,
        createdSeq: ev.seq,
        createdBy: ev.actor,
        untrusted: Boolean(p.untrusted ?? false),
        honesty: (p.honesty as ResearchNode['honesty']) ?? 'real',
        breadcrumb: p.breadcrumb ? String(p.breadcrumb) : undefined,
        notes: Array.isArray(p.notes) ? (p.notes as ResearchNode['notes']) : [],
        meta: p.meta ? { ...(p.meta as ResearchNode['meta']) } : {},
      };
      state.nodes[id] = node;
      break;
    }

    case 'NodeUpdated': {
      const id = String(p.id);
      const node = state.nodes[id];
      if (!node) break;
      const patch = (p.patch as Record<string, unknown>) ?? p;
      if (patch.title !== undefined) node.title = String(patch.title);
      if (patch.summary !== undefined) node.summary = String(patch.summary);
      if (patch.status !== undefined) node.status = patch.status as ResearchNode['status'];
      if (patch.topicId !== undefined) node.topicId = String(patch.topicId);
      if (patch.url !== undefined) node.url = String(patch.url);
      if (patch.deleted !== undefined) node.deleted = Boolean(patch.deleted);
      if (patch.meta && typeof patch.meta === 'object') {
        node.meta = { ...node.meta, ...(patch.meta as ResearchNode['meta']) };
      }
      if (patch.title !== undefined || patch.summary !== undefined) {
        node.embedding = computeLocalEmbedding(`${node.title} ${node.summary} ${node.tags.join(' ')}`);
        node.contentHash = fnvHash(`${node.title}|${node.summary}`, 12);
      }
      break;
    }

    case 'NodeDeleted': {
      const id = String(p.id);
      if (state.nodes[id]) {
        state.nodes[id].deleted = true;
      }
      break;
    }

    case 'NodeMoved': {
      const id = String(p.id);
      const node = state.nodes[id];
      if (node) {
        node.x = Number(p.x);
        node.y = Number(p.y);
      }
      break;
    }

    case 'NodePinned': {
      const id = String(p.id);
      const node = state.nodes[id];
      if (node) {
        node.pinned = Boolean(p.pinned);
      }
      break;
    }

    case 'NodeGrouped': {
      const ids = Array.isArray(p.nodeIds) ? (p.nodeIds as string[]) : [];
      const topicId = String(p.topicId);
      for (const id of ids) {
        if (state.nodes[id]) {
          state.nodes[id].topicId = topicId;
        }
      }
      break;
    }

    case 'NoteAdded': {
      const id = String(p.nodeId);
      const node = state.nodes[id];
      if (!node) break;
      if (p.removeNoteId) {
        node.notes = node.notes.filter((n) => n.id !== String(p.removeNoteId));
      } else {
        node.notes = [
          ...node.notes,
          {
            id: String(p.noteId ?? `note_${ev.seq}`),
            text: String(p.text ?? ''),
            author: ev.actor,
            ts: ev.ts,
            private: Boolean(p.private ?? false),
            seq: ev.seq,
          },
        ];
      }
      break;
    }

    case 'TagAdded': {
      const id = String(p.nodeId);
      const node = state.nodes[id];
      if (!node) break;
      const tag = String(p.tag ?? '').trim().toLowerCase();
      if (!tag) break;
      if (p.remove) {
        node.tags = node.tags.filter((t) => t !== tag);
      } else if (!node.tags.includes(tag)) {
        node.tags = [...node.tags, tag];
      }
      break;
    }

    case 'CategoryChanged': {
      if (p.newCategory && typeof p.newCategory === 'object') {
        const nc = p.newCategory as { id: string; label: string; color: string };
        if (!state.customCategories.some((c) => c.id === nc.id)) {
          state.customCategories = [...state.customCategories, nc];
        }
      }
      if (p.nodeId && state.nodes[String(p.nodeId)]) {
        state.nodes[String(p.nodeId)].category = p.category ? String(p.category) : undefined;
      }
      break;
    }

    case 'EdgeSuggested': {
      const id = String(p.id);
      const src = String(p.src);
      const dst = String(p.dst);
      const pairKey = canonicalPair(src, dst);
      if (p.clearRejection) {
        delete state.rejectedPairs[pairKey];
      }
      const edge: ResearchEdge = {
        id,
        ws: ev.ws,
        src,
        dst,
        type: (p.type as EdgeType) ?? 'related',
        confidence: Number(p.confidence ?? 0.72),
        provenance: (p.provenance as ResearchEdge['provenance']) ?? 'algorithm',
        state: (p.state as ResearchEdge['state']) ?? 'ghost',
        rationale: String(p.rationale ?? 'Suggested by hybrid similarity scorer.'),
        features: p.features as LinkFeatures | undefined,
        createdSeq: ev.seq,
      };
      state.edges[id] = edge;
      break;
    }

    case 'EdgeAccepted': {
      const id = String(p.edgeId ?? p.id);
      const edge = state.edges[id];
      if (edge) {
        edge.state = 'accepted';
        edge.decidedSeq = ev.seq;
        edge.decidedBy = ev.actor;
        if (p.trainWeights !== false && edge.features) {
          state.linkWeights = refitLinkWeights(state.linkWeights, edge.features, true);
        }
      } else if (p.src && p.dst) {
        state.edges[id] = {
          id,
          ws: ev.ws,
          src: String(p.src),
          dst: String(p.dst),
          type: (p.type as EdgeType) ?? 'related',
          confidence: Number(p.confidence ?? 1.0),
          provenance: (p.provenance as ResearchEdge['provenance']) ?? 'human',
          state: 'accepted',
          rationale: String(p.rationale ?? 'Manually linked by researcher.'),
          createdSeq: ev.seq,
          decidedSeq: ev.seq,
          decidedBy: ev.actor,
        };
      }
      break;
    }

    case 'EdgeRejected': {
      const id = String(p.edgeId ?? p.id);
      const edge = state.edges[id];
      if (edge) {
        edge.state = 'rejected';
        edge.decidedSeq = ev.seq;
        edge.decidedBy = ev.actor;
        state.rejectedPairs[canonicalPair(edge.src, edge.dst)] = true;
        if (p.trainWeights !== false && edge.features) {
          state.linkWeights = refitLinkWeights(state.linkWeights, edge.features, false);
        }
      }
      break;
    }

    case 'EdgeEdited': {
      const id = String(p.edgeId ?? p.id);
      const edge = state.edges[id];
      if (edge) {
        if (p.type) edge.type = p.type as EdgeType;
        if (p.rationale) edge.rationale = String(p.rationale);
        if (p.state) edge.state = p.state as ResearchEdge['state'];
        if (p.state === 'ghost') {
          delete state.rejectedPairs[canonicalPair(edge.src, edge.dst)];
        }
      }
      break;
    }

    case 'LinkWeightsUpdated': {
      if (p.weights && typeof p.weights === 'object') {
        state.linkWeights = { ...(p.weights as ProjectedState['linkWeights']) };
      }
      break;
    }

    case 'TopicsRecomputed': {
      const assignments = (p.assignments as Record<string, string>) ?? {};
      for (const [nodeId, topicId] of Object.entries(assignments)) {
        const node = state.nodes[nodeId];
        if (node && !node.pinned) {
          node.topicId = topicId;
        }
      }
      if (p.newTopics && typeof p.newTopics === 'object') {
        for (const [tid, tc] of Object.entries(p.newTopics as Record<string, TopicCluster>)) {
          state.topics[tid] = { ...tc };
        }
      }
      break;
    }

    case 'IntentProposed': {
      const intent = p.intent as GatewayIntent;
      if (intent?.id) {
        state.intents[intent.id] = { ...intent, createdSeq: ev.seq };
      }
      break;
    }

    case 'IntentApproved': {
      const id = String(p.intentId);
      const intent = state.intents[id];
      if (intent) {
        intent.state = 'approved';
        intent.resolvedSeq = ev.seq;
        intent.resolvedBy = ev.actor;
        intent.approvedVia = (p.via as GatewayIntent['approvedVia']) ?? 'web';
      }
      break;
    }

    case 'IntentRejected': {
      const id = String(p.intentId);
      const intent = state.intents[id];
      if (intent) {
        intent.state = 'rejected';
        intent.resolvedSeq = ev.seq;
        intent.resolvedBy = ev.actor;
        intent.approvedVia = (p.via as GatewayIntent['approvedVia']) ?? 'web';
      }
      break;
    }

    case 'IntentRedirected': {
      const id = String(p.intentId);
      const intent = state.intents[id];
      if (intent) {
        intent.state = 'redirected';
        intent.redirectInstruction = String(p.instruction ?? '');
        intent.resolvedSeq = ev.seq;
        intent.resolvedBy = ev.actor;
      }
      break;
    }

    case 'IntentExecuted': {
      const id = String(p.intentId);
      const intent = state.intents[id];
      if (intent) {
        intent.state = 'executed';
        intent.resolvedSeq = ev.seq;
      }
      break;
    }

    case 'AgentPaused': {
      const id = String(p.agentId);
      if (id === '*') {
        Object.values(state.agents).forEach((a) => {
          a.paused = true;
          a.currentStep = 'Paused by researcher';
        });
      } else if (state.agents[id]) {
        state.agents[id].paused = true;
        state.agents[id].currentStep = 'Paused by researcher';
      }
      break;
    }

    case 'AgentResumed': {
      const id = String(p.agentId);
      if (id === '*') {
        Object.values(state.agents).forEach((a) => {
          a.paused = false;
          a.currentStep = 'Idle — awaiting controller route';
        });
      } else if (state.agents[id]) {
        state.agents[id].paused = false;
        state.agents[id].currentStep = String(p.step ?? 'Active — monitoring workspace');
      }
      break;
    }

    case 'AutonomyChanged': {
      const id = String(p.agentId);
      if (state.agents[id] && p.autonomyLevel) {
        state.agents[id].autonomyLevel = p.autonomyLevel as AutonomyLevel;
      }
      break;
    }

    case 'KillSwitch': {
      const active = Boolean(p.active);
      state.killSwitchActive = active;
      if (active) {
        Object.values(state.agents).forEach((a) => {
          a.paused = true;
          a.currentStep = 'HALTED (Kill Switch)';
        });
      } else {
        Object.values(state.agents).forEach((a) => {
          a.paused = false;
          a.currentStep = 'Ready — leash restored';
        });
      }
      break;
    }

    case 'ExperimentCreated': {
      const agent = state.agents['agent:runner@v2'];
      if (agent) {
        agent.currentStep = `Spec created: ${String(p.title ?? p.experimentId)}`;
        agent.currentWhy = `Testing claim ${String(p.claimId ?? '')} at fidelity ${String(p.fidelity ?? 'L1')}.`;
      }
      break;
    }

    case 'RunStarted': {
      const runNodeId = String(p.nodeId ?? '');
      if (runNodeId && state.nodes[runNodeId]) {
        state.nodes[runNodeId].meta.runStatus = 'running';
      }
      const runner = state.agents['agent:runner@v2'];
      if (runner) {
        runner.currentStep = `Running ${String(p.runId ?? 'run')} (${String(p.fidelity ?? 'L1')})`;
        runner.currentWhy = `Executing inside no-network CPU sandbox (${String(p.envLockHash ?? 'uv-cache')}).`;
        runner.budget.minutesUsed = Number((runner.budget.minutesUsed + 0.4).toFixed(1));
      }
      break;
    }

    case 'RunFailed': {
      const runNodeId = String(p.nodeId ?? '');
      if (runNodeId && state.nodes[runNodeId]) {
        const rn = state.nodes[runNodeId];
        rn.meta.runStatus = 'failed';
        rn.meta.errorSignature = String(p.signature ?? 'UnknownError');
        if (Array.isArray(p.logs)) rn.meta.logs = p.logs as string[];
      }
      const dbg = state.agents['agent:debugger@v3'];
      if (dbg) {
        dbg.currentStep = `Classified: ${String(p.signature ?? 'error')}`;
        dbg.currentWhy = `Checking Fix Library hash ${String(p.signatureHash ?? '')} before retrying.`;
        dbg.confidence = 0.91;
      }
      break;
    }

    case 'FixApplied': {
      const dbg = state.agents['agent:debugger@v3'];
      if (dbg) {
        dbg.currentStep = `Applied patch ${String(p.pattern ?? 'fix')}`;
        dbg.currentWhy = String(p.summary ?? `Resolved ${String(p.signature ?? 'failure')} within retry cap N=3.`);
        dbg.confidence = 0.93;
        dbg.budget.tokensUsed += 420;
      }
      const patternId = String(p.pattern ?? '');
      if (patternId && state.fixPatterns[patternId]) {
        state.fixPatterns[patternId].successCount += 1;
        state.fixPatterns[patternId].lastUsedSeq = ev.seq;
        state.fixPatterns[patternId].lastUsedTs = ev.ts;
      }
      break;
    }

    case 'FixPatternSaved': {
      const fp = p.pattern as FixPattern;
      if (fp?.id) {
        state.fixPatterns[fp.id] = { ...fp, lastUsedSeq: ev.seq, lastUsedTs: ev.ts };
      }
      break;
    }

    case 'RunSucceeded': {
      const runNodeId = String(p.nodeId ?? '');
      if (runNodeId && state.nodes[runNodeId]) {
        const rn = state.nodes[runNodeId];
        rn.meta.runStatus = Number(p.healedCount ?? 0) > 0 ? 'healed' : 'succeeded';
        if (p.metrics) rn.meta.metrics = p.metrics as Record<string, number | string>;
        if (p.healedCount !== undefined) rn.meta.healedCount = Number(p.healedCount);
        if (p.durationSec !== undefined) rn.meta.durationSec = Number(p.durationSec);
        if (Array.isArray(p.logs)) rn.meta.logs = p.logs as string[];
      }
      const runner = state.agents['agent:runner@v2'];
      if (runner) {
        runner.currentStep = `Completed ${String(p.runId ?? 'run')} ✓`;
        runner.currentWhy = `Metrics recorded & linked to claim graph at fidelity ${String(p.fidelity ?? 'L1')}.`;
        runner.confidence = 0.94;
      }
      break;
    }

    case 'ResultComparedToPaper': {
      const claimNodeId = String(p.claimNodeId ?? '');
      if (claimNodeId && state.nodes[claimNodeId]) {
        state.nodes[claimNodeId].meta.verdict = (p.verdict as ClaimVerdict) ?? 'partial';
        if (p.confidence !== undefined) {
          state.nodes[claimNodeId].meta.confidence = Number(p.confidence);
        }
      }
      const cmp = state.agents['agent:comparator@v1'];
      if (cmp) {
        cmp.currentStep = `Verdict: ${String(p.verdict ?? 'partial')}`;
        cmp.currentWhy = String(p.explanation ?? 'Compared scaled CPU run against paper baseline.');
      }
      break;
    }

    case 'AgentRewarded': {
      const agentId = String(p.agentId);
      const taskType = (p.taskType as TaskType) ?? 'reading';
      const value = Number(p.value ?? 0.75);
      const agent = state.agents[agentId];
      if (agent) {
        agent.rewardHistory = [...agent.rewardHistory, value].slice(-18);
        if (p.stepNote) agent.currentStep = String(p.stepNote);
      }
      const bKey = `${agentId}::${taskType}`;
      const existing = state.bandits[bKey] ?? {
        agentId,
        taskType,
        alpha: 2,
        beta: 2,
        trials: 0,
        seeded: false,
      };
      state.bandits[bKey] = updatePosterior(existing, value);

      const lastStep =
        state.rewardCurve.length > 0 ? state.rewardCurve[state.rewardCurve.length - 1].step : 0;
      const prevBandit =
        state.rewardCurve.length > 0 ? state.rewardCurve[state.rewardCurve.length - 1].banditReward : 0.65;
      const smoothed = Number((prevBandit * 0.7 + value * 0.3).toFixed(3));
      const randBaseline = Number((0.52 + ((ev.seq % 7) - 3) * 0.015).toFixed(3));
      const curveSource: 'seeded' | 'live' = p.seeded ? 'seeded' : 'live';
      state.rewardCurve = [
        ...state.rewardCurve,
        {
          step: lastStep + 1,
          banditReward: smoothed,
          randomReward: randBaseline,
          source: curveSource,
          label: `${agent?.displayName ?? agentId} (${taskType})`,
        },
      ].slice(-36);
      break;
    }

    case 'GenomeCreated': {
      const g = p.genome as AgentGenome;
      if (g?.id) {
        state.agents[g.id] = {
          ...g,
          budget: { ...g.budget },
          toolAllowlist: [...g.toolAllowlist],
          lineage: [...g.lineage],
          rewardHistory: [...g.rewardHistory],
          supportedTasks: [...g.supportedTasks],
        };
        for (const t of g.supportedTasks) {
          const k = `${g.id}::${t}`;
          if (!state.bandits[k]) {
            state.bandits[k] = {
              agentId: g.id,
              taskType: t,
              alpha: Number(p.initAlpha ?? 4.2),
              beta: Number(p.initBeta ?? 1.8),
              trials: Number(p.initTrials ?? 3),
              seeded: false,
            };
          }
        }
      }
      break;
    }

    case 'GenomePromoted': {
      const id = String(p.genomeId);
      const retiredChampionId = p.demoteId ? String(p.demoteId) : undefined;
      if (state.agents[id]) {
        state.agents[id].status = 'active';
        state.agents[id].currentStep = 'Promoted after beating champion in shadow test';
      }
      if (retiredChampionId && state.agents[retiredChampionId]) {
        state.agents[retiredChampionId].status = 'retired';
        state.agents[retiredChampionId].currentStep = `Archived (superseded by ${id})`;
      }
      break;
    }

    case 'GenomeMerged': {
      const merged = p.merged as AgentGenome;
      const sourceIds = Array.isArray(p.sourceIds) ? (p.sourceIds as string[]) : [];
      if (merged?.id) {
        state.agents[merged.id] = {
          ...merged,
          budget: { ...merged.budget },
          toolAllowlist: [...merged.toolAllowlist],
          lineage: [...merged.lineage],
          rewardHistory: [...merged.rewardHistory],
          supportedTasks: [...merged.supportedTasks],
        };
        for (const t of merged.supportedTasks) {
          state.bandits[`${merged.id}::${t}`] = {
            agentId: merged.id,
            taskType: t,
            alpha: 7.5,
            beta: 1.9,
            trials: 7,
            seeded: false,
          };
        }
      }
      for (const sid of sourceIds) {
        if (state.agents[sid]) {
          state.agents[sid].status = 'retired';
          state.agents[sid].currentStep = `Archived (merged into ${merged?.id})`;
        }
      }
      break;
    }

    case 'GenomeRetired': {
      const id = String(p.genomeId);
      if (state.agents[id]) {
        state.agents[id].status = p.revive ? 'active' : 'retired';
        state.agents[id].currentStep = p.revive
          ? 'Revived from archive'
          : 'Archived with lineage (revivable)';
      }
      break;
    }

    case 'WorkspaceShared': {
      if (p.revokeId) {
        state.shareLinks = state.shareLinks.map((l) =>
          l.id === String(p.revokeId) ? { ...l, revoked: true } : l
        );
      } else if (p.link) {
        state.shareLinks = [p.link as ShareLink, ...state.shareLinks];
      }
      break;
    }

    case 'ExportGenerated': {
      state.lastExportTs = ev.ts;
      break;
    }

    case 'BranchForked': {
      // Handled by collectBranches
      break;
    }
  }

  return state;
}

/**
 * Deterministic full projection builder from append-only ledger events.
 */
export function projectWorkspace(
  allEvents: LedgerEvent[],
  ws: string,
  branch: string,
  base: LedgerBaseSeed,
  targetSeq?: number
): ProjectedState {
  const branches = collectBranches(allEvents, ws);
  const fullLineage = getBranchEventLineage(allEvents, ws, branch);
  const maxSeq = fullLineage.length > 0 ? fullLineage[fullLineage.length - 1].seq : 0;
  const effectiveSeq = targetSeq !== undefined ? Math.min(targetSeq, maxSeq) : maxSeq;

  const seeded = cloneBase(base);
  const state: ProjectedState = {
    ws,
    branch,
    seq: 0,
    maxSeq,
    nodes: {},
    edges: {},
    rejectedPairs: {},
    topics: seeded.topics,
    customCategories: seeded.customCategories,
    intents: {},
    agents: seeded.agents,
    bandits: seeded.bandits,
    fixPatterns: {},
    linkWeights: { ...DEFAULT_LINK_WEIGHTS },
    killSwitchActive: false,
    branches,
    shareLinks: [],
    rewardCurve: seeded.rewardCurve,
  };

  for (const ev of fullLineage) {
    if (ev.seq > effectiveSeq) break;
    applyEventToState(state, ev);
  }
  state.maxSeq = maxSeq;
  return state;
}

/**
 * Deterministic state fingerprint hash for verifying Snapshot+Replay === Full Replay (§18).
 */
export function computeStateHash(state: ProjectedState): string {
  const nodeSig = Object.values(state.nodes)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((n) => `${n.id}:${n.deleted ? 'D' : 'A'}:${Math.round(n.x)},${Math.round(n.y)}:${n.topicId}:${n.pinned ? 1 : 0}:${n.tags.join(',')}:${n.notes.length}:${n.meta.verdict ?? ''}:${n.meta.runStatus ?? ''}`)
    .join('|');
  const edgeSig = Object.values(state.edges)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => `${e.id}:${e.state}:${e.type}`)
    .join('|');
  const rejectedSig = Object.keys(state.rejectedPairs).sort().join(',');
  const fpSig = Object.values(state.fixPatterns)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((f) => `${f.id}:${f.successCount}`)
    .join(',');
  return fnvHash(`${state.seq}#${nodeSig}#${edgeSig}#${rejectedSig}#${fpSig}#${state.killSwitchActive}`, 16);
}

export function buildSnapshotRecord(state: ProjectedState): SnapshotRecord {
  const liveNodes = Object.values(state.nodes).filter((n) => !n.deleted).length;
  const liveEdges = Object.values(state.edges).filter((e) => e.state !== 'rejected').length;
  return {
    ws: state.ws,
    branch: state.branch,
    seq: state.seq,
    nodeCount: liveNodes,
    edgeCount: liveEdges,
    stateHash: computeStateHash(state),
    ts: new Date().toISOString(),
  };
}

/**
 * Builds a compensating event for Undo (§4: Undo = compensating event, NEVER delete history).
 */
export function buildCompensatingEvent(
  allEvents: LedgerEvent[],
  ws: string,
  branch: string,
  base: LedgerBaseSeed,
  actor = 'human:researcher'
): Omit<LedgerEvent, 'seq' | 'version'> | null {
  const branchOwnEvents = allEvents
    .filter((e) => e.ws === ws && e.branch === branch)
    .sort((a, b) => b.seq - a.seq);

  // Skip already-compensated events
  const compensated = new Set<number>();
  for (const e of branchOwnEvents) {
    if (e.compensatesSeq) compensated.add(e.compensatesSeq);
  }

  const undoableTypes = new Set([
    'NodeAdded',
    'NodeMoved',
    'NodePinned',
    'NodeDeleted',
    'EdgeAccepted',
    'EdgeRejected',
    'NoteAdded',
    'TagAdded',
    'KillSwitch',
    'AutonomyChanged',
    'AgentPaused',
    'AgentResumed',
  ]);

  const target = branchOwnEvents.find(
    (e) => !e.compensatesSeq && !compensated.has(e.seq) && undoableTypes.has(e.type)
  );
  if (!target) return null;

  const beforeState = projectWorkspace(allEvents, ws, branch, base, target.seq - 1);
  const p = target.payload as Record<string, unknown>;
  const ts = new Date().toISOString();

  switch (target.type) {
    case 'NodeAdded':
      return {
        ws,
        branch,
        actor,
        type: 'NodeDeleted',
        payload: { id: p.id, reason: `Undo seq #${target.seq}` },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    case 'NodeDeleted':
      return {
        ws,
        branch,
        actor,
        type: 'NodeUpdated',
        payload: { id: p.id, patch: { deleted: false } },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    case 'NodeMoved': {
      const prevNode = beforeState.nodes[String(p.id)];
      if (!prevNode) return null;
      return {
        ws,
        branch,
        actor,
        type: 'NodeMoved',
        payload: { id: p.id, x: prevNode.x, y: prevNode.y },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    }
    case 'NodePinned':
      return {
        ws,
        branch,
        actor,
        type: 'NodePinned',
        payload: { id: p.id, pinned: !Boolean(p.pinned) },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    case 'EdgeAccepted': {
      const eid = String(p.edgeId ?? p.id);
      const prev = beforeState.edges[eid];
      return {
        ws,
        branch,
        actor,
        type: 'EdgeEdited',
        payload: { edgeId: eid, state: prev ? prev.state : 'rejected' },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    }
    case 'EdgeRejected': {
      const eid = String(p.edgeId ?? p.id);
      return {
        ws,
        branch,
        actor,
        type: 'EdgeEdited',
        payload: { edgeId: eid, state: 'ghost' },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    }
    case 'NoteAdded':
      return {
        ws,
        branch,
        actor,
        type: 'NoteAdded',
        payload: { nodeId: p.nodeId, removeNoteId: p.noteId ?? `note_${target.seq}` },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    case 'TagAdded':
      return {
        ws,
        branch,
        actor,
        type: 'TagAdded',
        payload: { nodeId: p.nodeId, tag: p.tag, remove: !Boolean(p.remove) },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    case 'KillSwitch':
      return {
        ws,
        branch,
        actor,
        type: 'KillSwitch',
        payload: { active: !Boolean(p.active) },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    case 'AutonomyChanged': {
      const prevA = beforeState.agents[String(p.agentId)];
      if (!prevA) return null;
      return {
        ws,
        branch,
        actor,
        type: 'AutonomyChanged',
        payload: { agentId: p.agentId, autonomyLevel: prevA.autonomyLevel },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    }
    case 'AgentPaused':
      return {
        ws,
        branch,
        actor,
        type: 'AgentResumed',
        payload: { agentId: p.agentId },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    case 'AgentResumed':
      return {
        ws,
        branch,
        actor,
        type: 'AgentPaused',
        payload: { agentId: p.agentId },
        causation: target.seq,
        intent: null,
        ts,
        compensatesSeq: target.seq,
      };
    default:
      return null;
  }
}
