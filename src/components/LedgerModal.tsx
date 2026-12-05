import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  History,
  Play,
  ScrollText,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { buildSnapshotRecord, getBranchEventLineage } from '../core/ledger';
import { runAcceptanceTestSuite, type TestResult } from '../core/testSuite';
import type { LLMMode } from '../types/graph';

export const LedgerModal: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    events,
    activeWs,
    activeBranch,
    projected,
    setReplaySeq,
    llmRouter,
    setLLMMode,
    toggleCloudCircuit,
    toggleOllamaCircuit,
  } = useResearchStore();

  const [tab, setTab] = useState<'events' | 'tests' | 'llm'>('events');
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');
  const [testResults, setTestResults] = useState<TestResult[] | null>(null);

  const lineage = useMemo(
    () => getBranchEventLineage(events, activeWs, activeBranch).slice().reverse(),
    [events, activeWs, activeBranch]
  );

  const filteredEvents = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return lineage;
    return lineage.filter(
      (e) =>
        e.type.toLowerCase().includes(q) ||
        e.actor.toLowerCase().includes(q) ||
        String(e.seq).includes(q) ||
        JSON.stringify(e.payload).toLowerCase().includes(q)
    );
  }, [lineage, filterText]);

  const snap = useMemo(() => buildSnapshotRecord(projected), [projected]);

  if (activeModal !== 'ledger') return null;

  const inspectedEv =
    filteredEvents.find((e) => e.seq === selectedSeq) ?? filteredEvents[0] ?? null;

  const passedCount = testResults ? testResults.filter((t) => t.passed).length : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-5xl bg-white rounded-2xl border border-[#E5E3DC] shadow-popover overflow-hidden flex flex-col max-h-[86vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E5E3DC] flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif-editorial text-2xl text-[#18181B]">
              Research Ledger, Cassettes & Verification
            </h2>
            <div className="text-[11px] font-mono text-zinc-500 mt-0.5 flex items-center gap-3 flex-wrap">
              <span>ws: {activeWs}</span>
              <span>branch: {activeBranch}</span>
              <span>events: {lineage.length}</span>
              <span className="text-emerald-700">stateHash: {snap.stateHash}</span>
              <span>persisted: localStorage</span>
            </div>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 text-zinc-400 hover:text-zinc-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-5 py-2.5 bg-[#FBFBF9] border-b border-[#E5E3DC] flex items-center gap-1.5">
          {[
            { id: 'events' as const, label: `Event Stream (${lineage.length})`, Icon: ScrollText },
            { id: 'tests' as const, label: 'Acceptance Tests (12)', Icon: ShieldCheck },
            { id: 'llm' as const, label: 'LLM Router & Cassettes', Icon: Cpu },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => {
                setTab(id);
                if (id === 'tests' && !testResults) {
                  setTestResults(runAcceptanceTestSuite());
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
                tab === id
                  ? 'bg-white border-[#18181B] text-[#18181B] shadow-2xs'
                  : 'border-transparent text-zinc-600 hover:bg-zinc-200/50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        {tab === 'events' && (
          <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-h-0 overflow-hidden">
            <div className="md:col-span-7 border-r border-[#E5E3DC] flex flex-col min-h-0">
              <div className="p-2.5 border-b border-[#E5E3DC] bg-[#FBFBF9]">
                <input
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter by seq, event type (FixApplied, EdgeAccepted), actor…"
                  className="w-full px-2.5 py-1.5 text-[12px] font-mono rounded-lg border border-[#E5E3DC] bg-white focus:outline-none focus:border-[#3B4EE8]"
                />
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-[#F0EEE8]">
                {filteredEvents.map((ev) => {
                  const sel = inspectedEv?.seq === ev.seq && inspectedEv?.branch === ev.branch;
                  return (
                    <div
                      key={`${ev.branch}-${ev.seq}`}
                      onClick={() => setSelectedSeq(ev.seq)}
                      className={`px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer text-[11.5px] font-mono ${
                        sel ? 'bg-[#EEF0FD]' : 'hover:bg-[#FBFBF9]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-zinc-400 w-10 shrink-0 font-mono-num">
                          #{ev.seq}
                        </span>
                        <span className="font-semibold text-[#18181B] truncate">
                          {ev.type}
                        </span>
                        {ev.compensatesSeq && (
                          <span className="px-1 rounded bg-amber-100 text-amber-800 text-[9px]">
                            undo #{ev.compensatesSeq}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[10px] text-zinc-500">
                        <span className="hidden sm:inline truncate max-w-[120px]">{ev.actor}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setReplaySeq(ev.seq);
                            setActiveModal(null);
                          }}
                          className="p-1 rounded hover:bg-white text-[#3B4EE8]"
                          title={`Replay canvas to seq #${ev.seq}`}
                        >
                          <History className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-5 bg-[#F6F5F1] p-4 overflow-y-auto flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-mono uppercase font-semibold text-zinc-500">
                  Immutable Event Envelope
                </span>
                {inspectedEv && (
                  <button
                    onClick={() => {
                      setReplaySeq(inspectedEv.seq);
                      setActiveModal(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#3B4EE8] text-white text-[10.5px] font-medium"
                  >
                    <History className="w-3 h-3" />
                    Replay to #{inspectedEv.seq}
                  </button>
                )}
              </div>
              {inspectedEv && (
                <pre className="p-3 rounded-xl bg-[#18181B] text-zinc-100 text-[10.5px] font-mono overflow-x-auto leading-relaxed">
                  {JSON.stringify(inspectedEv, null, 2)}
                </pre>
              )}
              <div className="p-3 rounded-xl bg-white border border-[#E5E3DC] text-[11px] font-mono space-y-1">
                <div className="font-semibold text-[#18181B]">Snapshot Fingerprint</div>
                <div className="text-zinc-500">nodes: {snap.nodeCount} · edges: {snap.edgeCount}</div>
                <div className="text-emerald-700 break-all">fnv64: {snap.stateHash}</div>
                <div className="text-zinc-400 text-[10px]">
                  Link weights: sem={projected.linkWeights.semantic} cite={projected.linkWeights.citation} llm={projected.linkWeights.llm} cooc={projected.linkWeights.cooccurrence}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'tests' && (
          <div className="flex-1 p-5 overflow-y-auto bg-[#FBFBF9] space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap p-3.5 rounded-xl bg-white border border-[#E5E3DC]">
              <div>
                <div className="text-[13px] font-semibold text-[#18181B]">
                  Live In-Browser Acceptance & Invariant Suite (§18)
                </div>
                <div className="text-[11.5px] text-zinc-500">
                  Executes directly against the real Ledger, Organizer, Gateway, Bandit, Self-Heal, Search, and LLM Router modules.
                </div>
              </div>
              <div className="flex items-center gap-3">
                {testResults && (
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11.5px] font-mono font-semibold border ${
                      passedCount === testResults.length
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {passedCount} / {testResults.length} PASS
                  </span>
                )}
                <button
                  onClick={() => setTestResults(runAcceptanceTestSuite())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 text-white text-[12px] font-medium"
                >
                  <Play className="w-3 h-3" />
                  Re-run Suite
                </button>
              </div>
            </div>

            {testResults && (
              <div className="space-y-1.5">
                {testResults.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl bg-white border border-[#E5E3DC] flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {t.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#BE123C] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-1.5 py-[1px] rounded bg-[#F6F5F1] border border-[#E5E3DC] text-[9.5px] font-mono uppercase text-zinc-600">
                            {t.suite}
                          </span>
                          <span className="text-[12.5px] font-medium text-[#18181B]">
                            {t.name}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-zinc-500 mt-0.5 break-all">
                          {t.detail}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10.5px] font-mono-num text-zinc-400 shrink-0">
                      {t.ms} ms
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'llm' && (
          <div className="flex-1 p-5 overflow-y-auto bg-[#FBFBF9] space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-4 rounded-xl bg-white border border-[#E5E3DC] space-y-2.5">
                <div className="text-[12.5px] font-semibold text-[#18181B]">
                  Fallback Chain Policy (§10)
                </div>
                <div className="text-[11.5px] font-mono text-zinc-500">
                  Cloud Free-Tier → Local Ollama → Cassette Replay
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'auto_chain', label: 'Auto Chain' },
                      { id: 'ollama_local', label: 'Ollama Only' },
                      { id: 'cassette_replay', label: 'Cassette' },
                    ] as Array<{ id: LLMMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setLLMMode(m.id)}
                      className={`py-1.5 rounded-lg border text-[11.5px] font-medium ${
                        llmRouter.mode === m.id
                          ? 'bg-[#3B4EE8] border-[#3B4EE8] text-white'
                          : 'bg-[#FBFBF9] border-[#E5E3DC] text-zinc-700'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white border border-[#E5E3DC] space-y-2.5">
                <div className="text-[12.5px] font-semibold text-[#18181B]">
                  Circuit Breakers (Chaos Demo Safety)
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span>Cloud Free-Tier API (sim 429 rate limit)</span>
                  <button
                    onClick={toggleCloudCircuit}
                    className={`px-2.5 py-1 rounded-md font-mono text-[10.5px] border ${
                      llmRouter.cloudCircuitOpen
                        ? 'bg-amber-50 border-amber-300 text-amber-800 font-semibold'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    {llmRouter.cloudCircuitOpen ? 'OPEN (tripped)' : 'CLOSED'}
                  </button>
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span>Local Ollama daemon</span>
                  <button
                    onClick={toggleOllamaCircuit}
                    className={`px-2.5 py-1 rounded-md font-mono text-[10.5px] border ${
                      llmRouter.ollamaCircuitOpen
                        ? 'bg-amber-50 border-amber-300 text-amber-800 font-semibold'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    {llmRouter.ollamaCircuitOpen ? 'OPEN (offline)' : 'CLOSED'}
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-[#E5E3DC] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E5E3DC] bg-[#FBFBF9] flex items-center justify-between text-[11px] font-mono text-zinc-500">
                <span>Recent Router Calls & Semantic Cache ({Object.keys(llmRouter.cache).length} entries)</span>
                <span>Cloud exposure explicit per call</span>
              </div>
              <div className="divide-y divide-[#F0EEE8] text-[11px] font-mono">
                {llmRouter.history.map((c) => (
                  <div key={c.id} className="px-4 py-2 flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#18181B]">{c.task}</div>
                      {c.fallbackReason && (
                        <div className="text-[10px] text-zinc-500">{c.fallbackReason}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[10px]">
                      {c.untrustedInputTagged && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                          UNTRUSTED fenced
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[#3B4EE8]">
                        {c.providerUsed}
                      </span>
                      <span className="text-zinc-400">#{c.contentHash.slice(0, 8)}</span>
                      <span className="text-emerald-700">{c.latencyMs}ms</span>
                      <span className="text-zinc-400">
                        {c.cloudExposed ? 'CLOUD' : 'LOCAL'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
