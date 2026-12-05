import React from 'react';
import {
  LayoutGrid,
  List,
  Network,
  OctagonX,
  PanelLeft,
  PanelRight,
  PlayCircle,
  Plus,
  Search,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import type { ViewMode } from '../types/graph';

export const TopBar: React.FC = () => {
  const {
    viewMode,
    setViewMode,
    leftRailOpen,
    setLeftRailOpen,
    rightRailOpen,
    setRightRailOpen,
    setActiveModal,
    projected,
    toggleKillSwitch,
    llmRouter,
    backendOnline,
    backendHealth,
    demoActive,
    setDemoActive,
    replaySeq,
    setReplaySeq,
  } = useResearchStore();

  const pendingCount = Object.values(projected.intents).filter(
    (i) => i.state === 'pending'
  ).length;

  const llmBadge =
    llmRouter.mode === 'cassette_replay'
      ? { label: 'Cassette', title: 'Deterministic offline cassette replay active', dot: 'bg-indigo-500' }
      : llmRouter.cloudCircuitOpen
        ? { label: 'Ollama Fallback', title: 'Cloud circuit open — degraded to local Ollama/Cassette', dot: 'bg-amber-500' }
        : backendOnline
          ? {
              label: 'SQLite + Sandbox',
              title: `Backend live: ${backendHealth?.backend ?? 'FastAPI'} · PyTorch ${backendHealth?.torchVersion ?? 'CPU'} · PyMuPDF ${backendHealth?.pymupdfVersion ?? ''}`,
              dot: 'bg-emerald-600',
            }
          : { label: 'Local-First', title: 'Fallback chain: Cloud → Ollama → Cassette (standalone browser mode)', dot: 'bg-emerald-600' };

  const views: Array<{ id: ViewMode; label: string; Icon: React.FC<{ className?: string }> }> = [
    { id: 'graph', label: 'Graph', Icon: Network },
    { id: 'topic', label: 'Topic', Icon: LayoutGrid },
    { id: 'list', label: 'List', Icon: List },
  ];

  return (
    <header className="h-[52px] shrink-0 bg-[#FBFBF9] border-b border-[#E5E3DC] px-3 flex items-center justify-between gap-3 select-none z-30">
      {/* Left: rail toggle + brand mark */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          onClick={() => setLeftRailOpen(!leftRailOpen)}
          className={`p-1.5 rounded-md transition-colors ${
            leftRailOpen
              ? 'text-zinc-700 hover:bg-zinc-200/60'
              : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/60'
          }`}
          title="Toggle workspace sidebar"
          aria-label="Toggle workspace sidebar"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 pr-1">
          {/* Minimalist Git-for-ideas node-branch mark */}
          <div className="w-6 h-6 rounded-md bg-[#18181B] flex items-center justify-center shrink-0">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="4" cy="4" r="2" fill="#FFFFFF" />
              <circle cx="4" cy="12" r="2" fill="#FFFFFF" />
              <circle cx="12" cy="6" r="2" fill="#818CF8" />
              <path d="M4 6V10" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M4 10C4 7.5 10 8.5 12 8" stroke="#818CF8" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2 1.8" />
            </svg>
          </div>
          <span className="font-semibold text-[13.5px] tracking-tight text-[#18181B] whitespace-nowrap">
            Stemma
          </span>
        </div>

        <button
          onClick={() => setActiveModal('ledger')}
          title={llmBadge.title}
          className="hidden xl:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-[#E5E3DC] bg-white text-[11px] font-medium text-zinc-600 hover:border-zinc-300 transition-colors"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${llmBadge.dot}`} />
          {llmRouter.mode === 'cassette_replay' && <WifiOff className="w-2.5 h-2.5 text-indigo-600" />}
          <span>{llmBadge.label}</span>
        </button>

        {replaySeq !== null && (
          <button
            onClick={() => setReplaySeq(null)}
            className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-mono text-[#3B4EE8] hover:bg-indigo-100 transition-colors"
            title="Viewing historical ledger replay — click to jump to HEAD"
          >
            <span>REPLAY #{replaySeq}</span>
            <span className="text-[10px] underline">Live</span>
          </button>
        )}
      </div>

      {/* Center: Hybrid Search & Command Palette Trigger */}
      <button
        onClick={() => setActiveModal('command')}
        className="flex-1 max-w-[420px] h-[32px] px-3 rounded-lg bg-white border border-[#E5E3DC] hover:border-[#CFCBC0] shadow-[0_1px_2px_rgba(24,24,27,0.03)] flex items-center justify-between gap-2 text-[12.5px] text-zinc-500 transition-all cursor-text"
      >
        <span className="flex items-center gap-2 truncate">
          <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span className="truncate">Search ideas, claims, errors or type “what if lr is 3x”…</span>
        </span>
        <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 bg-[#F6F5F1] border border-[#E5E3DC] rounded shrink-0">
          ⌘K
        </kbd>
      </button>

      {/* Right: Segmented View Switcher + Focused Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div
          className="flex items-center p-0.5 rounded-lg bg-[#EFECE6] border border-[#E5E3DC]"
          role="tablist"
          aria-label="Workspace view mode"
        >
          {views.map(({ id, label, Icon }) => {
            const active = viewMode === id;
            return (
              <button
                key={id}
                role="tab"
                aria-selected={active}
                onClick={() => setViewMode(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] font-medium transition-all ${
                  active
                    ? 'bg-white text-[#18181B] shadow-[0_1px_2px_rgba(24,24,27,0.08)]'
                    : 'text-zinc-600 hover:text-[#18181B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </div>

        <button
          onClick={() => setActiveModal('ingest')}
          className="inline-flex items-center gap-1.5 h-[32px] px-2.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-[12px] font-medium transition-colors shadow-[0_1px_2px_rgba(24,24,27,0.12)]"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Add Source</span>
        </button>

        <button
          onClick={() => setDemoActive(!demoActive)}
          className={`hidden lg:inline-flex items-center gap-1.5 h-[32px] px-2.5 rounded-lg border text-[12px] font-medium transition-colors ${
            demoActive
              ? 'bg-indigo-50 border-indigo-300 text-[#3B4EE8]'
              : 'bg-white border-[#E5E3DC] text-zinc-700 hover:bg-zinc-50'
          }`}
          title="Open 5-minute guided hackathon demo controller (§16)"
        >
          <PlayCircle className="w-3.5 h-3.5" />
          <span>Guided Steps</span>
        </button>

        <button
          onClick={() => setActiveModal('phone')}
          className="relative hidden md:inline-flex items-center justify-center w-[32px] h-[32px] rounded-lg border border-[#E5E3DC] bg-white text-zinc-600 hover:text-[#18181B] hover:bg-zinc-50 transition-colors"
          title="Remote Phone / Telegram Approval Simulator"
          aria-label="Remote Phone Approval Simulator"
        >
          <Smartphone className="w-3.5 h-3.5" />
          {pendingCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-600 text-white text-[9px] font-mono font-semibold flex items-center justify-center">
              {pendingCount}
            </span>
          )}
        </button>

        <button
          onClick={toggleKillSwitch}
          className={`inline-flex items-center gap-1 h-[32px] px-2 rounded-lg border text-[11.5px] font-medium transition-all ${
            projected.killSwitchActive
              ? 'bg-[#BE123C] border-[#9F1239] text-white shadow-sm'
              : 'bg-white border-[#E5E3DC] text-zinc-600 hover:text-[#BE123C] hover:border-rose-200 hover:bg-rose-50/50'
          }`}
          title="Global Agent Kill Switch — immediately halts all agent execution and logs KillSwitch event"
        >
          <OctagonX className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">
            {projected.killSwitchActive ? 'HALTED' : 'Kill'}
          </span>
        </button>

        <button
          onClick={() => setRightRailOpen(!rightRailOpen)}
          className="relative p-1.5 rounded-md text-zinc-600 hover:text-[#18181B] hover:bg-zinc-200/60 transition-colors"
          title="Toggle Agent Guild & Inspector rail"
          aria-label="Toggle Agent Guild rail"
        >
          <PanelRight className="w-4 h-4" />
          {!rightRailOpen && pendingCount > 0 && (
            <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-amber-500" />
          )}
        </button>
      </div>
    </header>
  );
};
