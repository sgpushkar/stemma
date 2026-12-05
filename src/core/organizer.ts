import type {
  EdgeType,
  LinkFeatures,
  LinkWeights,
  ResearchEdge,
  ResearchNode,
  TopicCluster,
} from '../types/graph';
import { canonicalPair, cosineSimilarity } from './hash';

export const DEFAULT_LINK_WEIGHTS: LinkWeights = {
  semantic: 0.45,
  citation: 0.25,
  llm: 0.2,
  cooccurrence: 0.1,
  bias: 0,
  updates: 0,
};

export function computeLinkScore(features: LinkFeatures, weights: LinkWeights): number {
  const sumW = weights.semantic + weights.citation + weights.llm + weights.cooccurrence || 1;
  const raw =
    (weights.semantic * features.semantic +
      weights.citation * features.citation +
      weights.llm * features.llm +
      weights.cooccurrence * features.cooccurrence) /
      sumW +
    weights.bias * 0.15;
  return Number(Math.max(0.05, Math.min(0.99, raw)).toFixed(3));
}

/**
 * Online logistic-regression step to re-fit link weights whenever a human
 * accepts (label=1) or rejects (label=0) a ghost edge. Keeps weights positive
 * and normalized to sum to 1.0 so the rationale display remains interpretable.
 */
export function refitLinkWeights(
  weights: LinkWeights,
  features: LinkFeatures,
  accepted: boolean,
  lr = 0.09
): LinkWeights {
  const pred = computeLinkScore(features, weights);
  const y = accepted ? 1 : 0;
  const err = y - pred;

  const s = Math.max(0.05, weights.semantic + lr * err * (features.semantic - 0.5));
  const c = Math.max(0.05, weights.citation + lr * err * (features.citation - 0.5));
  const l = Math.max(0.05, weights.llm + lr * err * (features.llm - 0.5));
  const o = Math.max(0.05, weights.cooccurrence + lr * err * (features.cooccurrence - 0.5));
  const total = s + c + l + o;

  return {
    semantic: Number((s / total).toFixed(3)),
    citation: Number((c / total).toFixed(3)),
    llm: Number((l / total).toFixed(3)),
    cooccurrence: Number((o / total).toFixed(3)),
    bias: Number(Math.max(-0.5, Math.min(0.5, weights.bias + lr * err * 0.4)).toFixed(3)),
    updates: weights.updates + 1,
  };
}

export interface SuggestedEdgeCandidate {
  src: string;
  dst: string;
  type: EdgeType;
  confidence: number;
  features: LinkFeatures;
  rationale: string;
}

function inferRelationType(a: ResearchNode, b: ResearchNode): EdgeType {
  if (a.type === 'fix' && b.type === 'run') return 'fixes';
  if (a.type === 'run' && b.type === 'experiment') return 'runs';
  if (a.type === 'result' && b.type === 'claim') return 'supports';
  if (a.type === 'claim' && b.type === 'paper') return 'derived_from';
  if (a.type === 'answer' && b.type === 'question') return 'answers';
  if (a.type === 'paper' && b.type === 'paper') return 'cites';
  if (a.type === 'code' && b.type === 'paper') return 'derived_from';
  if (a.type === 'note' && b.type === 'claim') return 'supports';
  return 'related';
}

function buildRationale(
  a: ResearchNode,
  b: ResearchNode,
  features: LinkFeatures,
  relType: EdgeType
): string {
  const sharedTags = a.tags.filter((t) => b.tags.includes(t));
  const tagNote =
    sharedTags.length > 0 ? `shared tags (${sharedTags.slice(0, 2).join(', ')})` : 'overlapping embedding space';
  const semPct = Math.round(features.semantic * 100);
  if (relType === 'cites') {
    return `High semantic alignment (${semPct}%) and citation proximity via ${tagNote}.`;
  }
  if (relType === 'derived_from') {
    return `Implementation/claim shares terminology (${semPct}%) and ${tagNote} with source.`;
  }
  if (relType === 'supports') {
    return `Metric terminology and ${tagNote} suggest supporting evidence (${semPct}% match).`;
  }
  return `kNN candidate with ${semPct}% semantic similarity and ${tagNote}.`;
}

/**
 * Generate candidate ghost edges for a newly ingested node (or full workspace scan).
 * Strictly excludes any previously rejected canonical pairs so they never resurface.
 */
export function suggestGhostEdgesForNode(
  target: ResearchNode,
  allNodes: ResearchNode[],
  existingEdges: ResearchEdge[],
  rejectedPairs: Record<string, boolean>,
  weights: LinkWeights,
  threshold = 0.42,
  maxSuggestions = 3
): SuggestedEdgeCandidate[] {
  const existingSet = new Set(existingEdges.map((e) => canonicalPair(e.src, e.dst)));
  const candidates: SuggestedEdgeCandidate[] = [];

  for (const other of allNodes) {
    if (other.id === target.id || other.deleted) continue;
    const key = canonicalPair(target.id, other.id);
    if (rejectedPairs[key]) continue; // Rule: rejected pairs never resurface
    if (existingSet.has(key)) continue;

    const sem = cosineSimilarity(target.embedding, other.embedding);
    const sharedTags = target.tags.filter((t) => other.tags.includes(t)).length;
    const sameTopic = target.topicId === other.topicId ? 0.25 : 0;
    const cite = Math.min(0.95, 0.2 + sharedTags * 0.22 + sameTopic);
    const llm = Math.min(0.95, sem * 0.78 + (sharedTags > 0 ? 0.16 : 0.05));
    const seqDelta = Math.abs((target.createdSeq || 0) - (other.createdSeq || 0));
    const cooc = seqDelta <= 12 ? 0.8 : seqDelta <= 30 ? 0.5 : 0.25;

    const features: LinkFeatures = {
      semantic: Number(sem.toFixed(2)),
      citation: Number(cite.toFixed(2)),
      llm: Number(llm.toFixed(2)),
      cooccurrence: Number(cooc.toFixed(2)),
    };

    const score = computeLinkScore(features, weights);
    if (score >= threshold) {
      const relType = inferRelationType(target, other);
      candidates.push({
        src: target.id,
        dst: other.id,
        type: relType,
        confidence: score,
        features,
        rationale: buildRationale(target, other, features, relType),
      });
    }
  }

  return candidates.sort((a, b) => b.confidence - a.confidence).slice(0, maxSuggestions);
}

/**
 * Leiden-style local modularity label propagation clustering over the
 * kNN semantic graph + accepted edges.
 * Pinned nodes are NEVER reassigned (Spec §6 & §18).
 */
export function recomputeLeidenTopics(
  nodes: ResearchNode[],
  edges: ResearchEdge[],
  topics: Record<string, TopicCluster>
): Record<string, string> {
  const active = nodes.filter((n) => !n.deleted);
  const topicIds = Object.keys(topics);
  if (topicIds.length === 0) return {};

  const assignment: Record<string, string> = {};
  for (const n of active) {
    assignment[n.id] = n.topicId && topics[n.topicId] ? n.topicId : topicIds[0];
  }

  // Build weighted adjacency from accepted edges + top-3 semantic kNN
  const adj: Record<string, Array<{ id: string; w: number }>> = {};
  for (const n of active) adj[n.id] = [];

  for (const e of edges) {
    if (e.state !== 'accepted') continue;
    if (!adj[e.src] || !adj[e.dst]) continue;
    adj[e.src].push({ id: e.dst, w: 1.5 * e.confidence });
    adj[e.dst].push({ id: e.src, w: 1.5 * e.confidence });
  }

  for (const a of active) {
    const sims = active
      .filter((b) => b.id !== a.id)
      .map((b) => ({ id: b.id, s: cosineSimilarity(a.embedding, b.embedding) }))
      .sort((x, y) => y.s - x.s)
      .slice(0, 3);
    for (const nb of sims) {
      if (nb.s > 0.32) {
        adj[a.id].push({ id: nb.id, w: nb.s });
      }
    }
  }

  // 4 refinement passes skipping pinned nodes
  for (let iter = 0; iter < 4; iter++) {
    for (const n of active) {
      if (n.pinned) continue; // Strict invariant: pinned nodes excluded from reclustering
      const scoreByTopic: Record<string, number> = {};
      // Small inertia to preserve stability
      scoreByTopic[assignment[n.id]] = 0.55;
      for (const nb of adj[n.id]) {
        const t = assignment[nb.id];
        scoreByTopic[t] = (scoreByTopic[t] || 0) + nb.w;
      }
      let bestTopic = assignment[n.id];
      let bestScore = -1;
      for (const [t, sc] of Object.entries(scoreByTopic)) {
        if (sc > bestScore) {
          bestScore = sc;
          bestTopic = t;
        }
      }
      assignment[n.id] = bestTopic;
    }
  }

  return assignment;
}

/**
 * Compute padded bounding/convex hull SVG geometry for a cluster of nodes.
 */
export interface HullGeometry {
  topicId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  count: number;
  path: string;
}

interface Pt {
  x: number;
  y: number;
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points: Pt[]): Pt[] {
  if (points.length <= 2) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const lower: Pt[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function smoothClosedHullPath(pts: Pt[]): string {
  if (pts.length === 0) return '';
  if (pts.length < 3) return '';
  const n = pts.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const mid1x = (p0.x + p1.x) / 2;
    const mid1y = (p0.y + p1.y) / 2;
    const mid2x = (p1.x + p2.x) / 2;
    const mid2y = (p1.y + p2.y) / 2;
    if (i === 0) {
      d += `M ${mid1x.toFixed(1)} ${mid1y.toFixed(1)} `;
    }
    d += `Q ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${mid2x.toFixed(1)} ${mid2y.toFixed(1)} `;
  }
  return d + 'Z';
}

export function computeTopicHulls(
  nodes: ResearchNode[],
  nodeWidth = 224,
  nodeHeight = 112,
  pad = 54
): HullGeometry[] {
  const byTopic: Record<string, ResearchNode[]> = {};
  for (const n of nodes) {
    if (n.deleted) continue;
    if (!byTopic[n.topicId]) byTopic[n.topicId] = [];
    byTopic[n.topicId].push(n);
  }

  const hulls: HullGeometry[] = [];
  for (const [topicId, list] of Object.entries(byTopic)) {
    if (list.length === 0) continue;
    const cornerPts: Pt[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of list) {
      const x1 = n.x - pad;
      const y1 = n.y - pad;
      const x2 = n.x + nodeWidth + pad;
      const y2 = n.y + nodeHeight + pad;
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
      cornerPts.push({ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 });
    }

    const hullPts = convexHull(cornerPts);
    const path = smoothClosedHullPath(hullPts);
    hulls.push({
      topicId,
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      count: list.length,
      path,
    });
  }
  return hulls;
}
