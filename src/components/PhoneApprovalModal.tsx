import React, { useState } from 'react';
import {
  Bell,
  Check,
  KeyRound,
  Plus,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { HonestyPill } from './nodeVisuals';

export const PhoneApprovalModal: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    projected,
    approveIntent,
    rejectIntent,
    proposeDemoT3Install,
    togglePauseAgent,
    activeWs,
    backendOnline,
    backendHealth,
  } = useResearchStore();

  const [channel, setChannel] = useState<'telegram' | 'pwa'>('telegram');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [botInput, setBotInput] = useState('');
  const [botLog, setBotLog] = useState<Array<{ from: 'bot' | 'user'; text: string }>>([
    {
      from: 'bot',
      text: 'Stemma Bot connected (local tunnel). Commands: /status, /pause runner, /approve <id>, /reject <id>',
    },
  ]);

  if (activeModal !== 'phone') return null;

  const pending = Object.values(projected.intents).filter((i) => i.state === 'pending');

  const handleBotCommand = (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    const nextLog: Array<{ from: 'bot' | 'user'; text: string }> = [
      ...botLog,
      { from: 'user', text: cmd },
    ];
    const lower = cmd.toLowerCase();

    if (lower === '/status') {
      const activeCount = Object.values(projected.agents).filter(
        (a) => a.status === 'active' && !a.paused
      ).length;
      nextLog.push({
        from: 'bot',
        text: `ws:${activeWs} · branch:${projected.branch} @ #${projected.seq}\nactive agents: ${activeCount} · pending intents: ${pending.length} · killSwitch: ${projected.killSwitchActive ? 'ON' : 'off'}`,
      });
    } else if (lower.startsWith('/pause')) {
      const role = lower.split(/\s+/)[1] || 'runner';
      const target = Object.values(projected.agents).find(
        (a) => a.status === 'active' && a.role.includes(role)
      );
      if (target) {
        togglePauseAgent(target.id);
        nextLog.push({
          from: 'bot',
          text: `✓ Toggled ${target.displayName}@v${target.version} pause state in ledger.`,
        });
      } else {
        nextLog.push({ from: 'bot', text: `No active agent matching "${role}".` });
      }
    } else if (lower.startsWith('/approve')) {
      const id = cmd.split(/\s+/)[1] ?? pending[0]?.id;
      const found = pending.find((p) => p.id === id);
      if (!found) {
        nextLog.push({ from: 'bot', text: `No pending intent "${id ?? ''}".` });
      } else if (found.requiresSecondConfirm && confirmId !== found.id) {
        setConfirmId(found.id);
        nextLog.push({
          from: 'bot',
          text: `⚠ ${found.tier} requires 2nd confirmation. Re-send "/approve ${found.id}" or tap Confirm below.`,
        });
      } else {
        approveIntent(found.id, 'telegram');
        setConfirmId(null);
        nextLog.push({
          from: 'bot',
          text: `✓ Signed approval verified (${found.signedToken?.slice(0, 14)}…). Executed ${found.id} LIVE on canvas!`,
        });
      }
    } else if (lower.startsWith('/reject')) {
      const id = cmd.split(/\s+/)[1] ?? pending[0]?.id;
      const found = pending.find((p) => p.id === id);
      if (found) {
        rejectIntent(found.id, 'telegram');
        nextLog.push({ from: 'bot', text: `✕ Rejected ${found.id} & logged IntentRejected.` });
      } else {
        nextLog.push({ from: 'bot', text: `No pending intent "${id ?? ''}".` });
      }
    } else {
      nextLog.push({
        from: 'bot',
        text: 'Try: /status · /pause runner · /approve int_12',
      });
    }

    setBotLog(nextLog.slice(-10));
    setBotInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/35 backdrop-blur-[1.5px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-[368px] bg-[#18181B] rounded-[36px] p-2.5 shadow-2xl border border-zinc-700"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Inner Phone Screen */}
        <div className="bg-[#F6F5F1] rounded-[28px] overflow-hidden flex flex-col h-[600px]">
          {/* Phone notch & status bar */}
          <div className="bg-[#FBFBF9] px-5 pt-2.5 pb-2 border-b border-[#E5E3DC] flex items-center justify-between text-[10px] font-mono text-zinc-600">
            <span>22:14</span>
            <span className="w-16 h-3.5 rounded-full bg-[#18181B]" />
            <button
              onClick={() => setActiveModal(null)}
              className="p-0.5 rounded-full hover:bg-zinc-200 text-zinc-600"
              aria-label="Close phone simulator"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* App header */}
          <div className="bg-white px-4 py-2.5 border-b border-[#E5E3DC] space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[13px] font-semibold text-[#18181B]">
                  Remote Leash Approval
                </div>
                <div className="text-[10px] text-zinc-500">
                  Resolving updates the desktop canvas live
                </div>
              </div>
              <HonestyPill tag="simulated" compact />
            </div>

            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#EFECE6] text-[11px] font-medium">
              <button
                onClick={() => setChannel('telegram')}
                className={`py-1 rounded-md ${
                  channel === 'telegram' ? 'bg-white text-[#18181B] shadow-2xs' : 'text-zinc-600'
                }`}
              >
                Telegram Bot
              </button>
              <button
                onClick={() => setChannel('pwa')}
                className={`py-1 rounded-md ${
                  channel === 'pwa' ? 'bg-white text-[#18181B] shadow-2xs' : 'text-zinc-600'
                }`}
              >
                PWA Push ({pending.length})
              </button>
            </div>
            <a
              href={`/?phone=1&ws=${encodeURIComponent(activeWs)}`}
              target="_blank"
              rel="noreferrer"
              className="block text-center py-1 px-2 rounded-md bg-indigo-50 border border-indigo-200 text-[10px] font-mono text-[#3B4EE8] hover:bg-indigo-100 truncate"
              title="Open real mobile approval view in another tab (syncs live via WebSocket or browser storage)"
            >
              Open Live Phone Tab ↗ (
              {backendOnline ? `${backendHealth?.lanIp ?? 'localhost'}:8000` : typeof window !== 'undefined' ? window.location.host : 'phone'}
              /?phone=1)
            </a>
          </div>

          {/* Screen body */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* Pending intent push card */}
            {pending.length === 0 ? (
              <div className="p-4 rounded-2xl bg-white border border-[#E5E3DC] text-center space-y-2">
                <Bell className="w-5 h-5 text-emerald-600 mx-auto" />
                <div className="text-[12.5px] font-semibold text-[#18181B]">
                  All intents resolved!
                </div>
                <p className="text-[11px] text-zinc-500">
                  Check the canvas behind this phone — your approved node & ledger event appeared live.
                </p>
                <button
                  onClick={() => proposeDemoT3Install('numba-cpu==0.60.0')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#18181B] text-white text-[11px] font-medium"
                >
                  <Plus className="w-3 h-3" />
                  Trigger New T3 Request
                </button>
              </div>
            ) : (
              pending.map((intent) => {
                const waiting2nd = confirmId === intent.id;
                return (
                  <div
                    key={intent.id}
                    className="p-3 rounded-2xl bg-white border border-amber-300 shadow-card space-y-2"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                        {intent.tier} APPROVAL
                      </span>
                      <span className="text-zinc-400">TTL 14m 42s</span>
                    </div>
                    <div className="text-[12.5px] font-semibold text-[#18181B] leading-snug">
                      {intent.title}
                    </div>
                    <p className="text-[11px] text-zinc-600 leading-snug">{intent.why}</p>
                    <pre className="p-2 rounded-lg bg-[#18181B] text-emerald-300 text-[9.5px] font-mono overflow-x-auto whitespace-pre-wrap">
                      {intent.preview}
                    </pre>
                    <div className="flex items-center gap-1 text-[9.5px] font-mono text-zinc-400 truncate">
                      <KeyRound className="w-2.5 h-2.5 shrink-0 text-[#3B4EE8]" />
                      <span className="truncate">sig: {intent.signedToken ?? 'rg_tok_signed'}</span>
                    </div>

                    {waiting2nd ? (
                      <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                        <div className="text-[10px] font-medium text-amber-900 flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3" />
                          2nd confirmation required for {intent.tier}
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => {
                              approveIntent(intent.id, channel === 'telegram' ? 'telegram' : 'pwa_phone');
                              setConfirmId(null);
                              setBotLog((l) => [
                                ...l,
                                {
                                  from: 'bot',
                                  text: `✓ Confirmed & executed ${intent.id} via signed deep link!`,
                                },
                              ]);
                            }}
                            className="flex-1 py-1.5 rounded-lg bg-[#15803D] text-white text-[11.5px] font-semibold"
                          >
                            Confirm Sign-Off
                          </button>
                          <button
                            onClick={() => setConfirmId(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 text-[11px]"
                          >
                            Back
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-1.5 pt-0.5">
                        <button
                          onClick={() => setConfirmId(intent.id)}
                          className="flex-1 py-1.5 rounded-xl bg-[#15803D] hover:bg-emerald-800 text-white text-[11.5px] font-medium inline-flex items-center justify-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve ({intent.id})
                        </button>
                        <button
                          onClick={() => rejectIntent(intent.id, channel === 'telegram' ? 'telegram' : 'pwa_phone')}
                          className="px-3 py-1.5 rounded-xl border border-rose-200 text-[#BE123C] text-[11.5px] font-medium hover:bg-rose-50"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Telegram Chat Stream */}
            {channel === 'telegram' && (
              <div className="space-y-1.5">
                {botLog.map((msg, i) => (
                  <div
                    key={i}
                    className={`px-3 py-2 rounded-2xl text-[11px] font-mono whitespace-pre-wrap leading-relaxed max-w-[92%] ${
                      msg.from === 'user'
                        ? 'ml-auto bg-[#3B4EE8] text-white rounded-br-sm'
                        : 'bg-white border border-[#E5E3DC] text-zinc-700 rounded-bl-sm'
                    }`}
                  >
                    {msg.text}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Telegram Quick Commands & Input */}
          {channel === 'telegram' && (
            <div className="bg-white border-t border-[#E5E3DC] p-2.5 space-y-1.5">
              <div className="flex gap-1 overflow-x-auto pb-0.5">
                {[
                  '/status',
                  '/pause runner',
                  pending[0] ? `/approve ${pending[0].id}` : null,
                ]
                  .filter(Boolean)
                  .map((c) => (
                    <button
                      key={c!}
                      onClick={() => handleBotCommand(c!)}
                      className="shrink-0 px-2 py-0.5 rounded-full bg-[#F6F5F1] border border-[#E5E3DC] text-[10px] font-mono text-zinc-700 hover:border-[#3B4EE8]"
                    >
                      {c}
                    </button>
                  ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleBotCommand(botInput);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  value={botInput}
                  onChange={(e) => setBotInput(e.target.value)}
                  placeholder="/approve int_12…"
                  className="flex-1 px-3 py-1.5 rounded-full bg-[#F6F5F1] border border-[#E5E3DC] text-[11.5px] font-mono focus:outline-none focus:border-[#3B4EE8]"
                />
                <button
                  type="submit"
                  className="w-7 h-7 rounded-full bg-[#3B4EE8] text-white flex items-center justify-center shrink-0"
                >
                  <Send className="w-3 h-3" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
