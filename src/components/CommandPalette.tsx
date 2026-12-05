import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CornerDownLeft,
  Search,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { hybridSearch, matchNLCommands, type ParsedNLCommand } from '../core/search';
import { NODE_TYPE_META } from './nodeVisuals';

export const CommandPalette: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    projected,
    flyToNode,
    setViewMode,
    runWhatIfFork,
    reclusterTopics,
    runReproduction,
    toggleKillSwitch,
    setDemoActive,
    setColorBy,
    undoLast,
  } = useResearchStore();

  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeModal === 'command') {
      setQuery('');
      setCursor(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [activeModal]);

  const nodesList = useMemo(
    () => Object.values(projected.nodes).filter((n) => !n.deleted),
    [projected.nodes]
  );

  const searchRes = useMemo(
    () => hybridSearch(query, nodesList, projected.topics, 8),
    [query, nodesList, projected.topics]
  );

  const nlCommands = useMemo(() => matchNLCommands(query), [query]);

  const totalItems = nlCommands.length + searchRes.hits.length;

  const executeCommand = (cmd: ParsedNLCommand) => {
    setActiveModal(null);
    switch (cmd.action) {
      case 'what_if_lr':
        runWhatIfFork(Number(cmd.param ?? 3));
        break;
      case 'recluster':
        reclusterTopics();
        break;
      case 'run_cuda_repro':
        runReproduction({ failureId: 'fail_cuda_import', fidelity: 'L1' });
        break;
      case 'open_ingest':
        setActiveModal('ingest');
        break;
      case 'open_evolution':
        setActiveModal('evolution');
        break;
      case 'open_phone':
        setActiveModal('phone');
        break;
      case 'open_export':
        setActiveModal('export');
        break;
      case 'open_ledger':
        setActiveModal('ledger');
        break;
      case 'toggle_kill':
        toggleKillSwitch();
        break;
      case 'start_demo':
        setDemoActive(true);
        break;
      case 'color_by_verdict':
        setColorBy('verdict');
        break;
      case 'color_by_type':
        setColorBy('type');
        break;
      case 'color_by_topic':
        setColorBy('topic');
        break;
      case 'view_graph':
        setViewMode('graph');
        break;
      case 'view_topic':
        setViewMode('topic');
        break;
      case 'view_list':
        setViewMode('list');
        break;
      case 'undo':
        undoLast();
        break;
    }
  };

  if (activeModal !== 'command') return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setActiveModal(null);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => (totalItems > 0 ? (c + 1) % totalItems : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => (totalItems > 0 ? (c - 1 + totalItems) % totalItems : 0));
    } else if (e.key === 'Enter' && totalItems > 0) {
      e.preventDefault();
      if (cursor < nlCommands.length) {
        executeCommand(nlCommands[cursor]);
      } else {
        const hit = searchRes.hits[cursor - nlCommands.length];
        if (hit) {
          setActiveModal(null);
          setViewMode('graph');
          window.setTimeout(() => flyToNode(hit.node.id), 30);
        }
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/35 backdrop-blur-[2px] flex items-start justify-center pt-[10vh] px-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-[#E5E3DC] shadow-popover overflow-hidden flex flex-col max-h-[76vh]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Header */}
        <div className="px-4 py-3 border-b border-[#E5E3DC] flex items-center gap-3">
          <Search className="w-4 h-4 text-[#3B4EE8] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            placeholder='Search nodes (BM25 + vector RRF) or try "what if lr is 3x", "group by method"…'
            className="flex-1 text-[14px] text-[#18181B] placeholder:text-zinc-400 focus:outline-none bg-transparent"
          />
          {query && (
            <button onClick={() => setQuery('')} className="text-zinc-400 hover:text-zinc-700">
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-[#F6F5F1] border border-[#E5E3DC] rounded text-zinc-500">
            ESC
          </kbd>
        </div>

        {/* Hybrid search telemetry bar */}
        <div className="px-4 py-1.5 bg-[#FBFBF9] border-b border-[#E5E3DC] flex items-center justify-between text-[10.5px] font-mono text-zinc-500">
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-[#3B4EE8]" />
            <span>Hybrid Search: BM25 + 48-dim Local Vector → RRF (k=60)</span>
          </span>
          <span className="font-mono-num text-emerald-700">
            {searchRes.elapsedMs} ms · {searchRes.totalScanned} nodes (target &lt; 300ms)
          </span>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          {/* Natural Language Commands */}
          {nlCommands.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-zinc-400 flex items-center gap-1.5">
                <Terminal className="w-3 h-3" />
                Commands (issue same ledger events as clicks)
              </div>
              <div className="space-y-0.5">
                {nlCommands.map((cmd, idx) => {
                  const active = cursor === idx;
                  return (
                    <button
                      key={cmd.id}
                      onMouseEnter={() => setCursor(idx)}
                      onClick={() => executeCommand(cmd)}
                      className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-3 transition-colors ${
                        active ? 'bg-[#EEF0FD] text-[#18181B]' : 'hover:bg-[#F6F5F1]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[#18181B] truncate">
                          {cmd.label}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate">{cmd.description}</div>
                      </div>
                      {active && <CornerDownLeft className="w-3.5 h-3.5 text-[#3B4EE8] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hybrid Search Hits */}
          <div>
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-zinc-400">
              {query.trim()
                ? `Ranked Hits (${searchRes.hits.length}) — click to fly camera`
                : 'Workspace Nodes'}
            </div>
            {searchRes.hits.length === 0 ? (
              <div className="px-3 py-6 text-center text-[12px] text-zinc-400">
                No matching nodes found for “{query}”.
              </div>
            ) : (
              <div className="space-y-0.5">
                {searchRes.hits.map((hit, idx) => {
                  const globalIdx = nlCommands.length + idx;
                  const active = cursor === globalIdx;
                  const meta = NODE_TYPE_META[hit.node.type];
                  const Icon = meta.Icon;
                  return (
                    <button
                      key={hit.node.id}
                      onMouseEnter={() => setCursor(globalIdx)}
                      onClick={() => {
                        setActiveModal(null);
                        setViewMode('graph');
                        window.setTimeout(() => flyToNode(hit.node.id), 30);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl flex items-start justify-between gap-3 transition-colors ${
                        active ? 'bg-[#EEF0FD]' : 'hover:bg-[#F6F5F1]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className="mt-0.5 w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                          style={{ backgroundColor: meta.bg, color: meta.color }}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-semibold text-[#18181B] truncate">
                            {hit.node.title}
                          </div>
                          <div className="text-[11px] text-zinc-500 line-clamp-1">
                            {hit.snippet}
                          </div>
                        </div>
                      </div>
                      {query.trim() && (
                        <div className="shrink-0 text-right font-mono-num text-[9.5px] text-zinc-500 space-y-0.5">
                          <div className="font-semibold text-[#3B4EE8]">
                            RRF {hit.rrfScore.toFixed(4)}
                          </div>
                          <div>
                            BM25 {hit.bm25Rank ? `#${hit.bm25Rank}` : '—'} · Vec{' '}
                            {hit.vecRank ? `#${hit.vecRank}` : '—'}
                          </div>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer hints */}
        <div className="px-4 py-2 bg-[#FBFBF9] border-t border-[#E5E3DC] flex items-center justify-between text-[10.5px] text-zinc-400 font-mono">
          <span>↑↓ navigate · ↵ fly / run</span>
          <span>Try: “cuda”, “sinks”, “what if lr is 5x”, “export”</span>
        </div>
      </div>
    </div>
  );
};
