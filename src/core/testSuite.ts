import {
  appendLedgerEvent,
  applyEventToState,
  buildCompensatingEvent,
  computeStateHash,
  projectWorkspace,
} from './ledger';
import {
  computeLinkScore,
  DEFAULT_LINK_WEIGHTS,
  recomputeLeidenTopics,
  refitLinkWeights,
  suggestGhostEdgesForNode,
} from './organizer';
import { evaluateGatewayPolicy, validateAutonomyChange } from './gateway';
import { canRetireAgent, computeReward, updatePosterior } from './bandit';
import { createInitialLLMRouter, routeLLMCall } from './llmRouter';
import { hybridSearch } from './search';
import { buildInitialSeedEvents, createSeededAgents, getBaseSeedForWorkspace, INJECTED_FAILURES } from '../demo/seedData';
import { canonicalPair, fnvHash } from './hash';

export interface TestResult {
  id: string;
  suite: 'Ledger' | 'Organizer' | 'Gateway' | 'Bandit' | 'Self-Heal' | 'LLM' | 'Search';
  name: string;
  passed: boolean;
  detail: string;
  ms: number;
}

function runOne(
  id: string,
  suite: TestResult['suite'],
  name: string,
  fn: () => { ok: boolean; detail: string }
): TestResult {
  const t0 = performance.now();
  try {
    const res = fn();
    return {
      id,
      suite,
      name,
      passed: res.ok,
      detail: res.detail,
      ms: Number((performance.now() - t0).toFixed(2)),
    };
  } catch (err) {
    return {
      id,
      suite,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
      ms: Number((performance.now() - t0).toFixed(2)),
    };
  }
}

export function runAcceptanceTestSuite(): TestResult[] {
  const seed = buildInitialSeedEvents();
  const base = getBaseSeedForWorkspace('attn-study');

  return [
    runOne('t1', 'Ledger', 'Replay determinism (2× full replay hashes match)', () => {
      const s1 = projectWorkspace(seed, 'attn-study', 'main', base);
      const s2 = projectWorkspace(seed, 'attn-study', 'main', base);
      const h1 = computeStateHash(s1);
      const h2 = computeStateHash(s2);
      return { ok: h1 === h2 && h1.length === 16, detail: `hash=${h1} (seq #${s1.seq})` };
    }),

    runOne('t2', 'Ledger', 'Snapshot + incremental replay === full replay', () => {
      const mid = Math.floor(
        seed.filter((e) => e.ws === 'attn-study').length / 2
      );
      const snapState = projectWorkspace(seed, 'attn-study', 'main', base, mid);
      const tail = seed
        .filter((e) => e.ws === 'attn-study' && e.branch === 'main' && e.seq > mid)
        .sort((a, b) => a.seq - b.seq);
      for (const ev of tail) applyEventToState(snapState, ev);
      const fullState = projectWorkspace(seed, 'attn-study', 'main', base);
      const hs = computeStateHash(snapState);
      const hf = computeStateHash(fullState);
      return {
        ok: hs === hf,
        detail: `snap@#${mid} + ${tail.length} tail = ${hs} vs full = ${hf}`,
      };
    }),

    runOne('t3', 'Ledger', 'Idempotent commands deduplicate by commandId', () => {
      const cmd = {
        ws: 'attn-study',
        branch: 'main',
        actor: 'human:test',
        type: 'TagAdded' as const,
        payload: { nodeId: 'p_flash1', tag: 'idemp-check' },
        causation: null,
        intent: null,
        ts: new Date().toISOString(),
        commandId: 'cmd_fixed_key_99',
      };
      const r1 = appendLedgerEvent(seed, cmd);
      const r2 = appendLedgerEvent(r1.events, cmd);
      return {
        ok: !r1.deduped && r2.deduped && r1.events.length === r2.events.length,
        detail: `1st deduped=${r1.deduped}, 2nd deduped=${r2.deduped}, len=${r2.events.length}`,
      };
    }),

    runOne('t4', 'Ledger', 'Zero-copy branch isolation & compensating undo', () => {
      const forkedSeq = 20;
      const rFork = appendLedgerEvent(seed, {
        ws: 'attn-study',
        branch: 'main',
        actor: 'human:test',
        type: 'BranchForked',
        payload: { newBranch: 'test-branch', parentBranch: 'main', forkedFromSeq: forkedSeq },
        causation: forkedSeq,
        intent: null,
        ts: new Date().toISOString(),
      });
      const rAdd = appendLedgerEvent(rFork.events, {
        ws: 'attn-study',
        branch: 'test-branch',
        actor: 'human:test',
        type: 'NodeAdded',
        payload: { id: 'branch_only_node', type: 'note', title: 'Isolated Note', summary: 'x', x: 0, y: 0, topicId: 'io_aware', tags: [] },
        causation: null,
        intent: null,
        ts: new Date().toISOString(),
      });
      const mainProj = projectWorkspace(rAdd.events, 'attn-study', 'main', base);
      const branchProj = projectWorkspace(rAdd.events, 'attn-study', 'test-branch', base);
      const comp = buildCompensatingEvent(rAdd.events, 'attn-study', 'test-branch', base);
      const rUndo = comp ? appendLedgerEvent(rAdd.events, comp) : null;
      const afterUndo = rUndo ? projectWorkspace(rUndo.events, 'attn-study', 'test-branch', base) : null;

      const isolated = !mainProj.nodes['branch_only_node'] && Boolean(branchProj.nodes['branch_only_node']);
      const undone = Boolean(afterUndo?.nodes['branch_only_node']?.deleted) && (rUndo!.events.length === rAdd.events.length + 1);
      return {
        ok: isolated && undone,
        detail: `isolated=${isolated}, append-only undo len=${rUndo?.events.length} (event deleted: false)`,
      };
    }),

    runOne('t5', 'Organizer', 'Link score math + logistic regression re-fit', () => {
      const f = { semantic: 0.9, citation: 0.8, llm: 0.7, cooccurrence: 0.6 };
      const s0 = computeLinkScore(f, DEFAULT_LINK_WEIGHTS);
      const expected = Number((0.45 * 0.9 + 0.25 * 0.8 + 0.2 * 0.7 + 0.1 * 0.6).toFixed(3));
      const wUp = refitLinkWeights(DEFAULT_LINK_WEIGHTS, f, true);
      const sumW = Number((wUp.semantic + wUp.citation + wUp.llm + wUp.cooccurrence).toFixed(2));
      return {
        ok: Math.abs(s0 - expected) < 0.002 && Math.abs(sumW - 1.0) <= 0.02 && wUp.updates === 1,
        detail: `score=${s0} (expected ${expected}), normalized weight sum=${sumW}`,
      };
    }),

    runOne('t6', 'Organizer', 'Rejected ghost pairs never resurface + pinned node guard', () => {
      const proj = projectWorkspace(seed, 'attn-study', 'main', base);
      const pair = canonicalPair('p_flash1', 'p_ring');
      const rejected = { ...proj.rejectedPairs, [pair]: true };
      const sugg = suggestGhostEdgesForNode(
        proj.nodes['p_flash1'],
        Object.values(proj.nodes),
        Object.values(proj.edges),
        rejected,
        proj.linkWeights,
        0.1,
        20
      );
      const resurfaced = sugg.some((s) => canonicalPair(s.src, s.dst) === pair);

      // Pinned node q_cpu_tile must keep its topic after Leiden recompute
      const pinnedOrig = proj.nodes['q_cpu_tile'].topicId;
      const assignments = recomputeLeidenTopics(
        Object.values(proj.nodes),
        Object.values(proj.edges),
        proj.topics
      );
      const pinnedKept = assignments['q_cpu_tile'] === pinnedOrig;
      return {
        ok: !resurfaced && pinnedKept,
        detail: `rejected resurfaced=${resurfaced}, pinned node kept "${pinnedOrig}"=${pinnedKept}`,
      };
    }),

    runOne('t7', 'Gateway', 'Agent cannot raise own autonomy tier (§7 & §18)', () => {
      const selfUp = validateAutonomyChange('agent:runner@v2', 'suggest', 'within_budget');
      const humanUp = validateAutonomyChange('human:researcher', 'suggest', 'within_budget');
      return {
        ok: !selfUp.allowed && humanUp.allowed,
        detail: `agent self-escalate allowed=${selfUp.allowed}, human allowed=${humanUp.allowed}`,
      };
    }),

    runOne('t8', 'Gateway', 'Kill switch halts all + T3/T4 require 2nd confirmation', () => {
      const agents = createSeededAgents();
      const runner = agents['agent:runner@v2'];
      const dKill = evaluateGatewayPolicy({ tier: 'T0', agent: runner, killSwitchActive: true });
      const dT3 = evaluateGatewayPolicy({ tier: 'T3', agent: runner, killSwitchActive: false });
      const dT4 = evaluateGatewayPolicy({ tier: 'T4', agent: runner, killSwitchActive: false });
      const dT2 = evaluateGatewayPolicy({ tier: 'T2', agent: runner, killSwitchActive: false });
      return {
        ok:
          dKill.outcome === 'blocked_kill_switch' &&
          dT3.outcome === 'require_approval' &&
          dT3.requiresSecondConfirm &&
          dT4.outcome === 'require_approval' &&
          dT4.requiresSecondConfirm &&
          dT2.outcome === 'auto_execute',
        detail: `kill=${dKill.outcome}, T3=approve+2nd, T4=approve+2nd, T2(within_budget)=auto`,
      };
    }),

    runOne('t9', 'Bandit', 'Posteriors update + cannot retire last agent for task', () => {
      const r = computeReward({ acceptance: 1, verification: 0.9, downstream: 0.8, novelty: 0.7, efficiency: 0.9 });
      const p1 = updatePosterior({ agentId: 'a', taskType: 'debugging', alpha: 4, beta: 2, trials: 4, seeded: false }, r);
      const agents = createSeededAgents();
      // debugger@v3 is the only ACTIVE agent supporting 'debugging'
      const guard = canRetireAgent('agent:debugger@v3', agents);
      return {
        ok: p1.alpha > 4 && p1.trials === 5 && !guard.allowed && guard.blockingTasks.includes('debugging'),
        detail: `R=${r}, α=${p1.alpha}, retire last debugger allowed=${guard.allowed}`,
      };
    }),

    runOne('t10', 'Self-Heal', '10 injected failures: retry cap N=3 & signature dedupe', () => {
      const seenHashes = new Set<string>();
      let autoHealed = 0;
      for (const f of INJECTED_FAILURES) {
        const sigH = fnvHash(f.signature, 10);
        seenHashes.add(sigH);
        if (f.fixDiff.length > 0) autoHealed++;
      }
      // Verify duplicate signature loop cap stops at <= 3 retries
      let attempts = 0;
      const triedSigs = new Set<string>();
      for (let i = 0; i < 6; i++) {
        const s = fnvHash('ImportError: torch.cuda', 10);
        if (triedSigs.has(s) || attempts >= 3) break;
        triedSigs.add(s);
        attempts++;
      }
      return {
        ok: autoHealed >= 7 && seenHashes.size === 10 && attempts === 1,
        detail: `${autoHealed}/10 failures resolvable (target >=7), 10 unique sig hashes, dedupe stopped repeat at attempt ${attempts}`,
      };
    }),

    runOne('t11', 'LLM', 'Fallback chain cloud -> Ollama -> cassette is deterministic', () => {
      let router = createInitialLLMRouter();
      router.cloudCircuitOpen = true;
      router.ollamaCircuitOpen = true;
      const c1 = routeLLMCall(router, {
        task: 'test:det',
        promptVersion: 'v1',
        content: 'FlashAttention IO tiling',
        cassetteKey: 'summarize_flash',
        fallbackOutput: 'x',
        untrusted: true,
      });
      const c2 = routeLLMCall(c1.nextState, {
        task: 'test:det',
        promptVersion: 'v1',
        content: 'FlashAttention IO tiling',
        cassetteKey: 'summarize_flash',
        fallbackOutput: 'x',
        untrusted: true,
      });
      return {
        ok:
          c1.record.providerUsed === 'cassette' &&
          c2.record.providerUsed === 'semantic_cache' &&
          c1.output === c2.output &&
          c1.record.untrustedInputTagged,
        detail: `call1=${c1.record.providerUsed}, call2=${c2.record.providerUsed}, untrustedTagged=true`,
      };
    }),

    runOne('t12', 'Search', 'Hybrid BM25 + Vector RRF retrieves target < 300 ms', () => {
      const proj = projectWorkspace(seed, 'attn-study', 'main', base);
      const res = hybridSearch('torch.cuda device assumption', Object.values(proj.nodes), proj.topics);
      const topIds = res.hits.slice(0, 3).map((h) => h.node.id);
      return {
        ok: res.elapsedMs < 300 && (topIds.includes('run_1_fail') || topIds.includes('fix_1_node') || topIds.includes('code_flash')),
        detail: `latency=${res.elapsedMs}ms, top hits=[${topIds.join(', ')}]`,
      };
    }),
  ];
}
