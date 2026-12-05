import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, KeyRound, ShieldAlert, Smartphone, X } from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { decideIntentBackend } from '../api/backendClient';
import { HonestyPill } from './nodeVisuals';

export const MobilePhoneRoute: React.FC = () => {
  const {
    activeWs,
    activeBranch,
    selectWorkspace,
    projected,
    backendOnline,
    initBackendSync,
    approveIntent,
    rejectIntent,
    pushToast,
  } = useResearchStore();

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wsParam = params.get('ws');
    void initBackendSync().then(() => {
      if (wsParam) selectWorkspace(wsParam);
    });
  }, [initBackendSync, selectWorkspace]);

  const pending = Object.values(projected.intents).filter((i) => i.state === 'pending');
  const resolved = Object.values(projected.intents)
    .filter((i) => i.state !== 'pending')
    .sort((a, b) => (b.resolvedSeq ?? 0) - (a.resolvedSeq ?? 0))
    .slice(0, 6);

  const handleApprove = async (intentId: string, requiresSecond: boolean, signedToken?: string) => {
    if (requiresSecond && confirmId !== intentId) {
      setConfirmId(intentId);
      return;
    }
    setBusyId(intentId);
    if (backendOnline) {
      const ok = await decideIntentBackend(
        activeWs,
        intentId,
        {
          decision: 'approve',
          via: 'pwa_phone',
          secondConfirmed: true,
          signedToken,
        },
        activeBranch
      );
      if (ok) {
        await initBackendSync();
        pushToast('Approved from Phone', `Broadcast live over WebSocket to desktop canvas.`, 'success');
      } else {
        approveIntent(intentId, 'pwa_phone');
      }
    } else {
      approveIntent(intentId, 'pwa_phone');
    }
    setConfirmId(null);
    setBusyId(null);
  };

  const handleReject = async (intentId: string) => {
    setBusyId(intentId);
    if (backendOnline) {
      const ok = await decideIntentBackend(
        activeWs,
        intentId,
        { decision: 'reject', via: 'pwa_phone' },
        activeBranch
      );
      if (ok) await initBackendSync();
      else rejectIntent(intentId, 'pwa_phone');
    } else {
      rejectIntent(intentId, 'pwa_phone');
    }
    setConfirmId(null);
    setBusyId(null);
  };

  return (
    <div className="min-h-screen w-screen bg-[#F6F5F1] text-[#18181B] flex flex-col items-center p-4 overflow-y-auto">
      <div className="w-full max-w-md space-y-4 py-2">
        <div className="bg-white rounded-2xl border border-[#E5E3DC] shadow-card p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#18181B] text-white flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[14px] font-semibold text-[#18181B]">
                Stemma · Remote Leash
              </div>
              <div className="text-[11px] font-mono text-zinc-500">
                ws:{activeWs} · seq #{projected.seq} · {backendOnline ? 'WS Live' : 'Local'}
              </div>
            </div>
          </div>
          <a
            href="/"
            className="px-2.5 py-1 rounded-lg border border-[#E5E3DC] bg-[#FBFBF9] text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
          >
            Canvas ↗
          </a>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-mono uppercase font-semibold text-zinc-500">
              Pending Intents ({pending.length})
            </span>
            <HonestyPill tag={backendOnline ? 'real' : 'simulated'} compact />
          </div>

          {pending.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E5E3DC] p-6 text-center text-[12.5px] text-zinc-500">
              No pending intents awaiting mobile approval on <strong>{activeWs}</strong>.
            </div>
          ) : (
            pending.map((intent) => (
              <div
                key={intent.id}
                className="bg-white rounded-2xl border border-amber-300 shadow-card p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                    {intent.tier}
                  </span>
                  <span className="text-zinc-500 flex items-center gap-1">
                    <KeyRound className="w-3 h-3 text-emerald-600" />
                    {intent.signedToken?.slice(0, 14) ?? 'signed'}
                  </span>
                </div>
                <div className="text-[14px] font-semibold text-[#18181B]">{intent.title}</div>
                <p className="text-[12px] text-zinc-600 leading-relaxed">{intent.why}</p>
                <pre className="p-2.5 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC] text-[10.5px] font-mono text-zinc-700 overflow-x-auto whitespace-pre-wrap">
                  {intent.preview}
                </pre>
                {confirmId === intent.id ? (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                    <div className="text-[11px] font-medium text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Confirm {intent.tier} execution in sandbox?
                    </div>
                    <div className="flex gap-2">
                      <button
                        disabled={busyId === intent.id}
                        onClick={() =>
                          void handleApprove(intent.id, intent.requiresSecondConfirm, intent.signedToken)
                        }
                        className="flex-1 py-2 rounded-lg bg-[#15803D] text-white text-[12px] font-semibold"
                      >
                        Confirm Execute
                      </button>
                      <button
                        onClick={() => setConfirmId(null)}
                        className="px-3 py-2 rounded-lg bg-white border border-amber-200 text-[12px] text-zinc-600"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2 pt-1">
                    <button
                      disabled={busyId === intent.id}
                      onClick={() =>
                        void handleApprove(intent.id, intent.requiresSecondConfirm, intent.signedToken)
                      }
                      className="flex-1 py-2 rounded-xl bg-[#15803D] hover:bg-emerald-800 text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      Approve
                    </button>
                    <button
                      disabled={busyId === intent.id}
                      onClick={() => void handleReject(intent.id)}
                      className="px-4 py-2 rounded-xl bg-white border border-rose-200 text-[#BE123C] text-[12.5px] font-semibold inline-flex items-center gap-1"
                    >
                      <X className="w-4 h-4" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {resolved.length > 0 && (
          <div className="bg-white rounded-2xl border border-[#E5E3DC] p-3.5 space-y-2">
            <div className="text-[10.5px] font-mono uppercase text-zinc-500 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-emerald-700" />
              Recent Ledger Decisions
            </div>
            <div className="space-y-1.5">
              {resolved.map((ri) => (
                <div
                  key={ri.id}
                  className="flex items-center justify-between gap-2 text-[11px] font-mono px-2.5 py-1.5 rounded-lg bg-[#F6F5F1]"
                >
                  <span className="truncate text-zinc-700">{ri.title}</span>
                  <span className="uppercase text-emerald-700 shrink-0">{ri.state}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
