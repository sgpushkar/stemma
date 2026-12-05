import React, { useMemo } from 'react';
import {
  ArrowRight,
  Check,
  Layers,
  Pin,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { FIDELITY_META, HonestyPill, NODE_TYPE_META, VERDICT_META } from './nodeVisuals';

export const TopicView: React.FC = () => {
  const {
    projected,
    selectedTopicId,
    setSelectedTopicId,
    selectedNodeId,
    selectNode,
    typeFilter,
    acceptGhostEdge,
    rejectGhostEdge,
    reclusterTopics,
    setViewMode,
    flyToNode,
  } = useResearchStore();

  const topics = Object.values(projected.topics);
  const currentTopic = projected.topics[selectedTopicId] ?? topics[0];

  const activeNodes = useMemo(
    () => Object.values(projected.nodes).filter((n) => !n.deleted),
    [projected.nodes]
  );

  const clusterNodes = useMemo(() => {
    if (!currentTopic) return [];
    return activeNodes.filter(
      (n) =>
        n.topicId === currentTopic.id &&
        (typeFilter === 'all' || n.type === typeFilter)
    );
  }, [activeNodes, currentTopic, typeFilter]);

  const clusterIds = useMemo(() => new Set(clusterNodes.map((n) => n.id)), [clusterNodes]);

  // One-hop neighbor bridges outside this topic cluster (§6)
  const neighborBridges = useMemo(() => {
    const out: Array<{
      edge: (typeof projected.edges)[string];
      localNode: (typeof activeNodes)[number];
      remoteNode: (typeof activeNodes)[number];
    }> = [];
    for (const e of Object.values(projected.edges)) {
      if (e.state === 'rejected') continue;
      const srcIn = clusterIds.has(e.src);
      const dstIn = clusterIds.has(e.dst);
      if (srcIn === dstIn) continue; // strictly 1-hop cross-cluster bridges
      const localId = srcIn ? e.src : e.dst;
      const remoteId = srcIn ? e.dst : e.src;
      const localNode = projected.nodes[localId];
      const remoteNode = projected.nodes[remoteId];
      if (!localNode || !remoteNode || remoteNode.deleted) continue;
      out.push({ edge: e, localNode, remoteNode });
    }
    return out;
  }, [projected.edges, projected.nodes, clusterIds]);

  const internalGhosts = useMemo(() => {
    return Object.values(projected.edges).filter(
      (e) => e.state === 'ghost' && clusterIds.has(e.src) && clusterIds.has(e.dst)
    );
  }, [projected.edges, clusterIds]);

  if (!currentTopic) return null;

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F6F5F1] px-6 py-5">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Topic selector strip */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {topics.map((t) => {
              const count = activeNodes.filter((n) => n.topicId === t.id).length;
              const active = t.id === currentTopic.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSelectedTopicId(t.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[12.5px] font-medium transition-all ${
                    active
                      ? 'bg-white border-[#18181B] text-[#18181B] shadow-card'
                      : 'bg-white/60 border-[#E5E3DC] text-zinc-600 hover:bg-white'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: t.color }}
                  />
                  <span>{t.label}</span>
                  <span className="font-mono-num text-[10.5px] text-zinc-400">{count}</span>
                </button>
              );
            })}
          </div>
          <button
            onClick={reclusterTopics}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E3DC] hover:border-zinc-300 text-[12px] text-zinc-700"
          >
            <Layers className="w-3.5 h-3.5 text-[#3B4EE8]" />
            Recluster (Leiden)
          </button>
        </div>

        {/* Cluster editorial header */}
        <div
          className="rounded-xl bg-white border border-[#E5E3DC] p-5 shadow-card"
          style={{ borderTopWidth: 3, borderTopColor: currentTopic.color }}
        >
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-500">
                Topic Cluster · named by {currentTopic.namedBy}
                {currentTopic.purityEstimate && (
                  <span className="ml-2 text-emerald-700">
                    purity ~{Math.round(currentTopic.purityEstimate * 100)}%
                  </span>
                )}
              </div>
              <h1 className="font-serif-editorial text-3xl text-[#18181B] mt-0.5">
                {currentTopic.label}
              </h1>
              <p className="text-[13px] text-zinc-600 mt-1 max-w-2xl">
                {currentTopic.description}
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono-num text-center">
              <div className="px-3 py-1.5 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC]">
                <div className="text-[16px] font-semibold text-[#18181B]">{clusterNodes.length}</div>
                <div className="text-[9.5px] text-zinc-500 uppercase">in cluster</div>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC]">
                <div className="text-[16px] font-semibold text-[#3B4EE8]">{neighborBridges.length}</div>
                <div className="text-[9.5px] text-zinc-500 uppercase">1-hop links</div>
              </div>
            </div>
          </div>
        </div>

        {/* Cluster Member Nodes */}
        <section className="space-y-2.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-500 px-0.5">
            Member Nodes ({clusterNodes.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {clusterNodes.map((node) => {
              const meta = NODE_TYPE_META[node.type];
              const Icon = meta.Icon;
              const isSelected = selectedNodeId === node.id;
              const verdict = node.type === 'claim' ? VERDICT_META[node.meta.verdict ?? 'untested'] : null;
              const fidelity = node.meta.fidelity ? FIDELITY_META[node.meta.fidelity] : null;
              return (
                <div
                  key={node.id}
                  onClick={() => selectNode(node.id, true)}
                  className={`p-3.5 rounded-xl bg-white border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                    isSelected
                      ? 'border-[#3B4EE8] ring-2 ring-[#3B4EE8]/18 shadow-card-hover'
                      : 'border-[#E5E3DC] hover:border-zinc-300 shadow-card'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium uppercase"
                        style={{ backgroundColor: meta.bg, color: meta.color }}
                      >
                        <Icon className="w-3 h-3" />
                        {meta.label}
                      </span>
                      <div className="flex items-center gap-1">
                        <HonestyPill tag={node.honesty} compact />
                        {node.pinned && <Pin className="w-3 h-3 text-zinc-400" />}
                      </div>
                    </div>
                    <h3 className="text-[13px] font-semibold text-[#18181B] leading-snug">
                      {node.title}
                    </h3>
                    <p className="text-[11.5px] text-zinc-600 leading-relaxed line-clamp-3">
                      {node.summary}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0EEE8]">
                    <div className="flex items-center gap-1 flex-wrap">
                      {verdict && (
                        <span className={`px-1.5 py-0.5 rounded-full border text-[9.5px] font-medium ${verdict.pill}`}>
                          {verdict.label}
                        </span>
                      )}
                      {fidelity && (
                        <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono ${fidelity.pill}`}>
                          {fidelity.short}
                        </span>
                      )}
                      {(node.meta.healedCount ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-teal-200 bg-teal-50 text-teal-800 text-[9.5px] font-mono">
                          <Wrench className="w-2.5 h-2.5" />
                          ×{node.meta.healedCount}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewMode('graph');
                        window.setTimeout(() => flyToNode(node.id), 50);
                      }}
                      className="text-[10.5px] font-medium text-[#3B4EE8] hover:underline shrink-0"
                    >
                      Locate →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Internal Ghost Links if any */}
        {internalGhosts.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3B4EE8] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Intra-Cluster Ghost Suggestions ({internalGhosts.length})
            </h2>
            <div className="space-y-2">
              {internalGhosts.map((e) => (
                <div
                  key={e.id}
                  className="p-3 rounded-xl bg-white border border-dashed border-indigo-300 flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="text-[12px] text-zinc-700 min-w-0">
                    <span className="font-medium text-[#18181B]">{projected.nodes[e.src]?.title}</span>
                    <span className="mx-1.5 font-mono text-[10.5px] text-[#3B4EE8]">—{e.type} ({e.confidence.toFixed(2)})→</span>
                    <span className="font-medium text-[#18181B]">{projected.nodes[e.dst]?.title}</span>
                    <div className="text-[11px] text-zinc-500 mt-0.5">{e.rationale}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => acceptGhostEdge(e.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#15803D] text-white text-[11.5px] font-medium hover:bg-emerald-800"
                    >
                      <Check className="w-3 h-3" /> Accept
                    </button>
                    <button
                      onClick={() => rejectGhostEdge(e.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-[#BE123C] text-[11.5px] hover:bg-rose-50"
                    >
                      <X className="w-3 h-3" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 1-Hop Neighbor Bridges (§6: Topic View = one cluster + one-hop neighbors) */}
        <section className="space-y-2.5 pb-6">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-500 px-0.5">
            One-Hop Neighbor Bridges ({neighborBridges.length})
          </h2>
          {neighborBridges.length === 0 ? (
            <div className="p-4 rounded-xl bg-white border border-[#E5E3DC] text-[12.5px] text-zinc-500">
              No cross-cluster links yet.
            </div>
          ) : (
            <div className="space-y-2">
              {neighborBridges.map(({ edge, localNode, remoteNode }) => {
                const remoteTopic = projected.topics[remoteNode.topicId];
                const isGhost = edge.state === 'ghost';
                return (
                  <div
                    key={edge.id}
                    className={`p-3 rounded-xl bg-white border flex items-center justify-between gap-3 flex-wrap ${
                      isGhost ? 'border-dashed border-indigo-300' : 'border-[#E5E3DC]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-wrap text-[12px]">
                      <button
                        onClick={() => selectNode(localNode.id, true)}
                        className="font-medium text-[#18181B] hover:text-[#3B4EE8] text-left"
                      >
                        {localNode.title.slice(0, 38)}
                        {localNode.title.length > 38 ? '…' : ''}
                      </button>
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          isGhost
                            ? 'bg-indigo-50 text-[#3B4EE8] border border-dashed border-indigo-300'
                            : 'bg-zinc-100 text-zinc-600'
                        }`}
                      >
                        {isGhost && 'ghost · '}
                        {edge.type} · {edge.confidence.toFixed(2)}
                        <ArrowRight className="w-2.5 h-2.5" />
                      </span>
                      <button
                        onClick={() => {
                          setSelectedTopicId(remoteNode.topicId);
                          selectNode(remoteNode.id, true);
                        }}
                        className="inline-flex items-center gap-1.5 font-medium text-zinc-700 hover:text-[#18181B]"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: remoteTopic?.color ?? '#71717A' }}
                        />
                        <span>{remoteNode.title.slice(0, 38)}</span>
                        <span className="text-[10px] text-zinc-400">
                          ({remoteTopic?.label ?? remoteNode.topicId})
                        </span>
                      </button>
                    </div>

                    {isGhost && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => acceptGhostEdge(edge.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#15803D] text-white text-[11px] font-medium hover:bg-emerald-800"
                        >
                          <Check className="w-3 h-3" /> Accept
                        </button>
                        <button
                          onClick={() => rejectGhostEdge(edge.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-200 text-[#BE123C] text-[11px] hover:bg-rose-50"
                        >
                          <X className="w-3 h-3" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
