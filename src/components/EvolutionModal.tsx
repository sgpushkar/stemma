import React, { useState } from 'react';
import {
  Activity,
  GitMerge,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { posteriorMean } from '../core/bandit';
import type { TaskType } from '../types/graph';
import { HonestyPill, RewardSparkline } from './nodeVisuals';

const TASK_COLS: Array<{ id: TaskType; label: string }> = [
  { id: 'reading', label: 'Reading' },
  { id: 'extraction', label: 'Extract' },
  { id: 'env_build', label: 'Env' },
  { id: 'execution', label: 'Exec' },
  { id: 'debugging', label: 'Debug' },
  { id: 'verification', label: 'Verify' },
  { id: 'synthesis', label: 'Synth' },
];

export const EvolutionModal: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    projected,
    runBanditRouteTrial,
    runShadowRefineChallenger,
    mergeOverlappingAgents,
    attemptRetireAgent,
    reviveAgent,
  } = useResearchStore();

  const [trialTask, setTrialTask] = useState<TaskType>('reading');
  const [tightBudget, setTightBudget] = useState(false);

  if (activeModal !== 'evolution') return null;

  const allGenomes = Object.values(projected.agents);
  const activeGenomes = allGenomes.filter((g) => g.status === 'active');
  const retiredGenomes = allGenomes.filter((g) => g.status === 'retired');
  const curve = projected.rewardCurve;

  // Build SVG reward chart geometry
  const W = 680;
  const H = 164;
  const padL = 36;
  const padR = 16;
  const padT = 14;
  const padB = 24;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const xFor = (i: number) =>
    curve.length > 1 ? padL + (i / (curve.length - 1)) * innerW : padL;
  const yFor = (v: number) => padT + innerH - ((Math.max(0.35, Math.min(1, v)) - 0.35) / 0.65) * innerH;

  const banditPath = curve
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.banditReward).toFixed(1)}`)
    .join(' ');
  const randPath = curve
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.randomReward).toFixed(1)}`)
    .join(' ');
  const firstLiveIdx = curve.findIndex((p) => p.source === 'live');
  const latestBandit = curve[curve.length - 1]?.banditReward ?? 0.84;
  const latestRand = curve[curve.length - 1]?.randomReward ?? 0.52;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-5xl bg-white rounded-2xl border border-[#E5E3DC] shadow-popover overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E5E3DC] flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-serif-editorial text-2xl text-[#18181B]">
                Agent Guild Evolution & Contextual Bandit
              </h2>
              <HonestyPill tag="seeded_history" />
            </div>
            <p className="text-[12px] text-zinc-500 mt-0.5">
              Real Thompson sampling over <code className="font-mono text-[11px]">Beta(α, β)</code> posteriors combining 12 seeded prior trials + live task outcomes. Reward = <code className="font-mono text-[10.5px]">0.30·acc + 0.25·ver + 0.15·down + 0.15·nov + 0.15·eff − pen</code>.
            </p>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 text-zinc-400 hover:text-zinc-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 bg-[#FBFBF9]">
          {/* 1. Learning Curve vs Random Routing */}
          <section className="p-4 rounded-xl bg-white border border-[#E5E3DC] shadow-card space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h3 className="text-[12.5px] font-semibold text-[#18181B] flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#3B4EE8]" />
                  Mean Reward Learning Curve (Bandit vs Random Routing)
                </h3>
                <div className="text-[11px] font-mono-num text-zinc-500 mt-0.5 flex items-center gap-3">
                  <span className="text-[#15803D] font-semibold">
                    ● Thompson Bandit: {latestBandit.toFixed(3)}
                  </span>
                  <span className="text-zinc-400">
                    --- Random baseline: {latestRand.toFixed(3)}
                  </span>
                  <span className="text-[#3B4EE8]">
                    Regret delta: −{(latestBandit - latestRand).toFixed(3)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={trialTask}
                  onChange={(e) => setTrialTask(e.target.value as TaskType)}
                  className="px-2 py-1.5 rounded-lg border border-[#E5E3DC] bg-[#FBFBF9] text-[11.5px] font-mono"
                >
                  {TASK_COLS.map((c) => (
                    <option key={c.id} value={c.id}>
                      task: {c.id}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1 text-[11px] text-zinc-600">
                  <input
                    type="checkbox"
                    checked={tightBudget}
                    onChange={(e) => setTightBudget(e.target.checked)}
                  />
                  Tight budget
                </label>
                <button
                  onClick={() => runBanditRouteTrial(trialTask, tightBudget)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#3B4EE8] hover:bg-indigo-700 text-white text-[11.5px] font-medium"
                >
                  <Play className="w-3 h-3" />
                  Route Trial
                </button>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[480px] h-[164px]">
                {/* Horizontal gridlines */}
                {[0.4, 0.6, 0.8, 1.0].map((v) => (
                  <g key={v}>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={yFor(v)}
                      y2={yFor(v)}
                      stroke="#EFECE6"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 6}
                      y={yFor(v) + 3}
                      textAnchor="end"
                      fontSize="9.5"
                      fill="#71717A"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {v.toFixed(1)}
                    </text>
                  </g>
                ))}

                {/* Seeded vs Live vertical divider */}
                {firstLiveIdx > 0 && (
                  <g>
                    <line
                      x1={xFor(firstLiveIdx) - 4}
                      x2={xFor(firstLiveIdx) - 4}
                      y1={padT}
                      y2={H - padB}
                      stroke="#3B4EE8"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                    <text
                      x={xFor(firstLiveIdx)}
                      y={padT + 9}
                      fontSize="8.5"
                      fill="#3B4EE8"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      LIVE →
                    </text>
                  </g>
                )}

                <text
                  x={padL + 6}
                  y={padT + 9}
                  fontSize="8.5"
                  fill="#71717A"
                  fontFamily="JetBrains Mono, monospace"
                >
                  SEEDED HISTORY (12)
                </text>

                {/* Random baseline */}
                <path
                  d={randPath}
                  fill="none"
                  stroke="#A1A1AA"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />

                {/* Bandit reward curve */}
                <path
                  d={banditPath}
                  fill="none"
                  stroke="#15803D"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {curve.map((p, i) => (
                  <circle
                    key={p.step}
                    cx={xFor(i)}
                    cy={yFor(p.banditReward)}
                    r={p.source === 'live' ? 3.5 : 2.3}
                    fill={p.source === 'live' ? '#3B4EE8' : '#15803D'}
                  >
                    <title>
                      Step {p.step}: {p.label} — Bandit {p.banditReward.toFixed(3)} vs Rand {p.randomReward.toFixed(3)} ({p.source})
                    </title>
                  </circle>
                ))}
              </svg>
            </div>
          </section>

          {/* 2. Agent × Task-Type Posterior Heatmap */}
          <section className="p-4 rounded-xl bg-white border border-[#E5E3DC] shadow-card space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[12.5px] font-semibold text-[#18181B]">
                Agent × Task-Type Heatmap (Beta Posterior Means)
              </h3>
              <span className="text-[10px] font-mono text-zinc-400">
                Cell = E[θ] = α/(α+β) · n trials
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-[#E5E3DC] text-[10px] font-mono uppercase text-zinc-500">
                    <th className="py-2 pr-3 min-w-[175px]">Active Genome</th>
                    {TASK_COLS.map((c) => (
                      <th key={c.id} className="py-2 px-1.5 text-center min-w-[74px]">
                        {c.label}
                      </th>
                    ))}
                    <th className="py-2 pl-3 text-right">Trend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EEE8]">
                  {activeGenomes.map((g) => (
                    <tr key={g.id}>
                      <td className="py-2 pr-3">
                        <div className="font-semibold text-[#18181B]">
                          {g.displayName}{' '}
                          <span className="font-mono font-normal text-zinc-400">@v{g.version}</span>
                        </div>
                        <div className="text-[9.5px] font-mono text-zinc-400">{g.promptVersion}</div>
                      </td>
                      {TASK_COLS.map((c) => {
                        const post = projected.bandits[`${g.id}::${c.id}`];
                        if (!post) {
                          return (
                            <td key={c.id} className="p-1 text-center">
                              <div className="h-9 rounded bg-zinc-50 border border-zinc-100 text-zinc-300 flex items-center justify-center font-mono text-[10px]">
                                ·
                              </div>
                            </td>
                          );
                        }
                        const mean = posteriorMean(post);
                        const alphaTint = Math.max(0.12, Math.min(0.88, (mean - 0.45) * 1.65));
                        return (
                          <td key={c.id} className="p-1 text-center">
                            <div
                              className="h-9 rounded border border-emerald-200/80 flex flex-col items-center justify-center font-mono-num"
                              style={{
                                backgroundColor: `rgba(21, 128, 61, ${(alphaTint * 0.22).toFixed(2)})`,
                                color: mean >= 0.78 ? '#14532D' : '#3F3F46',
                              }}
                              title={`Beta(α=${post.alpha}, β=${post.beta}) · ${post.trials} trials · ${post.seeded ? 'seeded prior' : 'updated live'}`}
                            >
                              <span className="text-[11px] font-semibold">{mean.toFixed(2)}</span>
                              <span className="text-[8.5px] opacity-70">
                                n={post.trials}
                                {!post.seeded && ' ★'}
                              </span>
                            </div>
                          </td>
                        );
                      })}
                      <td className="py-2 pl-3 text-right">
                        <div className="inline-flex items-center">
                          <RewardSparkline values={g.rewardHistory} width={52} height={16} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. Evolution Operators & Genome Lineage Tree */}
          <section className="p-4 rounded-xl bg-white border border-[#E5E3DC] shadow-card space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h3 className="text-[12.5px] font-semibold text-[#18181B]">
                  Genome Lineage & Evolution Operators (with Rails)
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Originals are archived, never deleted. Safety rail blocks retiring the last active agent for any task type.
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  onClick={() => runShadowRefineChallenger('agent:debugger@v3')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F6F5F1] hover:bg-indigo-50 border border-[#E5E3DC] hover:border-indigo-300 text-[11px] font-medium text-[#18181B]"
                >
                  <Sparkles className="w-3 h-3 text-[#3B4EE8]" />
                  Refine Debugger Challenger
                </button>
                <button
                  onClick={mergeOverlappingAgents}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F6F5F1] hover:bg-teal-50 border border-[#E5E3DC] hover:border-teal-300 text-[11px] font-medium text-[#18181B]"
                >
                  <GitMerge className="w-3 h-3 text-teal-700" />
                  Merge Synth + Librarian
                </button>
                <button
                  onClick={() => attemptRetireAgent('agent:runner@v2')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-dashed border-rose-300 text-[11px] font-medium text-[#BE123C]"
                  title="Tests the safety rail preventing retiring the last active execution agent"
                >
                  <ShieldAlert className="w-3 h-3" />
                  Test: Retire Last Runner
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {allGenomes.map((g) => {
                const isRetired = g.status === 'retired';
                return (
                  <div
                    key={g.id}
                    className={`p-3 rounded-xl border text-[11.5px] space-y-1.5 ${
                      isRetired
                        ? 'bg-zinc-50 border-dashed border-zinc-300 opacity-75'
                        : 'bg-[#FBFBF9] border-[#E5E3DC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#18181B] font-mono text-[11px]">
                        {g.displayName}@v{g.version}
                      </span>
                      <span
                        className={`px-1.5 py-[1px] rounded text-[9px] font-mono uppercase ${
                          isRetired
                            ? 'bg-zinc-200 text-zinc-600'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {g.status}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-zinc-600 leading-snug">{g.promptSummary}</p>
                    {g.lineage.length > 0 && (
                      <div className="text-[9.5px] font-mono text-[#3B4EE8]">
                        {g.lineageOp ?? 'derived'} ← {g.lineage.map((l) => l.replace('agent:', '')).join(' + ')}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 border-t border-[#E5E3DC]/70">
                      <span className="text-[9.5px] font-mono text-zinc-400">
                        {g.supportedTasks.join(', ')}
                      </span>
                      {isRetired ? (
                        <button
                          onClick={() => reviveAgent(g.id)}
                          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#3B4EE8] hover:underline"
                        >
                          <RotateCcw className="w-2.5 h-2.5" /> Revive
                        </button>
                      ) : (
                        <button
                          onClick={() => attemptRetireAgent(g.id)}
                          className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400 hover:text-[#BE123C]"
                          title="Archive genome (blocked if last active agent for a task)"
                        >
                          <Trash2 className="w-2.5 h-2.5" /> Archive
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {retiredGenomes.length > 0 && (
              <div className="text-[10.5px] font-mono text-zinc-400">
                {retiredGenomes.length} archived genome(s) preserved in append-only ledger lineage.
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
