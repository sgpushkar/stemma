import React, { useEffect, useMemo } from 'react';
import {
  GitBranch,
  GitFork,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { getBranchEventLineage } from '../core/ledger';
import type { EventType } from '../types/graph';

function tickColor(type: EventType): string {
  if (type === 'RunFailed' || type === 'KillSwitch' || type === 'IntentRejected') return '#BE123C';
  if (type === 'FixApplied' || type === 'FixPatternSaved') return '#0D9488';
  if (type === 'RunSucceeded' || type === 'EdgeAccepted' || type === 'IntentApproved') return '#15803D';
  if (type === 'IntentProposed' || type === 'BranchForked') return '#D97706';
  if (type === 'EdgeSuggested') return '#818CF8';
  if (type === 'NodeAdded') return '#3B4EE8';
  return '#A1A1AA';
}

export const TimelineScrubber: React.FC = () => {
  const {
    events,
    activeWs,
    activeBranch,
    selectBranch,
    replaySeq,
    setReplaySeq,
    isPlayingReplay,
    setPlayingReplay,
    projected,
    forkBranch,
    setActiveModal,
  } = useResearchStore();

  const lineage = useMemo(
    () => getBranchEventLineage(events, activeWs, activeBranch),
    [events, activeWs, activeBranch]
  );

  const maxSeq = lineage.length > 0 ? lineage[lineage.length - 1].seq : 1;
  const currentSeq = replaySeq ?? maxSeq;
  const isAtHead = replaySeq === null || replaySeq >= maxSeq;

  const currentEvent = useMemo(() => {
    for (let i = lineage.length - 1; i >= 0; i--) {
      if (lineage[i].seq <= currentSeq) return lineage[i];
    }
    return lineage[0] ?? null;
  }, [lineage, currentSeq]);

  // Playback timer
  useEffect(() => {
    if (!isPlayingReplay) return;
    const timer = window.setInterval(() => {
      const st = useResearchStore.getState();
      const curr = st.replaySeq ?? 1;
      const mx = st.projected.maxSeq;
      if (curr >= mx) {
        st.setReplaySeq(null);
        st.setPlayingReplay(false);
      } else {
        st.setReplaySeq(curr + 1);
      }
    }, 180);
    return () => window.clearInterval(timer);
  }, [isPlayingReplay]);

  const handleTogglePlay = () => {
    if (isPlayingReplay) {
      setPlayingReplay(false);
    } else {
      if (isAtHead) {
        setReplaySeq(1);
      }
      setPlayingReplay(true);
    }
  };

  const forkedBranches = projected.branches.filter((b) => b.name !== 'main');
  const activeBranchMeta = projected.branches.find((b) => b.name === activeBranch);
  const progressPct = maxSeq > 1 ? ((currentSeq - 1) / (maxSeq - 1)) * 100 : 100;

  return (
    <footer className="h-[66px] shrink-0 bg-[#FBFBF9] border-t border-[#E5E3DC] px-3.5 flex items-center gap-3.5 select-none z-30">
      {/* Playback controls */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => setReplaySeq(Math.max(1, currentSeq - 1))}
          disabled={currentSeq <= 1}
          className="p-1.5 rounded-md text-zinc-600 hover:bg-zinc-200/60 disabled:opacity-35"
          title="Step back 1 event"
          aria-label="Step back 1 event"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={handleTogglePlay}
          className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
            isPlayingReplay
              ? 'bg-[#3B4EE8] text-white'
              : 'bg-[#18181B] hover:bg-zinc-800 text-white'
          }`}
          title={isPlayingReplay ? 'Pause ledger replay (Space)' : 'Replay workspace evolution from ledger (Space)'}
          aria-label="Play or pause timeline replay"
        >
          {isPlayingReplay ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5 ml-0.5" />
          )}
        </button>
        <button
          onClick={() => setReplaySeq(currentSeq >= maxSeq - 1 ? null : currentSeq + 1)}
          disabled={isAtHead}
          className="p-1.5 rounded-md text-zinc-600 hover:bg-zinc-200/60 disabled:opacity-35"
          title="Step forward 1 event"
          aria-label="Step forward 1 event"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Active branch & monotonic sequence counter */}
      <div className="hidden sm:flex flex-col shrink-0 min-w-[116px]">
        <div className="flex items-center gap-1.5 text-[11px] font-mono">
          <GitBranch
            className="w-3 h-3 shrink-0"
            style={{ color: activeBranchMeta?.color ?? '#3B4EE8' }}
          />
          <span className="font-semibold text-[#18181B] truncate max-w-[110px]">
            {activeBranch}
          </span>
        </div>
        <div className="text-[10.5px] font-mono-num text-zinc-500" title="Time-travel scrubber: drag slider to replay history">
          History <strong className="text-[#18181B]">#{currentSeq}</strong> / #{maxSeq}
        </div>
      </div>

      {/* Parallel Branch Tracks + Draggable Event Scrubber */}
      <div className="flex-1 flex flex-col justify-center gap-1 min-w-0">
        {/* Top micro event readout */}
        <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-zinc-500 truncate">
          {currentEvent ? (
            <button
              onClick={() => setActiveModal('ledger')}
              className="flex items-center gap-1.5 truncate hover:text-[#18181B] text-left"
              title="Click to inspect raw append-only event ledger"
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: tickColor(currentEvent.type) }}
              />
              <span className="font-semibold text-[#18181B]">{currentEvent.type}</span>
              <span className="text-zinc-400">·</span>
              <span className="truncate">{currentEvent.actor}</span>
              {currentEvent.intent && (
                <>
                  <span className="text-zinc-400 hidden md:inline">·</span>
                  <span className="text-amber-700 hidden md:inline">
                    intent:{currentEvent.intent}
                  </span>
                </>
              )}
              {currentEvent.causation !== null && (
                <span className="text-zinc-400 hidden lg:inline">
                  ← #{currentEvent.causation}
                </span>
              )}
            </button>
          ) : (
            <span>Empty ledger</span>
          )}

          {/* Parallel fork pill links */}
          {forkedBranches.length > 0 && (
            <div className="hidden md:flex items-center gap-1 shrink-0">
              <button
                onClick={() => selectBranch('main')}
                className={`px-1.5 py-[1px] rounded text-[9.5px] border ${
                  activeBranch === 'main'
                    ? 'bg-indigo-50 border-indigo-300 text-[#3B4EE8] font-semibold'
                    : 'bg-white border-[#E5E3DC] text-zinc-500 hover:text-zinc-800'
                }`}
              >
                main
              </button>
              {forkedBranches.slice(0, 3).map((b) => (
                <button
                  key={b.name}
                  onClick={() => selectBranch(b.name)}
                  className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[9.5px] border ${
                    activeBranch === b.name
                      ? 'bg-amber-50 border-amber-300 text-amber-900 font-semibold'
                      : 'bg-white border-[#E5E3DC] text-zinc-500 hover:text-zinc-800'
                  }`}
                  title={`Forked from ${b.parentBranch} @ #${b.forkedFromSeq}`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: b.color }}
                  />
                  {b.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Visual track + parallel fork rails + slider */}
        <div className="relative h-6 flex items-center">
          {/* Base rail */}
          <div className="absolute inset-x-0 h-[3px] rounded-full bg-[#E5E3DC]" />
          {/* Filled progress */}
          <div
            className="absolute left-0 h-[3px] rounded-full transition-[width] duration-75"
            style={{
              width: `${progressPct}%`,
              backgroundColor: activeBranchMeta?.color ?? '#3B4EE8',
            }}
          />

          {/* Event ticks along rail */}
          <div className="absolute inset-x-0 h-3 pointer-events-none">
            {lineage.map((ev) => {
              const pct = maxSeq > 1 ? ((ev.seq - 1) / (maxSeq - 1)) * 100 : 0;
              const major =
                ev.type === 'RunFailed' ||
                ev.type === 'FixApplied' ||
                ev.type === 'RunSucceeded' ||
                ev.type === 'BranchForked' ||
                ev.type === 'IntentProposed' ||
                ev.type === 'KillSwitch';
              return (
                <span
                  key={`${ev.branch}-${ev.seq}`}
                  style={{
                    left: `${pct}%`,
                    backgroundColor: tickColor(ev.type),
                    height: major ? '10px' : '5px',
                    top: major ? '1px' : '3.5px',
                    opacity: ev.seq <= currentSeq ? 0.9 : 0.35,
                  }}
                  className="absolute w-[2px] -translate-x-1/2 rounded-full"
                />
              );
            })}
          </div>

          {/* Parallel mini fork track indicators emerging at forkedFromSeq */}
          {forkedBranches.slice(0, 2).map((b, idx) => {
            const startPct = Math.min(92, Math.max(4, ((b.forkedFromSeq - 1) / Math.max(1, maxSeq - 1)) * 100));
            return (
              <button
                key={b.name}
                onClick={() => selectBranch(b.name)}
                style={{
                  left: `${startPct}%`,
                  right: '0%',
                  bottom: idx === 0 ? '-1px' : '-4px',
                  borderColor: b.color,
                  opacity: activeBranch === b.name ? 0.95 : 0.4,
                }}
                className="absolute h-[2px] border-t border-dashed hover:opacity-100 transition-opacity"
                title={`Branch ${b.name} (forked @ #${b.forkedFromSeq})`}
              />
            );
          })}

          {/* Interactive Range Input */}
          <input
            type="range"
            min={1}
            max={Math.max(1, maxSeq)}
            value={currentSeq}
            onChange={(e) => {
              setPlayingReplay(false);
              const val = Number(e.target.value);
              setReplaySeq(val >= maxSeq ? null : val);
            }}
            className="ledger-scrubber relative z-10 w-full h-6"
            aria-label="Replay ledger sequence"
          />
        </div>
      </div>

      {/* Right actions: Fork Here & Live HEAD pill */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={() => {
            const name = window.prompt(
              `Fork a new zero-copy branch from ${activeBranch} @ seq #${currentSeq}:`,
              `exp/from-${currentSeq}`
            );
            if (name) forkBranch(name, currentSeq);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E3DC] hover:border-zinc-300 text-[11.5px] font-medium text-zinc-700"
          title="Fork a zero-copy ledger branch at this exact sequence number"
        >
          <GitFork className="w-3.5 h-3.5 text-zinc-500" />
          <span className="hidden md:inline">Fork Here</span>
        </button>

        <button
          onClick={() => {
            setPlayingReplay(false);
            setReplaySeq(null);
          }}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
            isAtHead
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-[#3B4EE8] border-[#3B4EE8] text-white hover:bg-indigo-700'
          }`}
        >
          {isAtHead ? '● LIVE' : '→ HEAD'}
        </button>
      </div>
    </footer>
  );
};
