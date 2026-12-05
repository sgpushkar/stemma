import React from 'react';
import { Check, Layers, X } from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { COMPARISON_TABLE, REAL_VS_SIMULATED_TABLE } from '../demo/seedData';
import type { HonestyTag } from '../types/graph';
import { HonestyPill } from './nodeVisuals';

const LAYERS = [
  { name: 'EXPERIENCE', detail: 'Infinite canvas (semantic zoom), 3 views (Graph / Topic / List), Agent Rail, Scrubber, ⌘K, Phone Approval' },
  { name: 'SYNC', detail: 'LocalStorage / IndexedDB persistence, Event bus, scoped share links (Yjs CRDT + WS port ready)' },
  { name: 'CORE', detail: 'Ingest (6-stage), Organizer (Leiden + logistic linker), Hybrid Search (BM25+Vec RRF), Exports' },
  { name: 'AGENTS', detail: 'Controller, 9-role Agent Guild genomes, Action Gateway (T0–T4 + kill switch), Evolution Engine' },
  { name: 'EXECUTION', detail: 'No-network sandbox runner spec, Env lock hash, Self-Heal loop (cap N=3), Fidelity ladder (L0–L3)' },
  { name: 'INTELLIGENCE', detail: 'LLM Router (Cloud → Ollama → Cassette), Circuit breakers, Content-hash semantic cache, UNTRUSTED tags' },
  { name: 'DATA', detail: 'Append-only Research Ledger (CQRS), Projections, Vector+BM25 index, Fix Library memory' },
];

const QA_ITEMS = [
  {
    q: 'Why event sourcing?',
    a: 'One mechanism gives us replay, zero-copy branching, compensating undo, full audit trail, sync, and research memory.',
  },
  {
    q: 'How do you stop rogue agents?',
    a: 'Agents never mutate state directly. Every step passes through the Action Gateway: T0–T4 risk tiers, per-agent autonomy dial (agents cannot raise their own tier), budget caps, 2nd confirmation on T3/T4, no-network sandbox, and global Kill Switch.',
  },
  {
    q: 'Why not Obsidian + a chatbot?',
    a: 'No shared immutable event log, no executable evidence with fidelity badges on the graph, no accountable agents with approvals, and no cross-run failure memory (Fix Library).',
  },
  {
    q: 'How do agents improve over time?',
    a: 'Thompson sampling Beta(α, β) bandit routing from researcher rewards, shadow-tested champion/challenger prompt refinement, genome merge, and archive-only retirement (never retiring the last agent for a task).',
  },
  {
    q: 'How does it scale past a laptop?',
    a: 'Hexagonal modular monolith: swap SQLite → Postgres+pgvector, filesystem → S3/R2, local venv → Docker/Colab/Kaggle L3 adapters, and viewport culling → Sigma.js WebGL past ~2k nodes. Zero domain rewrite.',
  },
];

export const HonestyModal: React.FC = () => {
  const { activeModal, setActiveModal, backendOnline, backendHealth } = useResearchStore();
  if (activeModal !== 'honesty') return null;

  const honestyRows = backendOnline
    ? REAL_VS_SIMULATED_TABLE.map((row) => {
        if (row.component.startsWith('Ingest pipeline')) {
          return {
            ...row,
            detail: `Real PyMuPDF (${backendHealth?.pymupdfVersion ?? 'fitz'}), Python AST, pandas CSV sniffer, BS4 URL fetch + 48-dim CPU embeddings & Leiden clustering.`,
          };
        }
        if (row.component.startsWith('Event-sourced ledger')) {
          return {
            ...row,
            detail: `Real SQLite WAL append-only ledger + WebSocket event bus + localStorage mirror; zero-copy branch pointers; snapshot hash verification.`,
          };
        }
        if (row.component.startsWith('Hybrid search')) {
          return {
            ...row,
            detail: `Real SQLite FTS5 BM25 + vector cosine Reciprocal Rank Fusion; ReportLab binary PDF, MD, BibTeX & JSON-LD exports.`,
          };
        }
        if (row.component.startsWith('Paper reproduction')) {
          return {
            ...row,
            detail: `Real PyTorch ${backendHealth?.torchVersion ?? 'CPU'} isolated subprocess sandbox (no-network socket guard) executing 10 real injected failures, Fix Library 0-retry hits, & 1-at-a-time ablations.`,
          };
        }
        return row;
      })
    : REAL_VS_SIMULATED_TABLE;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-4xl bg-white rounded-2xl border border-[#E5E3DC] shadow-popover overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E5E3DC] flex items-start justify-between gap-4">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#3B4EE8]">
              Navutkarsh × LEO Hackathon 2026 · Problem Statement 03
            </div>
            <h2 className="font-serif-editorial text-3xl text-[#18181B] leading-tight mt-0.5">
              “Git for ideas, a guild of agents that evolves with every task, and a researcher who always holds the leash.”
            </h2>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 text-zinc-400 hover:text-zinc-700 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto bg-[#FBFBF9] space-y-6">
          {/* §15 Real vs Simulated */}
          <section className="bg-white rounded-xl border border-[#E5E3DC] shadow-card overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5E3DC] bg-[#F6F5F1]">
              <h3 className="text-[12.5px] font-semibold text-[#18181B]">
                1. Honesty Matrix — Real vs. Simulated (§15 · Builder Rule #8)
              </h3>
            </div>
            <div className="divide-y divide-[#F0EEE8] text-[12px]">
              {honestyRows.map((row) => (
                <div
                  key={row.component}
                  className="px-4 py-2.5 flex items-start justify-between gap-4 flex-wrap sm:flex-nowrap"
                >
                  <div>
                    <div className="font-medium text-[#18181B]">{row.component}</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">{row.detail}</div>
                  </div>
                  <div className="shrink-0">
                    {row.badge === 'real' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-mono font-semibold uppercase">
                        <Check className="w-3 h-3" /> Real
                      </span>
                    ) : (
                      <HonestyPill tag={row.badge as HonestyTag} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* §16 Comparison Table */}
          <section className="bg-white rounded-xl border border-[#E5E3DC] shadow-card overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#E5E3DC] bg-[#F6F5F1]">
              <h3 className="text-[12.5px] font-semibold text-[#18181B]">
                2. Comparison Table (§16 · 4:40 Demo Slide)
              </h3>
            </div>
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead>
                <tr className="border-b border-[#E5E3DC] text-[10px] font-mono uppercase text-zinc-500">
                  <th className="py-2.5 px-4">Capability</th>
                  <th className="py-2.5 px-3 text-[#3B4EE8] bg-[#EEF0FD]/50">Stemma</th>
                  <th className="py-2.5 px-3">Obsidian + Chat</th>
                  <th className="py-2.5 px-3">Zotero</th>
                  <th className="py-2.5 px-3">AutoGPT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EEE8]">
                {COMPARISON_TABLE.map((row) => (
                  <tr key={row.feature}>
                    <td className="py-2 px-4 font-medium text-[#18181B]">{row.feature}</td>
                    <td className="py-2 px-3 font-mono text-[11px] font-semibold text-emerald-800 bg-[#EEF0FD]/35">
                      {row.rg}
                    </td>
                    <td className="py-2 px-3 text-zinc-500">{row.obsidian}</td>
                    <td className="py-2 px-3 text-zinc-500">{row.zotero}</td>
                    <td className="py-2 px-3 text-zinc-500">{row.autogpt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* 7-Layer Hexagonal Architecture */}
          <section className="bg-white rounded-xl border border-[#E5E3DC] shadow-card p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[12.5px] font-semibold text-[#18181B] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#3B4EE8]" />
                3. Seven-Layer Hexagonal Architecture (§3)
              </h3>
              <span className="text-[10px] font-mono text-zinc-500">
                COMMANDS ↓ ledger · PROJECTIONS ↑ canvas
              </span>
            </div>
            <div className="space-y-1">
              {LAYERS.map((l, idx) => (
                <div
                  key={l.name}
                  className="px-3 py-1.5 rounded-lg bg-[#FBFBF9] border border-[#E5E3DC] flex items-center gap-3 text-[11.5px]"
                >
                  <span className="font-mono text-[10px] font-semibold text-[#3B4EE8] w-28 shrink-0">
                    {idx + 1}. {l.name}
                  </span>
                  <span className="text-zinc-600">{l.detail}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Judge Q&A */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {QA_ITEMS.map((item) => (
              <div
                key={item.q}
                className="p-3.5 rounded-xl bg-white border border-[#E5E3DC] space-y-1"
              >
                <div className="text-[12px] font-semibold text-[#18181B]">{item.q}</div>
                <p className="text-[11.5px] text-zinc-600 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
};
