import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  LayoutGrid,
  Pin,
  Scale,
  Table2,
  Wrench,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { FIDELITY_META, HonestyPill, NODE_TYPE_META, VERDICT_META } from './nodeVisuals';

type SortKey = 'seq' | 'title' | 'type' | 'topic' | 'links';
type SubMode = 'table' | 'grid' | 'claims';

export const ListView: React.FC = () => {
  const {
    projected,
    typeFilter,
    selectedNodeId,
    selectNode,
    setViewMode,
    flyToNode,
    setRightRailTab,
  } = useResearchStore();

  const [subMode, setSubMode] = useState<SubMode>('table');
  const [sortKey, setSortKey] = useState<SortKey>('seq');
  const [sortAsc, setSortAsc] = useState(false);
  const [localFilter, setLocalFilter] = useState('');

  const linkCounts = useMemo(() => {
    const solid: Record<string, number> = {};
    const ghost: Record<string, number> = {};
    for (const e of Object.values(projected.edges)) {
      if (e.state === 'accepted') {
        solid[e.src] = (solid[e.src] ?? 0) + 1;
        solid[e.dst] = (solid[e.dst] ?? 0) + 1;
      } else if (e.state === 'ghost') {
        ghost[e.src] = (ghost[e.src] ?? 0) + 1;
        ghost[e.dst] = (ghost[e.dst] ?? 0) + 1;
      }
    }
    return { solid, ghost };
  }, [projected.edges]);

  const rows = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    const list = Object.values(projected.nodes).filter((n) => {
      if (n.deleted) return false;
      if (typeFilter !== 'all' && n.type !== typeFilter) return false;
      if (q) {
        const hay = `${n.title} ${n.summary} ${n.tags.join(' ')} ${n.type} ${n.createdBy}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'seq') cmp = a.createdSeq - b.createdSeq;
      else if (sortKey === 'title') cmp = a.title.localeCompare(b.title);
      else if (sortKey === 'type') cmp = a.type.localeCompare(b.type);
      else if (sortKey === 'topic') cmp = a.topicId.localeCompare(b.topicId);
      else if (sortKey === 'links') {
        cmp = (linkCounts.solid[a.id] ?? 0) - (linkCounts.solid[b.id] ?? 0);
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [projected.nodes, typeFilter, localFilter, sortKey, sortAsc, linkCounts]);

  const claims = useMemo(
    () => Object.values(projected.nodes).filter((n) => !n.deleted && n.type === 'claim'),
    [projected.nodes]
  );

  const runs = useMemo(
    () => Object.values(projected.nodes).filter((n) => !n.deleted && n.type === 'run'),
    [projected.nodes]
  );

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortAsc(!sortAsc);
    else {
      setSortKey(k);
      setSortAsc(k === 'title' || k === 'type');
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F6F5F1] px-6 py-5">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Controls strip */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#EFECE6] border border-[#E5E3DC]">
            {[
              { id: 'table' as SubMode, label: 'Table', Icon: Table2 },
              { id: 'grid' as SubMode, label: 'Grid', Icon: LayoutGrid },
              { id: 'claims' as SubMode, label: `Claim–Evidence (${claims.length})`, Icon: Scale },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setSubMode(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] font-medium transition-all ${
                  subMode === id
                    ? 'bg-white text-[#18181B] shadow-xs'
                    : 'text-zinc-600 hover:text-[#18181B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {subMode !== 'claims' && (
              <input
                value={localFilter}
                onChange={(e) => setLocalFilter(e.target.value)}
                placeholder="Filter rows…"
                className="h-[32px] px-3 rounded-lg bg-white border border-[#E5E3DC] text-[12px] focus:outline-none focus:border-[#3B4EE8] w-52"
              />
            )}
            <span className="text-[11px] font-mono-num text-zinc-500">
              {rows.length} nodes
            </span>
          </div>
        </div>

        {/* TABLE VIEW */}
        {subMode === 'table' && (
          <div className="bg-white rounded-xl border border-[#E5E3DC] shadow-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E3DC] bg-[#FBFBF9] text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500">
                  <th className="py-2.5 px-3 w-[72px]">
                    <button onClick={() => toggleSort('seq')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                      Seq <ArrowUpDown className="w-2.5 h-2.5" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 w-[105px]">
                    <button onClick={() => toggleSort('type')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                      Type <ArrowUpDown className="w-2.5 h-2.5" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3">
                    <button onClick={() => toggleSort('title')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                      Title & Summary <ArrowUpDown className="w-2.5 h-2.5" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 w-[165px]">
                    <button onClick={() => toggleSort('topic')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                      Topic <ArrowUpDown className="w-2.5 h-2.5" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 w-[135px]">Status / Verdict</th>
                  <th className="py-2.5 px-3 w-[85px] text-right">
                    <button onClick={() => toggleSort('links')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                      Links <ArrowUpDown className="w-2.5 h-2.5" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 w-[80px] text-right">Canvas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EEE8] text-[12px]">
                {rows.map((n) => {
                  const meta = NODE_TYPE_META[n.type];
                  const Icon = meta.Icon;
                  const topic = projected.topics[n.topicId];
                  const isSel = selectedNodeId === n.id;
                  const verdict = n.type === 'claim' ? VERDICT_META[n.meta.verdict ?? 'untested'] : null;
                  const fidelity = n.meta.fidelity ? FIDELITY_META[n.meta.fidelity] : null;
                  const sCount = linkCounts.solid[n.id] ?? 0;
                  const gCount = linkCounts.ghost[n.id] ?? 0;

                  return (
                    <tr
                      key={n.id}
                      onClick={() => selectNode(n.id, true)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-[#EEF0FD]/75' : 'hover:bg-[#FBFBF9]'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono-num text-[11px] text-zinc-500">
                        #{n.createdSeq}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium uppercase"
                          style={{ backgroundColor: meta.bg, color: meta.color }}
                        >
                          <Icon className="w-2.5 h-2.5" />
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 max-w-md">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-[#18181B] truncate">{n.title}</span>
                          {n.pinned && <Pin className="w-3 h-3 text-zinc-400 shrink-0" />}
                          <HonestyPill tag={n.honesty} compact />
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5">{n.summary}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-700">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: topic?.color ?? '#71717A' }}
                          />
                          <span className="truncate max-w-[130px]">{topic?.label ?? n.topicId}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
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
                          {!verdict && !fidelity && (
                            <span className="text-[10.5px] font-mono text-zinc-400">{n.status}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[11px]">
                        <span className="text-zinc-700">{sCount}</span>
                        {gCount > 0 && (
                          <span className="ml-1 text-[#3B4EE8]" title="Ghost edge suggestions">
                            +{gCount}g
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewMode('graph');
                            window.setTimeout(() => flyToNode(n.id), 40);
                          }}
                          className="text-[11px] font-medium text-[#3B4EE8] hover:underline"
                        >
                          Fly →
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* GRID VIEW */}
        {subMode === 'grid' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pb-6">
            {rows.map((n) => {
              const meta = NODE_TYPE_META[n.type];
              const Icon = meta.Icon;
              const topic = projected.topics[n.topicId];
              const isSel = selectedNodeId === n.id;
              const verdict = n.type === 'claim' ? VERDICT_META[n.meta.verdict ?? 'untested'] : null;
              return (
                <div
                  key={n.id}
                  onClick={() => selectNode(n.id, true)}
                  className={`p-3.5 rounded-xl bg-white border cursor-pointer transition-all flex flex-col justify-between gap-2 ${
                    isSel
                      ? 'border-[#3B4EE8] ring-2 ring-[#3B4EE8]/18 shadow-card-hover'
                      : 'border-[#E5E3DC] hover:border-zinc-300 shadow-card'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-mono uppercase font-medium"
                        style={{ backgroundColor: meta.bg, color: meta.color }}
                      >
                        <Icon className="w-2.5 h-2.5" />
                        {meta.label}
                      </span>
                      <span className="text-[10px] font-mono-num text-zinc-400">#{n.createdSeq}</span>
                    </div>
                    <div className="text-[13px] font-semibold text-[#18181B] leading-snug">
                      {n.title}
                    </div>
                    <p className="text-[11.5px] text-zinc-500 line-clamp-2">{n.summary}</p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#F0EEE8] text-[10.5px]">
                    <span className="inline-flex items-center gap-1.5 text-zinc-500 truncate">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: topic?.color ?? '#71717A' }} />
                      {topic?.label}
                    </span>
                    {verdict ? (
                      <span className={`px-1.5 py-0.5 rounded-full border text-[9.5px] ${verdict.pill}`}>
                        {verdict.label}
                      </span>
                    ) : (
                      <HonestyPill tag={n.honesty} compact />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* CLAIM-EVIDENCE HEATMAP MATRIX (§9 & §14 P3) */}
        {subMode === 'claims' && (
          <div className="space-y-4 pb-6">
            <div className="bg-white rounded-xl border border-[#E5E3DC] p-4 shadow-card flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h2 className="font-serif-editorial text-2xl text-[#18181B]">
                  Claim–Evidence Heatmap
                </h2>
                <p className="text-[12px] text-zinc-500">
                  Calibrated verdicts verified by adversarial read-only Critic. Runs below L2 are scaled results, never full reproductions.
                </p>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-medium">
                {(['verified', 'partial', 'contradicted', 'untested'] as const).map((v) => (
                  <span
                    key={v}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border ${VERDICT_META[v].pill}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: VERDICT_META[v].dot }} />
                    {VERDICT_META[v].label}
                  </span>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-[#E5E3DC] shadow-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FBFBF9] border-b border-[#E5E3DC] text-[10.5px] font-mono uppercase text-zinc-500">
                    <th className="p-3 min-w-[260px]">Claim & Source Span</th>
                    <th className="p-3 w-[110px]">Verdict</th>
                    <th className="p-3 w-[140px]">Expected Metric</th>
                    {runs.map((r) => (
                      <th key={r.id} className="p-3 text-center min-w-[105px]">
                        <div className="text-[#18181B] font-semibold">{r.meta.runId ?? r.id.slice(0, 6)}</div>
                        <div className="text-[9px] text-zinc-400">{r.meta.fidelity ?? 'L1'}</div>
                      </th>
                    ))}
                    <th className="p-3 w-[95px] text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EEE8] text-[12px]">
                  {claims.map((cl) => {
                    const v = VERDICT_META[cl.meta.verdict ?? 'untested'];
                    return (
                      <tr
                        key={cl.id}
                        onClick={() => selectNode(cl.id, true)}
                        className={`cursor-pointer ${selectedNodeId === cl.id ? 'bg-[#EEF0FD]/60' : 'hover:bg-[#FBFBF9]'}`}
                      >
                        <td className="p-3">
                          <div className="font-semibold text-[#18181B] leading-snug">{cl.title}</div>
                          <div className="text-[10.5px] text-zinc-500 mt-0.5">
                            {cl.meta.sourceSpan ?? cl.breadcrumb ?? 'Workspace claim'}
                            {cl.meta.criticNote && (
                              <span className="block text-[10.5px] text-amber-800 mt-0.5">
                                Critic: {cl.meta.criticNote}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium ${v.pill}`}>
                            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: v.dot }} />
                            {v.label}
                          </span>
                          {cl.meta.confidence && (
                            <div className="text-[10px] font-mono-num text-zinc-400 mt-1">
                              conf {Math.round(cl.meta.confidence * 100)}%
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[10.5px] text-zinc-600">
                          {cl.meta.expectedMetric ?? '—'}
                        </td>
                        {runs.map((r) => {
                          const edge = Object.values(projected.edges).find(
                            (e) =>
                              e.state !== 'rejected' &&
                              ((e.src === r.id && e.dst === cl.id) || (e.src === cl.id && e.dst === r.id))
                          );
                          if (!edge) {
                            return (
                              <td key={r.id} className="p-2 text-center">
                                <div className="h-9 rounded-md bg-zinc-50 border border-zinc-200/70 flex items-center justify-center text-[10px] text-zinc-300 font-mono">
                                  —
                                </div>
                              </td>
                            );
                          }
                          const cellCls =
                            edge.type === 'contradicts'
                              ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                              : cl.meta.verdict === 'verified'
                                ? 'bg-[#ECFDF3] border-[#BBF7D0] text-[#15803D]'
                                : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]';
                          return (
                            <td key={r.id} className="p-2 text-center">
                              <div
                                className={`h-9 px-1.5 rounded-md border flex flex-col items-center justify-center text-[9.5px] font-mono ${cellCls}`}
                                title={edge.rationale}
                              >
                                <span className="font-semibold uppercase">{edge.type}</span>
                                <span className="opacity-80">{edge.confidence.toFixed(2)}</span>
                              </div>
                            </td>
                          );
                        })}
                        <td className="p-3 text-right">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              selectNode(cl.id, false);
                              setRightRailTab('experiments');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-[#E5E3DC] hover:border-[#3B4EE8] text-[11px] font-medium text-zinc-700 hover:text-[#3B4EE8]"
                          >
                            <Wrench className="w-3 h-3" />
                            Test
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
