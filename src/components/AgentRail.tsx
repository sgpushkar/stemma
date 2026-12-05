import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  ChevronRight,
  ExternalLink,
  FlaskConical,
  GitFork,
  Link2,
  Lock,
  OctagonX,
  Pause,
  Pin,
  Play,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { AUTONOMY_LABELS, AUTONOMY_ORDER, RISK_TIER_META } from '../core/gateway';
import { INJECTED_FAILURES } from '../demo/seedData';
import { fnvHash } from '../core/hash';
import type { AutonomyLevel, FidelityLevel } from '../types/graph';
import {
  FIDELITY_META,
  HonestyPill,
  NODE_TYPE_META,
  RewardSparkline,
  VERDICT_META,
} from './nodeVisuals';

export const AgentRail: React.FC = () => {
  const {
    rightRailOpen,
    rightRailTab,
    setRightRailTab,
    projected,
    selectedNodeId,
    selectNode,
    flyToNode,
    setViewMode,
    toggleKillSwitch,
    approveIntent,
    rejectIntent,
    redirectIntent,
    proposeDemoT3Install,
    setAgentAutonomy,
    togglePauseAgent,
    setActiveModal,
    runReproduction,
    runWhatIfFork,
    activeRun,
    lastRunTrace,
    lastDiffExplainer,
    togglePinNode,
    deleteNode,
    addNoteToNode,
    addTagToNode,
    removeTagFromNode,
    setNodeCategory,
    createCustomCategory,
    setConnectFromNodeId,
    acceptGhostEdge,
    rejectGhostEdge,
  } = useResearchStore();

  // T3/T4 second confirmation tracking (§7 & §18)
  const [confirmingIntentId, setConfirmingIntentId] = useState<string | null>(null);
  const [redirectingId, setRedirectingId] = useState<string | null>(null);
  const [redirectText, setRedirectText] = useState('');

  // Experiment runner local form state
  const [selectedFidelity, setSelectedFidelity] = useState<FidelityLevel>('L1');
  const [selectedFailureId, setSelectedFailureId] = useState<string>('fail_oom_ram');
  const [lrMult, setLrMult] = useState<number>(3);

  // Node inspector local input state
  const [noteInput, setNoteInput] = useState('');
  const [notePrivate, setNotePrivate] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [newCatLabel, setNewCatLabel] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [showSimAgents, setShowSimAgents] = useState(false);

  if (!rightRailOpen) return null;

  const pendingIntents = Object.values(projected.intents).filter(
    (i) => i.state === 'pending'
  );
  const resolvedIntents = Object.values(projected.intents)
    .filter((i) => i.state !== 'pending')
    .sort((a, b) => (b.resolvedSeq ?? 0) - (a.resolvedSeq ?? 0))
    .slice(0, 3);

  const activeAgents = Object.values(projected.agents).filter(
    (a) => a.status === 'active'
  );
  const realAgents = activeAgents.filter((a) => a.honesty === 'real');
  const simAgents = activeAgents.filter((a) => a.honesty !== 'real');

  const fixPatterns = Object.values(projected.fixPatterns).sort(
    (a, b) => b.lastUsedSeq - a.lastUsedSeq
  );

  const selectedNode = selectedNodeId ? projected.nodes[selectedNodeId] : null;
  const connectedEdges = selectedNode
    ? Object.values(projected.edges).filter(
        (e) =>
          e.state !== 'rejected' &&
          (e.src === selectedNode.id || e.dst === selectedNode.id)
      )
    : [];

  return (
    <aside className="w-[332px] shrink-0 bg-[#FBFBF9] border-l border-[#E5E3DC] flex flex-col h-full overflow-hidden z-20">
      {/* Compact 3-tab rail switcher */}
      <div className="px-2.5 pt-2.5 pb-2 border-b border-[#E5E3DC] bg-[#FBFBF9] shrink-0">
        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#EFECE6] border border-[#E5E3DC]">
          <button
            onClick={() => setRightRailTab('live')}
            className={`relative py-1.5 px-2 rounded-[6px] text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-all ${
              rightRailTab === 'live'
                ? 'bg-white text-[#18181B] shadow-2xs'
                : 'text-zinc-600 hover:text-[#18181B]'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Agents</span>
            {pendingIntents.length > 0 && (
              <span className="ml-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-600 text-white text-[9.5px] font-mono font-semibold inline-flex items-center justify-center">
                {pendingIntents.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setRightRailTab('experiments')}
            className={`py-1.5 px-2 rounded-[6px] text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-all ${
              rightRailTab === 'experiments'
                ? 'bg-white text-[#18181B] shadow-2xs'
                : 'text-zinc-600 hover:text-[#18181B]'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Experiments</span>
          </button>

          <button
            onClick={() => setRightRailTab('inspect')}
            className={`py-1.5 px-2 rounded-[6px] text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-all ${
              rightRailTab === 'inspect'
                ? 'bg-white text-[#18181B] shadow-2xs'
                : 'text-zinc-600 hover:text-[#18181B]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Inspect</span>
          </button>
        </div>
      </div>

      {/* Scrollable content body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Global Kill Switch Banner */}
        {projected.killSwitchActive && (
          <div className="p-3 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] space-y-2">
            <div className="flex items-center gap-2 text-[#BE123C] text-[12px] font-semibold">
              <OctagonX className="w-4 h-4 shrink-0" />
              <span>Global Kill Switch Engaged</span>
            </div>
            <p className="text-[11px] text-rose-800/90 leading-relaxed">
              Every agent dispatch is blocked by the Action Gateway. Your canvas, notes, search, and time-travel stay fully usable offline.
            </p>
            <button
              onClick={toggleKillSwitch}
              className="w-full py-1.5 rounded-lg bg-[#BE123C] hover:bg-rose-800 text-white text-[11.5px] font-medium"
            >
              Release Kill Switch
            </button>
          </div>
        )}

        {/* ==================== TAB 1: LIVE AGENTS & GATEWAY ==================== */}
        {rightRailTab === 'live' && (
          <>
            {/* Pending Intents (Action Gateway — The Leash) */}
            <section className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                  Approval Queue ({pendingIntents.length})
                </span>
                <button
                  onClick={() => setActiveModal('phone')}
                  className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#3B4EE8] hover:underline"
                >
                  <Smartphone className="w-3 h-3" />
                  Phone Inbox
                </button>
              </div>
              <p className="text-[10.5px] text-zinc-500 px-0.5 -mt-1">
                Agents pause here before installing packages or editing code.
              </p>

              {pendingIntents.length === 0 ? (
                <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] text-center space-y-2">
                  <div className="text-[11.5px] text-zinc-500">
                    No pending intents awaiting human sign-off.
                  </div>
                  <button
                    onClick={() => proposeDemoT3Install()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#E5E3DC] bg-[#FBFBF9] hover:bg-zinc-100 text-[11px] font-medium text-zinc-700"
                  >
                    <Plus className="w-3 h-3" />
                    Queue Demo T3 Install
                  </button>
                </div>
              ) : (
                pendingIntents.map((intent) => {
                  const tierMeta = RISK_TIER_META[intent.tier];
                  const isConfirming = confirmingIntentId === intent.id;
                  const isRedirecting = redirectingId === intent.id;

                  return (
                    <div
                      key={intent.id}
                      className="p-3 rounded-xl bg-white border border-amber-300 shadow-card space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-1.5 py-[1px] rounded border text-[9.5px] font-mono font-semibold ${tierMeta.badgeClass}`}
                          >
                            {tierMeta.short}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">
                            {intent.id} · {intent.agentId.replace('agent:', '')}
                          </span>
                        </div>
                        <button
                          onClick={() => setActiveModal('phone')}
                          className="text-[10px] font-mono text-[#3B4EE8] hover:underline shrink-0"
                          title="Approve via signed mobile deep link"
                        >
                          Phone ↗
                        </button>
                      </div>

                      <div className="text-[12.5px] font-semibold text-[#18181B] leading-snug">
                        {intent.title}
                      </div>

                      <p className="text-[11px] text-zinc-600 leading-relaxed">
                        <strong className="font-medium text-zinc-800">Why:</strong> {intent.why}
                      </p>

                      <pre className="p-2 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC] text-[10px] font-mono text-zinc-700 overflow-x-auto whitespace-pre-wrap">
                        {intent.preview}
                      </pre>

                      <div className="text-[10px] font-mono text-zinc-400">
                        Est: {intent.costEstimate}
                      </div>

                      {isRedirecting ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            redirectIntent(intent.id, redirectText);
                            setRedirectText('');
                            setRedirectingId(null);
                          }}
                          className="flex items-center gap-1 pt-1"
                        >
                          <input
                            value={redirectText}
                            onChange={(e) => setRedirectText(e.target.value)}
                            placeholder="Inject instruction (e.g. use pure numpy)…"
                            className="flex-1 px-2 py-1 text-[11px] rounded border border-[#E5E3DC] focus:outline-none focus:border-[#3B4EE8]"
                            autoFocus
                          />
                          <button
                            type="submit"
                            className="p-1.5 rounded bg-[#3B4EE8] text-white"
                            title="Send redirect"
                          >
                            <Send className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRedirectingId(null)}
                            className="p-1 text-zinc-400 hover:text-zinc-700"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : isConfirming ? (
                        <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                          <div className="text-[10.5px] font-medium text-amber-900 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{intent.tier} requires 2nd confirmation (§7)</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => {
                                approveIntent(intent.id, 'web');
                                setConfirmingIntentId(null);
                              }}
                              className="flex-1 py-1 rounded-md bg-[#15803D] hover:bg-emerald-800 text-white text-[11px] font-semibold"
                            >
                              Confirm Execute
                            </button>
                            <button
                              onClick={() => setConfirmingIntentId(null)}
                              className="px-2.5 py-1 rounded-md bg-white border border-amber-200 text-[11px] text-zinc-600"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            onClick={() => {
                              if (intent.requiresSecondConfirm) {
                                setConfirmingIntentId(intent.id);
                              } else {
                                approveIntent(intent.id, 'web');
                              }
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-[11.5px] font-medium transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            onClick={() => rejectIntent(intent.id, 'web')}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-[#BE123C] text-[11.5px] font-medium"
                          >
                            Reject
                          </button>
                          <button
                            onClick={() => setRedirectingId(intent.id)}
                            className="px-2 py-1.5 rounded-lg bg-white border border-[#E5E3DC] hover:bg-zinc-50 text-zinc-600 text-[11px]"
                            title="Redirect agent with new instruction"
                          >
                            Redirect
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {resolvedIntents.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  {resolvedIntents.map((ri) => (
                    <div
                      key={ri.id}
                      className="px-2.5 py-1.5 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC] flex items-center justify-between gap-2 text-[10.5px]"
                    >
                      <span className="truncate text-zinc-600">
                        <span className="font-mono text-zinc-400 mr-1">{ri.id}</span>
                        {ri.title}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[9.5px] uppercase px-1.5 py-[1px] rounded ${
                          ri.state === 'executed' || ri.state === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ri.state === 'rejected'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {ri.state === 'executed'
                          ? ri.approvedVia && ri.approvedVia !== 'web'
                            ? `ok (${ri.approvedVia})`
                            : 'executed'
                          : ri.state}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Agent Guild — Real Engines */}
            <section className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500">
                  Guild · Live Engines ({realAgents.length})
                </span>
                <button
                  onClick={() => setActiveModal('evolution')}
                  className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#3B4EE8] hover:underline"
                >
                  <Activity className="w-3 h-3" />
                  Evolution
                </button>
              </div>

              <div className="space-y-2">
                {realAgents.map((agent) => {
                  const lastR = agent.rewardHistory[agent.rewardHistory.length - 1] ?? 0.75;
                  const pctBudget = Math.min(
                    100,
                    Math.round((agent.budget.tokensUsed / agent.budget.tokensMax) * 100)
                  );
                  return (
                    <div
                      key={agent.id}
                      className={`p-2.5 rounded-xl bg-white border transition-colors space-y-2 ${
                        agent.paused ? 'border-zinc-200 opacity-70' : 'border-[#E5E3DC] shadow-2xs'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              agent.paused ? 'bg-zinc-300' : 'bg-emerald-600'
                            }`}
                          />
                          <span className="text-[12px] font-semibold text-[#18181B] truncate">
                            {agent.displayName}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            @v{agent.version}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <RewardSparkline values={agent.rewardHistory} width={48} height={15} />
                          <span className="text-[10.5px] font-mono-num font-semibold text-emerald-700">
                            {lastR.toFixed(2)}
                          </span>
                          <button
                            onClick={() => togglePauseAgent(agent.id)}
                            className="p-1 rounded hover:bg-zinc-100 text-zinc-500 hover:text-[#18181B]"
                            title={agent.paused ? 'Resume agent' : 'Pause agent'}
                          >
                            {agent.paused ? (
                              <Play className="w-3 h-3" />
                            ) : (
                              <Pause className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        <div className="text-[11px] font-medium text-zinc-800 leading-snug">
                          {agent.currentStep}
                        </div>
                        <div className="text-[10.5px] text-zinc-500 leading-snug">
                          {agent.currentWhy}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F2F0EA]">
                        <div className="flex items-center gap-1 text-[10px] text-zinc-400 font-mono-num">
                          <span>conf {Math.round(agent.confidence * 100)}%</span>
                          <span>·</span>
                          <span title="Token budget utilization">{pctBudget}% cap</span>
                        </div>
                        <select
                          value={agent.autonomyLevel}
                          onChange={(e) =>
                            setAgentAutonomy(agent.id, e.target.value as AutonomyLevel)
                          }
                          disabled={agent.readOnly}
                          aria-label={`${agent.displayName} autonomy dial`}
                          className="text-[10.5px] font-medium bg-[#F6F5F1] border border-[#E5E3DC] rounded px-1.5 py-0.5 text-zinc-700 focus:outline-none focus:border-[#3B4EE8]"
                        >
                          {AUTONOMY_ORDER.map((lvl) => (
                            <option key={lvl} value={lvl}>
                              {AUTONOMY_LABELS[lvl].short}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Agent Guild — Simulated / Cassette Roles (collapsed by default for clarity) */}
            <section className="space-y-2 pb-4 pt-1 border-t border-[#E5E3DC]">
              <button
                onClick={() => setShowSimAgents(!showSimAgents)}
                className="w-full flex items-center justify-between px-0.5 py-1 text-left"
              >
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500">
                  More Guild Roles ({simAgents.length})
                </span>
                <span className="flex items-center gap-1.5">
                  <HonestyPill tag="simulated" compact />
                  <span className="text-[10px] font-mono text-zinc-400">
                    {showSimAgents ? '▾' : '▸'}
                  </span>
                </span>
              </button>

              {showSimAgents && (
                <>
                  <div className="space-y-1.5">
                    {simAgents.map((agent) => {
                      const lastR = agent.rewardHistory[agent.rewardHistory.length - 1] ?? 0.78;
                      return (
                        <div
                          key={agent.id}
                          className={`px-2.5 py-2 rounded-lg bg-white/80 border border-[#E5E3DC] space-y-1 ${
                            agent.paused ? 'opacity-60' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[11.5px] font-medium text-[#18181B] truncate">
                                {agent.displayName}
                              </span>
                              <span className="text-[9.5px] font-mono text-zinc-400">
                                @v{agent.version}
                              </span>
                              {agent.readOnly && (
                                <span className="text-[8.5px] font-mono uppercase px-1 rounded bg-zinc-100 text-zinc-500">
                                  RO
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <RewardSparkline values={agent.rewardHistory} width={38} height={13} color="#52525B" />
                              <span className="text-[10px] font-mono-num text-zinc-600">
                                {lastR.toFixed(2)}
                              </span>
                              <button
                                onClick={() => togglePauseAgent(agent.id)}
                                className="p-0.5 rounded hover:bg-zinc-100 text-zinc-400"
                                title={agent.paused ? 'Resume' : 'Pause'}
                              >
                                {agent.paused ? <Play className="w-2.5 h-2.5" /> : <Pause className="w-2.5 h-2.5" />}
                              </button>
                            </div>
                          </div>
                          <div className="text-[10.5px] text-zinc-500 leading-snug truncate" title={agent.currentWhy}>
                            {agent.currentStep}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Interactive rail test button */}
                  <button
                    onClick={() =>
                      setAgentAutonomy('agent:debugger@v3', 'within_budget', 'agent:debugger@v3')
                    }
                    className="w-full py-1.5 px-2.5 rounded-lg border border-dashed border-zinc-300 text-[10.5px] font-mono text-zinc-500 hover:text-[#BE123C] hover:border-rose-300 hover:bg-rose-50/40 transition-colors"
                  >
                    Test Safety Rail: Block self-escalation →
                  </button>
                </>
              )}
            </section>
          </>
        )}

        {/* ==================== TAB 2: EXPERIMENTS & SELF-HEAL ==================== */}
        {rightRailTab === 'experiments' && (
          <>
            {/* Self-healing Reproduction Runner */}
            <section className="p-3 rounded-xl bg-white border border-[#E5E3DC] shadow-card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#18181B]">
                  Self-Healing CPU Sandbox
                </span>
                <HonestyPill tag="injected_failure" compact />
              </div>
              <p className="text-[10.5px] text-zinc-500 -mt-1.5 leading-snug">
                Runs PyTorch code offline, catches crashes, and saves fixes for next time.
              </p>

              {/* Fidelity Ladder L0-L3 */}
              <div className="space-y-1">
                <div className="text-[10px] font-mono uppercase text-zinc-500">
                  Run Scale (Fidelity)
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(['L0', 'L1', 'L2', 'L3'] as FidelityLevel[]).map((fid) => (
                    <button
                      key={fid}
                      onClick={() => setSelectedFidelity(fid)}
                      className={`py-1 rounded border text-[10.5px] font-mono font-medium transition-colors ${
                        selectedFidelity === fid
                          ? 'bg-[#18181B] text-white border-[#18181B]'
                          : fid === 'L3'
                            ? 'bg-violet-50/60 text-violet-700 border-violet-200 border-dashed'
                            : 'bg-[#FBFBF9] text-zinc-700 border-[#E5E3DC] hover:bg-white'
                      }`}
                    >
                      {fid}
                    </button>
                  ))}
                </div>
                <div className="text-[10px] text-amber-800 bg-amber-50/80 border border-amber-200/70 rounded px-2 py-1 leading-snug">
                  {FIDELITY_META[selectedFidelity].honestyNote}
                </div>
              </div>

              {/* 10 Injected Failure Selector */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase text-zinc-500">
                  <span>Crash Scenarios (10)</span>
                  <span>max 3 tries</span>
                </div>
                <select
                  value={selectedFailureId}
                  onChange={(e) => setSelectedFailureId(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg border border-[#E5E3DC] bg-[#FBFBF9] text-[11.5px] text-[#18181B] focus:outline-none focus:border-[#3B4EE8]"
                >
                  {INJECTED_FAILURES.map((f) => {
                    const h = fnvHash(f.signature, 10);
                    const known = fixPatterns.some(
                      (fp) => fp.signatureHash === h || fp.signature === f.signature
                    );
                    return (
                      <option key={f.id} value={f.id}>
                        {known ? '✓ [IN FIX LIB] ' : f.requiresT3Approval ? '⚠ [T3] ' : '• '}
                        {f.name}
                      </option>
                    );
                  })}
                </select>
                {(() => {
                  const chosen = INJECTED_FAILURES.find((f) => f.id === selectedFailureId);
                  if (!chosen) return null;
                  const h = fnvHash(chosen.signature, 10);
                  const known = fixPatterns.find(
                    (fp) => fp.signatureHash === h || fp.signature === chosen.signature
                  );
                  return (
                    <div className="text-[10.5px] text-zinc-500 leading-snug">
                      {known ? (
                        <span className="text-emerald-700 font-medium">
                          2nd-run hit ready: <code className="font-mono">{known.id}</code> will prevent this failure with 0 retries!
                        </span>
                      ) : chosen.requiresT3Approval ? (
                        <span className="text-amber-700">
                          Will fail attempt 1 & pause for human <strong>T3 approval</strong> (Web or Phone).
                        </span>
                      ) : (
                        <span>
                          Will fail attempt 1 → Debugger patches & saves to Fix Library → run again to see 0-retry hit.
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>

              <button
                onClick={() =>
                  runReproduction({
                    failureId: selectedFailureId,
                    fidelity: selectedFidelity,
                  })
                }
                disabled={Boolean(activeRun) || projected.killSwitchActive}
                className="w-full py-2 rounded-lg bg-[#3B4EE8] hover:bg-indigo-700 disabled:opacity-50 text-white text-[12px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                {activeRun ? 'Running in Sandbox…' : `Run Reproduction (${selectedFidelity})`}
              </button>

              <div className="text-[9.5px] font-mono text-zinc-400 text-center">
                sandbox: non-root · network=OFF · 4 CPU · 4 GB RAM cap
              </div>

              {(activeRun || lastRunTrace) && (
                <div className="mt-2 p-2.5 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-[#18181B] truncate">
                      {activeRun ? activeRun.label : lastRunTrace?.label}
                    </span>
                    <span
                      className={`text-[9.5px] font-mono uppercase px-1.5 py-[1px] rounded ${
                        activeRun
                          ? 'bg-indigo-100 text-[#3B4EE8]'
                          : lastRunTrace?.outcome === 'paused'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {activeRun ? 'live' : lastRunTrace?.outcome === 'paused' ? 'paused' : 'done'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    {(activeRun?.steps ?? lastRunTrace?.steps ?? []).map((st) => (
                      <div
                        key={st.id}
                        className="flex items-start gap-2 text-[10.5px] leading-snug"
                      >
                        <span
                          className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                            st.status === 'done'
                              ? 'bg-emerald-600'
                              : st.status === 'failed'
                                ? 'bg-[#BE123C]'
                                : st.status === 'waiting'
                                  ? 'bg-amber-500 animate-pulse'
                                  : st.status === 'running'
                                    ? 'bg-[#3B4EE8] animate-pulse'
                                    : 'bg-zinc-300'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={`font-medium ${
                              st.status === 'pending'
                                ? 'text-zinc-400'
                                : st.status === 'failed'
                                  ? 'text-[#BE123C]'
                                  : 'text-[#18181B]'
                            }`}
                          >
                            {st.label}
                          </div>
                          {st.detail && (
                            <div className="text-[10px] font-mono text-zinc-500 truncate" title={st.detail}>
                              {st.detail}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* What-If Branch Fork + Diff Explainer */}
            <section className="p-3 rounded-xl bg-white border border-[#E5E3DC] shadow-card space-y-2.5">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#18181B]">
                <GitFork className="w-3.5 h-3.5 text-amber-600" />
                <span>What-If Fork & Diff Explainer</span>
              </div>
              <p className="text-[11px] text-zinc-500 leading-snug">
                Creates a zero-copy ledger branch with a <code className="font-mono text-[10px]">config_diff</code>, reruns L1, and attributes metric deltas.
              </p>
              <div className="flex items-center gap-1">
                {[0.5, 1.5, 3, 5].map((m) => (
                  <button
                    key={m}
                    onClick={() => setLrMult(m)}
                    className={`flex-1 py-1 rounded border text-[11px] font-mono ${
                      lrMult === m
                        ? 'bg-amber-50 border-amber-400 text-amber-900 font-semibold'
                        : 'bg-[#FBFBF9] border-[#E5E3DC] text-zinc-600 hover:bg-white'
                    }`}
                  >
                    {m}× lr
                  </button>
                ))}
              </div>
              <button
                onClick={() => runWhatIfFork(lrMult)}
                className="w-full py-1.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 text-white text-[12px] font-medium inline-flex items-center justify-center gap-1.5"
              >
                <GitFork className="w-3.5 h-3.5" />
                Fork “what-if/lr-{lrMult}x” & Rerun
              </button>

              {lastDiffExplainer && (
                <div className="mt-2 p-2.5 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC] space-y-2">
                  <div className="flex items-center justify-between text-[10.5px] font-mono">
                    <span className="font-semibold text-[#18181B]">{lastDiffExplainer.branchName}</span>
                    <span
                      className={
                        lastDiffExplainer.deltaPpl > 0
                          ? 'text-[#BE123C] font-semibold'
                          : 'text-[#15803D] font-semibold'
                      }
                    >
                      Δ {lastDiffExplainer.deltaPpl > 0 ? '+' : ''}
                      {lastDiffExplainer.deltaPpl} ppl
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-center font-mono-num text-[10.5px]">
                    <div className="bg-white rounded border border-[#E5E3DC] py-1">
                      <div className="text-zinc-400 text-[9px]">main (run_2)</div>
                      <div className="font-semibold">{lastDiffExplainer.baselinePpl}</div>
                    </div>
                    <div className="bg-white rounded border border-amber-200 py-1">
                      <div className="text-amber-700 text-[9px]">fork ({lastDiffExplainer.multiplier}× lr)</div>
                      <div className="font-semibold">{lastDiffExplainer.forkedPpl}</div>
                    </div>
                  </div>
                  <p className="text-[10.5px] text-zinc-600 leading-snug">
                    {lastDiffExplainer.summary}
                  </p>
                  <div className="space-y-1">
                    <div className="text-[9.5px] font-mono uppercase text-zinc-400">
                      1-at-a-time Ablation Attribution
                    </div>
                    {lastDiffExplainer.attributions.map((a) => (
                      <div key={a.key} className="space-y-0.5">
                        <div className="flex justify-between text-[10px] font-mono text-zinc-600">
                          <span className="truncate pr-2">{a.key}</span>
                          <span className="shrink-0">{a.sharePct}% ({a.delta})</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-zinc-200 overflow-hidden">
                          <div
                            className="h-full bg-amber-500 rounded-full"
                            style={{ width: `${a.sharePct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Research Memory: Fix Library */}
            <section className="space-y-2 pb-4">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-zinc-500 flex items-center gap-1">
                  <Wrench className="w-3 h-3 text-teal-700" />
                  Fix Library ({fixPatterns.length})
                </span>
                <span className="text-[9.5px] font-mono text-zinc-400">sig-hash memory</span>
              </div>
              {fixPatterns.map((fp) => (
                <div
                  key={fp.id}
                  className="p-2.5 rounded-lg bg-white border border-[#E5E3DC] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                    <span className="font-semibold text-teal-800">{fp.id}</span>
                    <span className="text-emerald-700">
                      {fp.successCount} ok / {fp.failureCount} fail
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-rose-700 truncate" title={fp.signature}>
                    {fp.signature}
                  </div>
                  <div className="text-[10.5px] text-zinc-600 leading-snug">{fp.summary}</div>
                  <div className="text-[9px] font-mono text-zinc-400">
                    hash {fp.signatureHash} · last used seq #{fp.lastUsedSeq}
                  </div>
                </div>
              ))}
            </section>
          </>
        )}

        {/* ==================== TAB 3: NODE INSPECTOR ==================== */}
        {rightRailTab === 'inspect' && (
          <>
            {!selectedNode || selectedNode.deleted ? (
              <div className="p-6 text-center rounded-xl bg-white border border-dashed border-[#D6D3C9] space-y-2 mt-4">
                <Sparkles className="w-5 h-5 text-zinc-300 mx-auto" />
                <div className="text-[12.5px] font-medium text-zinc-700">No node selected</div>
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Click any card on the canvas, topic view, or table to inspect its provenance, breadcrumb, notes, tags, logs, or metrics.
                </p>
              </div>
            ) : (
              (() => {
                const meta = NODE_TYPE_META[selectedNode.type];
                const Icon = meta.Icon;
                const topic = projected.topics[selectedNode.topicId];
                const verdict =
                  selectedNode.type === 'claim'
                    ? VERDICT_META[selectedNode.meta.verdict ?? 'untested']
                    : null;
                const fidelity = selectedNode.meta.fidelity
                  ? FIDELITY_META[selectedNode.meta.fidelity]
                  : null;

                return (
                  <div className="space-y-3.5 pb-6">
                    {/* Node Header Card */}
                    <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] shadow-card space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium uppercase"
                          style={{ backgroundColor: meta.bg, color: meta.color }}
                        >
                          <Icon className="w-3 h-3" />
                          {meta.label}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => togglePinNode(selectedNode.id)}
                            className={`p-1 rounded border text-xs transition-colors ${
                              selectedNode.pinned
                                ? 'bg-indigo-50 border-indigo-200 text-[#3B4EE8]'
                                : 'border-transparent text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700'
                            }`}
                            title={
                              selectedNode.pinned
                                ? 'Pinned (excluded from Leiden reclustering)'
                                : 'Pin node to exclude from reclustering'
                            }
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setViewMode('graph');
                              setConnectFromNodeId(selectedNode.id);
                            }}
                            className="p-1 rounded text-zinc-400 hover:bg-zinc-100 hover:text-[#3B4EE8]"
                            title="Connect to another node on canvas"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => deleteNode(selectedNode.id)}
                            className="p-1 rounded text-zinc-400 hover:bg-rose-50 hover:text-[#BE123C]"
                            title="Soft-delete node (undoable tombstone)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <h3 className="text-[14px] font-semibold text-[#18181B] leading-snug">
                        {selectedNode.title}
                      </h3>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <HonestyPill tag={selectedNode.honesty} />
                        {selectedNode.untrusted && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded bg-amber-50 border border-amber-200 text-[9px] font-mono text-amber-800 uppercase">
                            <ShieldAlert className="w-2.5 h-2.5" />
                            Untrusted Data
                          </span>
                        )}
                        {verdict && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-[1px] rounded-full border text-[10px] font-medium ${verdict.pill}`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: verdict.dot }}
                            />
                            {verdict.label}
                          </span>
                        )}
                        {fidelity && (
                          <span
                            className={`px-1.5 py-[1px] rounded border text-[9.5px] font-mono ${fidelity.pill}`}
                          >
                            {fidelity.label}
                          </span>
                        )}
                      </div>

                      {selectedNode.breadcrumb && (
                        <div className="text-[10.5px] text-zinc-500 italic bg-[#F6F5F1] px-2 py-1 rounded border border-[#E5E3DC]">
                          Breadcrumb: {selectedNode.breadcrumb}
                        </div>
                      )}

                      <p className="text-[12px] text-zinc-700 leading-relaxed">
                        {selectedNode.summary}
                      </p>

                      {selectedNode.url && (
                        <a
                          href={selectedNode.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-[#3B4EE8] hover:underline break-all"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          {selectedNode.url.replace(/^https?:\/\//, '')}
                        </a>
                      )}

                      <div className="pt-2 border-t border-[#F0EEE8] grid grid-cols-2 gap-1 text-[10px] font-mono text-zinc-400">
                        <span>seq #{selectedNode.createdSeq}</span>
                        <span className="text-right truncate">{selectedNode.createdBy}</span>
                        <span className="truncate">hash {selectedNode.contentHash}</span>
                        <span className="text-right truncate">{topic?.label}</span>
                      </div>
                    </div>

                    {/* Claim-specific critic card */}
                    {selectedNode.type === 'claim' && (
                      <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] space-y-2">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                          Claim Provenance & Critic
                        </div>
                        {selectedNode.meta.expectedMetric && (
                          <div className="text-[11px] font-mono bg-[#F6F5F1] px-2 py-1 rounded border border-[#E5E3DC]">
                            Target: {selectedNode.meta.expectedMetric}
                          </div>
                        )}
                        {selectedNode.meta.sourceSpan && (
                          <div className="text-[11px] text-zinc-600">
                            Span: {selectedNode.meta.sourceSpan}
                          </div>
                        )}
                        {selectedNode.meta.criticNote && (
                          <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2">
                            <strong>Critic (read-only):</strong> {selectedNode.meta.criticNote}
                          </div>
                        )}
                        <button
                          onClick={() => setRightRailTab('experiments')}
                          className="w-full py-1.5 rounded-lg bg-[#3B4EE8] text-white text-[11.5px] font-medium hover:bg-indigo-700"
                        >
                          Run / Reproduce This Claim →
                        </button>
                      </div>
                    )}

                    {/* Run-specific Metrics, Env Hash, Logs & Fork button */}
                    {selectedNode.type === 'run' && (
                      <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                            Run Artifact & Logs
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {selectedNode.meta.envLockHash}
                          </span>
                        </div>

                        {selectedNode.meta.metrics && (
                          <div className="grid grid-cols-2 gap-1.5 font-mono-num">
                            {Object.entries(selectedNode.meta.metrics).map(([k, v]) => (
                              <div
                                key={k}
                                className="px-2 py-1.5 rounded bg-[#F6F5F1] border border-[#E5E3DC]"
                              >
                                <div className="text-[9px] text-zinc-500">{k}</div>
                                <div className="text-[12px] font-semibold text-[#18181B]">
                                  {String(v)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {selectedNode.meta.gapExplanation && (
                          <p className="text-[11px] text-zinc-600 bg-amber-50/70 border border-amber-200 rounded-lg p-2 leading-snug">
                            <strong>Diff / Gap:</strong> {selectedNode.meta.gapExplanation}
                          </p>
                        )}

                        {selectedNode.meta.logs && (
                          <pre className="p-2.5 rounded-lg bg-[#18181B] text-zinc-200 text-[9.5px] font-mono overflow-x-auto max-h-44 leading-relaxed">
                            {selectedNode.meta.logs.join('\n')}
                          </pre>
                        )}

                        <button
                          onClick={() => runWhatIfFork(3)}
                          className="w-full py-1.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 text-white text-[11.5px] font-medium inline-flex items-center justify-center gap-1.5"
                        >
                          <GitFork className="w-3.5 h-3.5" />
                          Fork What-If (lr = 3×)
                        </button>
                      </div>
                    )}

                    {/* Fix-specific diff */}
                    {selectedNode.meta.fixDiff && (
                      <div className="p-3 rounded-xl bg-white border border-teal-200 space-y-1.5">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-teal-800">
                          Patch Diff ({selectedNode.meta.fixPatternId ?? 'env'})
                        </div>
                        <pre className="p-2 rounded-lg bg-[#18181B] text-emerald-300 text-[9.5px] font-mono overflow-x-auto whitespace-pre-wrap">
                          {selectedNode.meta.fixDiff}
                        </pre>
                      </div>
                    )}

                    {/* Custom Category & Tags */}
                    <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                          Category & Tags
                        </span>
                        <button
                          onClick={() => setAddingCat(!addingCat)}
                          className="text-[10px] text-[#3B4EE8] hover:underline"
                        >
                          + New category
                        </button>
                      </div>

                      {addingCat && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!newCatLabel.trim()) return;
                            createCustomCategory(newCatLabel, '#7C3AED', selectedNode.id);
                            setNewCatLabel('');
                            setAddingCat(false);
                          }}
                          className="flex gap-1"
                        >
                          <input
                            value={newCatLabel}
                            onChange={(e) => setNewCatLabel(e.target.value)}
                            placeholder="Category name…"
                            className="flex-1 px-2 py-1 text-[11px] rounded border border-[#E5E3DC]"
                          />
                          <button className="px-2 py-1 bg-[#18181B] text-white rounded text-[11px]">
                            Add
                          </button>
                        </form>
                      )}

                      <select
                        value={selectedNode.category ?? ''}
                        onChange={(e) =>
                          setNodeCategory(selectedNode.id, e.target.value || undefined)
                        }
                        className="w-full px-2 py-1 rounded border border-[#E5E3DC] bg-[#FBFBF9] text-[11.5px]"
                      >
                        <option value="">No custom category</option>
                        {projected.customCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>

                      <div className="flex flex-wrap gap-1">
                        {selectedNode.tags.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F6F5F1] border border-[#E5E3DC] text-[10px] font-mono text-zinc-700"
                          >
                            #{t}
                            <button
                              onClick={() => removeTagFromNode(selectedNode.id, t)}
                              className="text-zinc-400 hover:text-rose-600"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          addTagToNode(selectedNode.id, tagInput);
                          setTagInput('');
                        }}
                        className="flex gap-1"
                      >
                        <input
                          value={tagInput}
                          onChange={(e) => setTagInput(e.target.value)}
                          placeholder="Add tag…"
                          className="flex-1 px-2 py-1 text-[11px] font-mono rounded border border-[#E5E3DC] focus:outline-none focus:border-[#3B4EE8]"
                        />
                        <button
                          type="submit"
                          className="px-2 py-1 rounded border border-[#E5E3DC] bg-[#FBFBF9] hover:bg-zinc-100 text-[11px]"
                        >
                          +
                        </button>
                      </form>
                    </div>

                    {/* Researcher Notes (with private redaction toggle §13) */}
                    <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] space-y-2">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Notes ({selectedNode.notes.length})
                      </span>
                      {selectedNode.notes.map((nt) => (
                        <div
                          key={nt.id}
                          className={`p-2 rounded-lg border text-[11.5px] space-y-0.5 ${
                            nt.private
                              ? 'bg-amber-50/50 border-amber-200'
                              : 'bg-[#F6F5F1] border-[#E5E3DC]'
                          }`}
                        >
                          <div className="text-zinc-800 leading-snug">{nt.text}</div>
                          <div className="flex items-center justify-between text-[9.5px] font-mono text-zinc-400">
                            <span>seq #{nt.seq}</span>
                            {nt.private && (
                              <span className="inline-flex items-center gap-0.5 text-amber-700">
                                <Lock className="w-2.5 h-2.5" /> private (redactable)
                              </span>
                            )}
                          </div>
                        </div>
                      ))}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!noteInput.trim()) return;
                          addNoteToNode(selectedNode.id, noteInput, notePrivate);
                          setNoteInput('');
                        }}
                        className="space-y-1.5"
                      >
                        <textarea
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder="Append immutable note (NoteAdded event)…"
                          rows={2}
                          className="w-full px-2 py-1.5 text-[11.5px] rounded-lg border border-[#E5E3DC] focus:outline-none focus:border-[#3B4EE8] resize-none"
                        />
                        <div className="flex items-center justify-between">
                          <label className="inline-flex items-center gap-1 text-[10.5px] text-zinc-500 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={notePrivate}
                              onChange={(e) => setNotePrivate(e.target.checked)}
                              className="rounded"
                            />
                            Private (redact on export)
                          </label>
                          <button
                            type="submit"
                            className="px-2.5 py-1 rounded-md bg-[#18181B] text-white text-[11px] font-medium"
                          >
                            Save Note
                          </button>
                        </div>
                      </form>
                    </div>

                    {/* Linked Edges */}
                    <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] space-y-2">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Connections ({connectedEdges.length})
                      </span>
                      {connectedEdges.length === 0 ? (
                        <div className="text-[11px] text-zinc-400">No linked nodes yet.</div>
                      ) : (
                        <div className="space-y-1.5">
                          {connectedEdges.map((e) => {
                            const otherId = e.src === selectedNode.id ? e.dst : e.src;
                            const other = projected.nodes[otherId];
                            if (!other || other.deleted) return null;
                            const isGhost = e.state === 'ghost';
                            return (
                              <div
                                key={e.id}
                                className={`p-2 rounded-lg border text-[11px] space-y-1 ${
                                  isGhost
                                    ? 'border-dashed border-indigo-300 bg-indigo-50/35'
                                    : 'border-[#E5E3DC] bg-[#FBFBF9]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <button
                                    onClick={() => {
                                      selectNode(other.id, true);
                                      flyToNode(other.id);
                                    }}
                                    className="font-medium text-[#18181B] hover:text-[#3B4EE8] truncate inline-flex items-center gap-1 text-left"
                                  >
                                    <ChevronRight className="w-3 h-3 shrink-0 text-zinc-400" />
                                    <span className="truncate">{other.title}</span>
                                  </button>
                                  <span className="text-[9.5px] font-mono text-zinc-500 shrink-0">
                                    {e.type}
                                  </span>
                                </div>
                                {isGhost && (
                                  <div className="flex items-center justify-between pt-0.5">
                                    <span className="text-[9.5px] font-mono text-[#3B4EE8]">
                                      ghost · conf {e.confidence.toFixed(2)}
                                    </span>
                                    <div className="flex gap-1">
                                      <button
                                        onClick={() => acceptGhostEdge(e.id)}
                                        className="px-1.5 py-0.5 rounded bg-[#15803D] text-white text-[9.5px]"
                                      >
                                        Accept
                                      </button>
                                      <button
                                        onClick={() => rejectGhostEdge(e.id)}
                                        className="px-1.5 py-0.5 rounded border border-rose-200 text-[#BE123C] text-[9.5px]"
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()
            )}
          </>
        )}
      </div>
    </aside>
  );
};
