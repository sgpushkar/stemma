import type { ResearchNode, SearchHit, TopicCluster } from '../types/graph';
import { computeLocalEmbedding, cosineSimilarity } from './hash';

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export interface HybridSearchResult {
  hits: SearchHit[];
  elapsedMs: number;
  totalScanned: number;
}

export function hybridSearch(
  query: string,
  nodes: ResearchNode[],
  topics: Record<string, TopicCluster>,
  limit = 12
): HybridSearchResult {
  const t0 = performance.now();
  const active = nodes.filter((n) => !n.deleted);
  const q = query.trim();

  if (!q) {
    return {
      hits: active.slice(0, limit).map((node) => ({
        node,
        rrfScore: 0,
        bm25Score: 0,
        bm25Rank: null,
        vecScore: 0,
        vecRank: null,
        matchedIn: [],
        snippet: node.summary.slice(0, 120),
      })),
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
      totalScanned: active.length,
    };
  }

  const qTokens = tokenize(q);
  const qLower = q.toLowerCase();

  // Build corpus docs for BM25
  const docs = active.map((n) => {
    const topicLabel = topics[n.topicId]?.label ?? '';
    const notesText = n.notes.map((nt) => nt.text).join(' ');
    const errText = n.meta.errorSignature ?? '';
    const full = `${n.title} ${n.title} ${n.tags.join(' ')} ${topicLabel} ${n.summary} ${notesText} ${errText} ${n.type}`;
    const tokens = tokenize(full);
    const tf: Record<string, number> = {};
    for (const tok of tokens) tf[tok] = (tf[tok] || 0) + 1;
    return { node: n, tokens, tf, len: tokens.length, topicLabel, notesText, errText };
  });

  const N = docs.length || 1;
  const avgLen = docs.reduce((acc, d) => acc + d.len, 0) / N || 1;
  const k1 = 1.5;
  const b = 0.75;

  // Document frequency
  const df: Record<string, number> = {};
  for (const qt of new Set(qTokens)) {
    let count = 0;
    for (const d of docs) {
      if (d.tf[qt] || d.tokens.some((tok) => tok.includes(qt))) count++;
    }
    df[qt] = count;
  }

  // BM25 scoring
  const bm25List: Array<{ id: string; score: number; matchedIn: string[] }> = [];
  for (const d of docs) {
    let score = 0;
    const matched = new Set<string>();
    for (const qt of qTokens) {
      const idf = Math.log(1 + (N - (df[qt] || 0) + 0.5) / ((df[qt] || 0) + 0.5));
      let freq = d.tf[qt] || 0;
      if (freq === 0) {
        // Prefix/substring soft match bonus
        const partial = d.tokens.filter((t) => t.startsWith(qt) || t.includes(qt)).length;
        freq = partial * 0.55;
      }
      if (freq > 0) {
        score += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (d.len / avgLen))));
        if (d.node.title.toLowerCase().includes(qt)) matched.add('title');
        if (d.node.tags.some((t) => t.toLowerCase().includes(qt))) matched.add('tag');
        if (d.topicLabel.toLowerCase().includes(qt)) matched.add('topic');
        if (d.node.summary.toLowerCase().includes(qt)) matched.add('summary');
        if (d.notesText.toLowerCase().includes(qt)) matched.add('note');
        if (d.errText.toLowerCase().includes(qt)) matched.add('error');
        if (d.node.type.toLowerCase().includes(qt)) matched.add('type');
      }
    }
    // Exact phrase boost
    if (d.node.title.toLowerCase().includes(qLower)) score += 2.2;
    if (score > 0.01) {
      bm25List.push({ id: d.node.id, score, matchedIn: Array.from(matched) });
    }
  }
  bm25List.sort((a, b) => b.score - a.score);

  // Vector similarity scoring
  const qVec = computeLocalEmbedding(q);
  const vecList = active
    .map((n) => ({
      id: n.id,
      score: cosineSimilarity(qVec, n.embedding),
    }))
    .filter((v) => v.score > 0.16)
    .sort((a, b) => b.score - a.score);

  // Reciprocal Rank Fusion (k = 60)
  const K = 60;
  const bm25RankMap = new Map<string, { rank: number; score: number; matchedIn: string[] }>();
  bm25List.forEach((item, idx) => bm25RankMap.set(item.id, { rank: idx + 1, score: item.score, matchedIn: item.matchedIn }));

  const vecRankMap = new Map<string, { rank: number; score: number }>();
  vecList.forEach((item, idx) => vecRankMap.set(item.id, { rank: idx + 1, score: item.score }));

  const candidateIds = new Set([...bm25RankMap.keys(), ...vecRankMap.keys()]);
  const nodeMap = new Map(active.map((n) => [n.id, n]));

  const hits: SearchHit[] = [];
  for (const id of candidateIds) {
    const node = nodeMap.get(id);
    if (!node) continue;
    const bm = bm25RankMap.get(id);
    const vc = vecRankMap.get(id);
    const rrf = (bm ? 1 / (K + bm.rank) : 0) + (vc ? 1 / (K + vc.rank) : 0);
    // Filter pure low-signal vector noise if no bm25 hit
    if (!bm && vc && vc.score < 0.34) continue;
    hits.push({
      node,
      rrfScore: Number(rrf.toFixed(4)),
      bm25Score: bm ? Number(bm.score.toFixed(2)) : 0,
      bm25Rank: bm ? bm.rank : null,
      vecScore: vc ? Number(vc.score.toFixed(2)) : 0,
      vecRank: vc ? vc.rank : null,
      matchedIn: bm?.matchedIn.length ? bm.matchedIn : ['semantic'],
      snippet: node.summary.slice(0, 128),
    });
  }

  hits.sort((a, b) => b.rrfScore - a.rrfScore);

  return {
    hits: hits.slice(0, limit),
    elapsedMs: Number((performance.now() - t0).toFixed(2)),
    totalScanned: active.length,
  };
}

export interface ParsedNLCommand {
  id: string;
  label: string;
  description: string;
  action:
    | 'what_if_lr'
    | 'recluster'
    | 'run_cuda_repro'
    | 'open_ingest'
    | 'open_evolution'
    | 'open_phone'
    | 'open_export'
    | 'open_ledger'
    | 'toggle_kill'
    | 'start_demo'
    | 'view_graph'
    | 'view_topic'
    | 'view_list'
    | 'color_by_verdict'
    | 'color_by_type'
    | 'color_by_topic'
    | 'undo';
  param?: number | string;
}

export function matchNLCommands(query: string): ParsedNLCommand[] {
  const q = query.trim().toLowerCase();
  const catalog: Array<ParsedNLCommand & { keywords: string[] }> = [
    {
      id: 'cmd-whatif',
      label: 'What-if fork: learning rate 3× (rerun & Diff Explainer)',
      description: 'Forks zero-copy ledger branch what-if/lr-3x and compares vs baseline',
      action: 'what_if_lr',
      param: 3,
      keywords: ['what if', 'lr', '3x', 'learning rate', 'fork', 'branch', 'ablation'],
    },
    {
      id: 'cmd-repro',
      label: 'Run L1 reproduction with injected torch.cuda failure',
      description: 'Demonstrates self-healing debugger + Fix Library lookup',
      action: 'run_cuda_repro',
      keywords: ['run', 'reproduce', 'cuda', 'heal', 'experiment', 'failure', 'debug'],
    },
    {
      id: 'cmd-recluster',
      label: 'Group & recluster nodes by method (Leiden)',
      description: 'Runs kNN + modularity clustering (skips pinned nodes)',
      action: 'recluster',
      keywords: ['group', 'cluster', 'recluster', 'method', 'leiden', 'organize', 'topic'],
    },
    {
      id: 'cmd-ingest',
      label: 'Add source (URL, PDF, file, note, or 6 demo links)',
      description: 'Captures stub + breadcrumb and runs async enrichment pipeline',
      action: 'open_ingest',
      keywords: ['add', 'paste', 'url', 'pdf', 'ingest', 'new', 'note', 'paper', 'import'],
    },
    {
      id: 'cmd-phone',
      label: 'Open Remote Phone / Telegram Approval Simulator',
      description: 'Approve pending T3 intents with signed deep-link tokens',
      action: 'open_phone',
      keywords: ['phone', 'telegram', 'mobile', 'pwa', 'approve', 'remote', 'slack'],
    },
    {
      id: 'cmd-evolution',
      label: 'Open Agent Evolution & Bandit Heatmap',
      description: 'Thompson sampling posteriors, genome lineage tree, reward curve',
      action: 'open_evolution',
      keywords: ['evolution', 'bandit', 'genome', 'heatmap', 'reward', 'lineage', 'agent'],
    },
    {
      id: 'cmd-export',
      label: 'Export workspace (Markdown, PDF, BibTeX, JSON-LD)',
      description: 'Supports redacting private notes + scoped share links',
      action: 'open_export',
      keywords: ['export', 'markdown', 'pdf', 'bibtex', 'json', 'share', 'download'],
    },
    {
      id: 'cmd-ledger',
      label: 'Inspect Event Ledger & run Acceptance Tests',
      description: 'View immutable JSON events, snapshot check, LLM cassettes, test suite',
      action: 'open_ledger',
      keywords: ['ledger', 'event', 'test', 'cassette', 'audit', 'snapshot', 'llm'],
    },
    {
      id: 'cmd-demo',
      label: 'Start 5-Minute Guided Hackathon Demo',
      description: 'Walkthrough script from 0:00 (40 tabs) to 4:40 (pitch)',
      action: 'start_demo',
      keywords: ['demo', 'script', 'walkthrough', 'tour', 'pitch', 'tabs'],
    },
    {
      id: 'cmd-verdict',
      label: 'Color canvas by Claim Verdict (green / amber / red)',
      description: 'Highlights verified, partial, contradicted, untested claims',
      action: 'color_by_verdict',
      keywords: ['color', 'verdict', 'claim', 'verified', 'evidence'],
    },
    {
      id: 'cmd-kill',
      label: 'Toggle Global Agent Kill Switch',
      description: 'Halts all agent execution immediately and writes KillSwitch event',
      action: 'toggle_kill',
      keywords: ['kill', 'stop', 'halt', 'emergency', 'freeze', 'pause'],
    },
    {
      id: 'cmd-undo',
      label: 'Undo last action (compensating ledger event)',
      description: 'Appends compensating event without overwriting history',
      action: 'undo',
      keywords: ['undo', 'revert', 'rollback'],
    },
  ];

  // Dynamic lr multiplier extraction e.g. "what if lr is 2x" or "lr 5x"
  const lrMatch = q.match(/lr[^0-9]*([0-9]+(?:\.[0-9]+)?)\s*x/i);
  if (lrMatch) {
    const mult = parseFloat(lrMatch[1]);
    if (mult > 0 && mult <= 20) {
      catalog[0].param = mult;
      catalog[0].label = `What-if fork: learning rate ${mult}× (rerun & Diff Explainer)`;
      catalog[0].description = `Forks branch what-if/lr-${mult}x, reruns L1 experiment & explains gap`;
    }
  }

  if (!q) return catalog.slice(0, 6);

  return catalog
    .filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.keywords.some((kw) => q.includes(kw) || kw.includes(q))
    )
    .slice(0, 5);
}
