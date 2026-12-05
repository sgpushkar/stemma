import React, { useState } from 'react';
import {
  Activity,
  Download,
  FolderGit2,
  GitBranch,
  Info,
  Plus,
  RotateCcw,
  ScrollText,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import type { ColorByMode, NodeType } from '../types/graph';
import { NODE_TYPE_META } from './nodeVisuals';

export const LeftRail: React.FC = () => {
  const {
    leftRailOpen,
    workspaces,
    activeWs,
    selectWorkspace,
    createWorkspace,
    activeBranch,
    selectBranch,
    forkBranch,
    projected,
    colorBy,
    setColorBy,
    typeFilter,
    setTypeFilter,
    setActiveModal,
    resetSeedDemo,
    events,
  } = useResearchStore();

  const [addingWs, setAddingWs] = useState(false);
  const [wsName, setWsName] = useState('');
  const [wsQuestion, setWsQuestion] = useState('');

  const [forking, setForking] = useState(false);
  const [branchInput, setBranchInput] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  if (!leftRailOpen) return null;

  const activeNodes = Object.values(projected.nodes).filter((n) => !n.deleted);
  const ghostCount = Object.values(projected.edges).filter((e) => e.state === 'ghost').length;
  const acceptedCount = Object.values(projected.edges).filter((e) => e.state === 'accepted').length;
  const fixCount = Object.keys(projected.fixPatterns).length;
  const wsEventCount = events.filter((e) => e.ws === activeWs).length;

  // Type counts present in workspace
  const countsByType: Partial<Record<NodeType, number>> = {};
  for (const n of activeNodes) {
    countsByType[n.type] = (countsByType[n.type] ?? 0) + 1;
  }
  const presentTypes = (Object.keys(countsByType) as NodeType[]).sort(
    (a, b) => (countsByType[b] ?? 0) - (countsByType[a] ?? 0)
  );

  const handleCreateWs = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) return;
    createWorkspace(wsName, 'Local-first event-sourced study.', wsQuestion);
    setWsName('');
    setWsQuestion('');
    setAddingWs(false);
  };

  const handleFork = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchInput.trim()) return;
    forkBranch(branchInput);
    setBranchInput('');
    setForking(false);
  };

  const colorModes: Array<{ id: ColorByMode; label: string }> = [
    { id: 'topic', label: 'Topic' },
    { id: 'type', label: 'Type' },
    { id: 'verdict', label: 'Verdict' },
    { id: 'category', label: 'Category' },
  ];

  return (
    <aside className="w-[228px] shrink-0 bg-[#FBFBF9] border-r border-[#E5E3DC] flex flex-col justify-between overflow-y-auto select-none z-20">
      <div className="p-3 space-y-5">
        {/* Workspaces */}
        <section>
          <div className="flex items-center justify-between mb-1.5 px-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500">
              Workspaces
            </span>
            <button
              onClick={() => setAddingWs(!addingWs)}
              className="p-0.5 rounded text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/60"
              title="New workspace"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {addingWs && (
            <form
              onSubmit={handleCreateWs}
              className="mb-2 p-2 rounded-lg bg-white border border-[#E5E3DC] space-y-1.5 shadow-card"
            >
              <input
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                placeholder="Study title…"
                className="w-full px-2 py-1 text-[12px] rounded border border-[#E5E3DC] focus:outline-none focus:border-[#3B4EE8]"
                autoFocus
              />
              <input
                value={wsQuestion}
                onChange={(e) => setWsQuestion(e.target.value)}
                placeholder="Core question…"
                className="w-full px-2 py-1 text-[11.5px] rounded border border-[#E5E3DC] focus:outline-none focus:border-[#3B4EE8]"
              />
              <div className="flex justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setAddingWs(false)}
                  className="px-2 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-2 py-0.5 text-[11px] font-medium bg-[#18181B] text-white rounded"
                >
                  Create
                </button>
              </div>
            </form>
          )}

          <div className="space-y-0.5">
            {workspaces.map((ws) => {
              const active = ws.id === activeWs;
              return (
                <button
                  key={ws.id}
                  onClick={() => selectWorkspace(ws.id)}
                  className={`w-full text-left px-2 py-1.5 rounded-md flex items-center gap-2 text-[12.5px] transition-colors ${
                    active
                      ? 'bg-white text-[#18181B] font-medium border border-[#E5E3DC] shadow-[0_1px_2px_rgba(24,24,27,0.04)]'
                      : 'text-zinc-600 hover:bg-zinc-200/45 border border-transparent'
                  }`}
                >
                  <FolderGit2
                    className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#3B4EE8]' : 'text-zinc-400'}`}
                  />
                  <span className="truncate">{ws.name}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Zero-copy branches */}
        <section>
          <div className="flex items-center justify-between mb-1.5 px-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500">
              Branches
            </span>
            <button
              onClick={() => setForking(!forking)}
              className="text-[10.5px] font-medium text-[#3B4EE8] hover:underline inline-flex items-center gap-0.5"
              title="Fork a zero-copy ledger branch at current seq"
            >
              <Plus className="w-3 h-3" />
              Fork
            </button>
          </div>

          {forking && (
            <form
              onSubmit={handleFork}
              className="mb-2 p-2 rounded-lg bg-white border border-[#E5E3DC] space-y-1.5 shadow-card"
            >
              <input
                value={branchInput}
                onChange={(e) => setBranchInput(e.target.value)}
                placeholder="what-if/batch-16"
                className="w-full px-2 py-1 text-[11.5px] font-mono rounded border border-[#E5E3DC] focus:outline-none focus:border-[#3B4EE8]"
                autoFocus
              />
              <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono">
                <span>@seq #{projected.seq}</span>
                <button
                  type="submit"
                  className="px-2 py-0.5 font-sans font-medium bg-[#3B4EE8] text-white rounded"
                >
                  Fork
                </button>
              </div>
            </form>
          )}

          <div className="space-y-0.5">
            {projected.branches.map((b) => {
              const active = b.name === activeBranch;
              return (
                <button
                  key={b.name}
                  onClick={() => selectBranch(b.name)}
                  className={`w-full text-left px-2 py-1.5 rounded-md flex items-center justify-between gap-1.5 text-[12px] transition-colors ${
                    active
                      ? 'bg-[#EEF0FD] text-[#18181B] font-medium border border-[#C7CEFA]'
                      : 'text-zinc-600 hover:bg-zinc-200/45 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0 font-mono text-[11px]">
                    <GitBranch className="w-3 h-3 shrink-0" style={{ color: b.color }} />
                    <span className="truncate">{b.name}</span>
                  </span>
                  {b.parentBranch && (
                    <span className="text-[9.5px] font-mono text-zinc-400 shrink-0">
                      #{b.forkedFromSeq}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Collapsible Filters & Colors */}
        <section className="pt-1 border-t border-[#E5E3DC]">
          <button
            onClick={() => setShowFilters(!showFilters)}
            className="w-full px-1 py-1 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500 hover:text-[#18181B]"
          >
            <span>Filters & Colors</span>
            <span className="font-mono text-[10px]">{showFilters ? '▾' : '▸'}</span>
          </button>

          {showFilters && (
            <div className="mt-2 space-y-4">
              <div>
                <div className="px-1 mb-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-[0.05em] text-zinc-400">
                    Color Nodes By
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {colorModes.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setColorBy(m.id)}
                      className={`px-2 py-1 rounded text-[11.5px] font-medium border transition-colors ${
                        colorBy === m.id
                          ? 'bg-white border-[#18181B] text-[#18181B] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                          : 'bg-transparent border-[#E5E3DC] text-zinc-600 hover:bg-white/60'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="px-1 mb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-medium uppercase tracking-[0.05em] text-zinc-400">
                    Node Types
                  </span>
                  {typeFilter !== 'all' && (
                    <button
                      onClick={() => setTypeFilter('all')}
                      className="text-[10px] text-[#3B4EE8] hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    onClick={() => setTypeFilter('all')}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                      typeFilter === 'all'
                        ? 'bg-[#18181B] text-white border-[#18181B]'
                        : 'bg-white text-zinc-600 border-[#E5E3DC] hover:border-zinc-300'
                    }`}
                  >
                    All <span className="font-mono-num opacity-75">{activeNodes.length}</span>
                  </button>
                  {presentTypes.map((t) => {
                    const meta = NODE_TYPE_META[t];
                    const active = typeFilter === t;
                    return (
                      <button
                        key={t}
                        onClick={() => setTypeFilter(active ? 'all' : t)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                          active
                            ? 'bg-white border-[#18181B] text-[#18181B] font-medium shadow-xs'
                            : 'bg-white text-zinc-600 border-[#E5E3DC] hover:border-zinc-300'
                        }`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span>{meta.label}</span>
                        <span className="font-mono-num text-[10px] text-zinc-400">
                          {countsByType[t]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Workspace Modules */}
        <section className="pt-1 border-t border-[#E5E3DC] space-y-0.5">
          <div className="px-1 mb-1 pt-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500">
              Inspect & Export
            </span>
          </div>
          <button
            onClick={() => setActiveModal('evolution')}
            className="w-full px-2 py-1.5 rounded-md flex items-center justify-between text-[12px] text-zinc-700 hover:bg-zinc-200/50 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-[#3B4EE8]" />
              <span>Agent Evolution</span>
            </span>
            <span className="text-[9px] font-mono uppercase text-zinc-400">Learning</span>
          </button>

          <button
            onClick={() => setActiveModal('ledger')}
            className="w-full px-2 py-1.5 rounded-md flex items-center justify-between text-[12px] text-zinc-700 hover:bg-zinc-200/50 transition-colors"
          >
            <span className="flex items-center gap-2">
              <ScrollText className="w-3.5 h-3.5 text-zinc-500" />
              <span>Ledger & Tests</span>
            </span>
            <span className="text-[10px] font-mono-num text-zinc-400">{wsEventCount}</span>
          </button>

          <button
            onClick={() => setActiveModal('export')}
            className="w-full px-2 py-1.5 rounded-md flex items-center justify-between text-[12px] text-zinc-700 hover:bg-zinc-200/50 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Download className="w-3.5 h-3.5 text-zinc-500" />
              <span>Export & Share</span>
            </span>
            <span className="text-[9px] font-mono uppercase text-zinc-400">MD/PDF</span>
          </button>

          <button
            onClick={() => setActiveModal('honesty')}
            className="w-full px-2 py-1.5 rounded-md flex items-center justify-between text-[12px] text-zinc-700 hover:bg-zinc-200/50 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Info className="w-3.5 h-3.5 text-amber-600" />
              <span>Real vs Simulated</span>
            </span>
            <span className="text-[9px] font-mono uppercase text-amber-700">Honesty</span>
          </button>
        </section>
      </div>

      {/* Subtle footer telemetry */}
      <div className="p-3 border-t border-[#E5E3DC] bg-[#F6F5F1]/70 space-y-2">
        <div className="grid grid-cols-3 gap-1 text-center font-mono-num">
          <div className="bg-white border border-[#E5E3DC] rounded py-1">
            <div className="text-[11.5px] font-semibold text-[#18181B]">{acceptedCount}</div>
            <div className="text-[9px] text-zinc-500">solid</div>
          </div>
          <div className="bg-white border border-[#E5E3DC] rounded py-1">
            <div className="text-[11.5px] font-semibold text-[#3B4EE8] flex items-center justify-center gap-0.5">
              <Sparkles className="w-2.5 h-2.5" />
              {ghostCount}
            </div>
            <div className="text-[9px] text-zinc-500">ghost</div>
          </div>
          <div className="bg-white border border-[#E5E3DC] rounded py-1">
            <div className="text-[11.5px] font-semibold text-teal-700 flex items-center justify-center gap-0.5">
              <Wrench className="w-2.5 h-2.5" />
              {fixCount}
            </div>
            <div className="text-[9px] text-zinc-500">fixes</div>
          </div>
        </div>
        <button
          onClick={() => {
            if (window.confirm('Reset localStorage ledger back to seeded hackathon workspaces?')) {
              resetSeedDemo();
            }
          }}
          className="w-full py-1 rounded text-[11px] text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200/50 inline-flex items-center justify-center gap-1 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset seeded ledger</span>
        </button>
      </div>
    </aside>
  );
};
