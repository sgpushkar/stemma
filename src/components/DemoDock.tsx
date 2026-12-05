import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Play,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { FIVE_MIN_DEMO_STEPS, SIX_DEMO_LINKS } from '../demo/seedData';

export const DemoDock: React.FC = () => {
  const {
    demoActive,
    setDemoActive,
    demoStepIdx,
    setDemoStepIdx,
    setShowMessyTabs,
    ingestDemoPreset,
    projected,
    acceptGhostEdge,
    runReproduction,
    runWhatIfFork,
    setActiveModal,
    proposeDemoT3Install,
    setReplaySeq,
    setPlayingReplay,
    setViewMode,
    setRightRailTab,
    setRightRailOpen,
    pushToast,
  } = useResearchStore();

  const [completed, setCompleted] = useState<Record<string, boolean>>({});

  if (!demoActive) return null;

  const step = FIVE_MIN_DEMO_STEPS[demoStepIdx] ?? FIVE_MIN_DEMO_STEPS[0];
  const isDone = Boolean(completed[step.id]);
  const hasNext = demoStepIdx < FIVE_MIN_DEMO_STEPS.length - 1;

  const markDone = (id: string) =>
    setCompleted((prev) => ({ ...prev, [id]: true }));

  const handleRunStep = () => {
    switch (step.actionId) {
      case 'show_tabs':
        setViewMode('graph');
        setShowMessyTabs(true);
        markDone(step.id);
        break;
      case 'ingest_paper':
        setShowMessyTabs(false);
        setViewMode('graph');
        ingestDemoPreset(SIX_DEMO_LINKS[0], false);
        markDone(step.id);
        break;
      case 'accept_ghosts': {
        setViewMode('graph');
        const ghosts = Object.values(projected.edges).filter((e) => e.state === 'ghost');
        if (ghosts.length === 0) {
          pushToast('No ghost edges left', 'Ingest another paper to generate new ghost links.', 'info');
        } else {
          ghosts.slice(0, 2).forEach((g) => acceptGhostEdge(g.id));
        }
        markDone(step.id);
        break;
      }
      case 'run_self_heal':
        setViewMode('graph');
        setRightRailTab('experiments');
        setRightRailOpen(true);
        runReproduction({ failureId: 'fail_oom_ram', fidelity: 'L1' });
        markDone(step.id);
        break;
      case 'what_if_lr':
        setViewMode('graph');
        setRightRailTab('experiments');
        setRightRailOpen(true);
        runWhatIfFork(3);
        markDone(step.id);
        break;
      case 'phone_approve': {
        const hasPending = Object.values(projected.intents).some((i) => i.state === 'pending');
        if (!hasPending) proposeDemoT3Install('triton-cpu==0.4.2');
        setActiveModal('phone');
        markDone(step.id);
        break;
      }
      case 'replay_export':
        setViewMode('graph');
        setReplaySeq(1);
        setPlayingReplay(true);
        markDone(step.id);
        break;
      case 'show_comparison':
        setActiveModal('honesty');
        markDone(step.id);
        break;
    }
  };

  return (
    <div className="fixed bottom-[76px] left-1/2 -translate-x-1/2 z-30 w-[92vw] max-w-[540px] bg-white/98 backdrop-blur border border-[#18181B]/15 rounded-2xl shadow-popover p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-[#18181B] text-white text-[10px] font-mono font-semibold">
            {step.time} / {FIVE_MIN_DEMO_STEPS.length}
          </span>
          <span className="text-[11px] font-medium text-zinc-500">
            Step-by-Step Guide
          </span>
          {isDone && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-medium">
              <CheckCircle2 className="w-3 h-3" />
              Done
            </span>
          )}
        </div>
        <button
          onClick={() => {
            setDemoActive(false);
            setShowMessyTabs(false);
          }}
          className="p-1 text-zinc-400 hover:text-zinc-800 rounded"
          title="Hide step-by-step guide (reopen anytime via Guided Steps)"
          aria-label="Close step-by-step guide"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div>
        <div className="text-[13.5px] font-semibold text-[#18181B]">{step.title}</div>
        <p className="text-[11.5px] text-zinc-600 leading-relaxed mt-0.5">{step.talkingPoint}</p>
        {isDone && (
          <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-emerald-50/80 border border-emerald-200 text-[11px] text-emerald-900 leading-snug">
            <strong>What happened:</strong> {step.whatHappened}
          </div>
        )}
      </div>

      {/* Step progress dots + actions */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EEE8]">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setDemoStepIdx(Math.max(0, demoStepIdx - 1))}
            disabled={demoStepIdx === 0}
            className="p-1 rounded-md border border-[#E5E3DC] text-zinc-600 disabled:opacity-35 hover:bg-zinc-50"
            title="Previous step"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() =>
              setDemoStepIdx(Math.min(FIVE_MIN_DEMO_STEPS.length - 1, demoStepIdx + 1))
            }
            disabled={!hasNext}
            className="p-1 rounded-md border border-[#E5E3DC] text-zinc-600 disabled:opacity-35 hover:bg-zinc-50"
            title="Next step"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <div className="hidden sm:flex items-center gap-1 ml-1.5">
            {FIVE_MIN_DEMO_STEPS.map((s, i) => (
              <button
                key={s.id}
                onClick={() => setDemoStepIdx(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === demoStepIdx
                    ? 'w-4 bg-[#3B4EE8]'
                    : completed[s.id]
                      ? 'w-2 bg-emerald-500'
                      : 'w-1.5 bg-zinc-300 hover:bg-zinc-400'
                }`}
                title={`${s.time}: ${s.title}`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {step.actionId === 'replay_export' && (
            <button
              onClick={() => setActiveModal('export')}
              className="px-2.5 py-1.5 rounded-lg border border-[#E5E3DC] bg-[#FBFBF9] hover:bg-zinc-100 text-[12px] font-medium text-[#18181B]"
            >
              Export MD/PDF
            </button>
          )}
          <button
            onClick={handleRunStep}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
              isDone && hasNext
                ? 'border border-[#E5E3DC] bg-[#FBFBF9] hover:bg-zinc-100 text-[#18181B]'
                : 'bg-[#3B4EE8] hover:bg-indigo-700 text-white shadow-xs'
            }`}
          >
            <Play className="w-3 h-3" />
            {isDone ? `Run Again` : step.actionLabel}
          </button>
          {isDone && hasNext && (
            <button
              onClick={() => setDemoStepIdx(demoStepIdx + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#3B4EE8] hover:bg-indigo-700 text-white text-[12px] font-medium shadow-xs transition-colors"
            >
              Next Step
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
