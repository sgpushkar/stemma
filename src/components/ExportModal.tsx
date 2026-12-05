import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Link2,
  Lock,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import {
  exportBibTeX,
  exportJsonLD,
  exportLedgerJSON,
  exportMarkdown,
  openPrintablePDFReport,
  triggerFileDownload,
} from '../core/exporter';
import type { ShareLink } from '../types/graph';

type Fmt = 'md' | 'bib' | 'jsonld' | 'ledger';

export const ExportModal: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    projected,
    workspaces,
    activeWs,
    events,
    createShareLink,
    revokeShareLink,
    recordExport,
    pushToast,
    backendOnline,
  } = useResearchStore();

  const [fmt, setFmt] = useState<Fmt>('md');
  const [redactPrivate, setRedactPrivate] = useState(true);
  const [copied, setCopied] = useState(false);
  const [shareRole, setShareRole] = useState<ShareLink['role']>('view');

  const wsMeta = workspaces.find((w) => w.id === activeWs) ?? workspaces[0];

  const previewText = useMemo(() => {
    if (!wsMeta || activeModal !== 'export') return '';
    if (fmt === 'md') return exportMarkdown(projected, wsMeta, redactPrivate);
    if (fmt === 'bib') return exportBibTeX(projected);
    if (fmt === 'jsonld') return exportJsonLD(projected, wsMeta, redactPrivate);
    return exportLedgerJSON(events, activeWs);
  }, [fmt, projected, wsMeta, redactPrivate, events, activeWs, activeModal]);

  if (activeModal !== 'export' || !wsMeta) return null;

  const handleDownload = () => {
    const extMap: Record<Fmt, { ext: string; mime: string }> = {
      md: { ext: 'md', mime: 'text/markdown;charset=utf-8' },
      bib: { ext: 'bib', mime: 'application/x-bibtex;charset=utf-8' },
      jsonld: { ext: 'jsonld', mime: 'application/ld+json;charset=utf-8' },
      ledger: { ext: 'ledger.json', mime: 'application/json;charset=utf-8' },
    };
    const m = extMap[fmt];
    triggerFileDownload(`${activeWs}-${projected.branch}-seq${projected.seq}.${m.ext}`, previewText, m.mime);
    recordExport(fmt, redactPrivate);
    pushToast('Export downloaded', `${activeWs}.${m.ext} saved locally.`, 'success');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(previewText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('Copy failed', 'Use Download button instead.', 'warning');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-4xl bg-white rounded-2xl border border-[#E5E3DC] shadow-popover overflow-hidden flex flex-col max-h-[86vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E5E3DC] flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif-editorial text-2xl text-[#18181B]">
              Export & Scoped Sharing
            </h2>
            <p className="text-[12px] text-zinc-500 font-mono mt-0.5">
              MCP URI: stemma://ws/{activeWs} · branch: {projected.branch} @ #{projected.seq}
            </p>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 text-zinc-400 hover:text-zinc-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 bg-[#FBFBF9] space-y-5">
          {/* Format bar & redaction toggle */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#EFECE6] border border-[#E5E3DC]">
              {(
                [
                  { id: 'md', label: 'Markdown (.md)' },
                  { id: 'bib', label: 'BibTeX (.bib)' },
                  { id: 'jsonld', label: 'JSON-LD' },
                  { id: 'ledger', label: 'Ledger JSON' },
                ] as Array<{ id: Fmt; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFmt(f.id)}
                  className={`px-3 py-1.5 rounded-md text-[12px] font-medium ${
                    fmt === f.id ? 'bg-white text-[#18181B] shadow-2xs' : 'text-zinc-600'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-[#E5E3DC] text-[12px] text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={redactPrivate}
                onChange={(e) => setRedactPrivate(e.target.checked)}
              />
              <Lock className="w-3.5 h-3.5 text-amber-600" />
              <span>Redact private notes (§13)</span>
            </label>
          </div>

          {/* Preview code box */}
          <div className="rounded-xl border border-[#E5E3DC] bg-white overflow-hidden shadow-card">
            <div className="px-3.5 py-2 bg-[#F6F5F1] border-b border-[#E5E3DC] flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-mono text-zinc-500">
                Preview · {previewText.length.toLocaleString()} chars
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#E5E3DC] text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={() => {
                    openPrintablePDFReport(projected, wsMeta, redactPrivate);
                    recordExport('pdf', redactPrivate);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#E5E3DC] text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Printer className="w-3 h-3" />
                  Print / PDF
                </button>
                {backendOnline && (
                  <a
                    href={`/api/ws/${encodeURIComponent(activeWs)}/export?fmt=pdf&branch=${encodeURIComponent(projected.branch)}&redact=${redactPrivate}`}
                    onClick={() => recordExport('pdf_reportlab', redactPrivate)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#E5E3DC] text-[11.5px] font-medium text-[#3B4EE8] hover:bg-indigo-50"
                    title="Download real binary PDF generated by ReportLab"
                  >
                    <Download className="w-3 h-3" />
                    .pdf
                  </a>
                )}
                <button
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-[#18181B] hover:bg-zinc-800 text-white text-[11.5px] font-medium"
                >
                  <Download className="w-3 h-3" />
                  Download
                </button>
              </div>
            </div>
            <pre className="p-4 text-[11px] font-mono text-zinc-800 overflow-auto max-h-[290px] leading-relaxed whitespace-pre-wrap">
              {previewText}
            </pre>
          </div>

          {/* Scoped Revocable Share Links (§12 & §14 P4) */}
          <section className="p-4 rounded-xl bg-white border border-[#E5E3DC] shadow-card space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-[#3B4EE8]" />
                <div>
                  <div className="text-[12.5px] font-semibold text-[#18181B]">
                    Scoped Share Links (Revocable · Local-First T4)
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Data remains local by default. Share links log a <code className="font-mono text-[10px]">WorkspaceShared</code> ledger event.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={shareRole}
                  onChange={(e) => setShareRole(e.target.value as ShareLink['role'])}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E5E3DC] bg-[#FBFBF9] text-[11.5px] font-mono"
                >
                  <option value="view">role: view</option>
                  <option value="comment">role: comment</option>
                  <option value="edit">role: edit</option>
                </select>
                <button
                  onClick={() => createShareLink(shareRole, redactPrivate)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#3B4EE8] hover:bg-indigo-700 text-white text-[11.5px] font-medium"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Generate Link
                </button>
              </div>
            </div>

            {projected.shareLinks.length > 0 && (
              <div className="space-y-1.5">
                {projected.shareLinks.map((l) => (
                  <div
                    key={l.id}
                    className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-[11px] font-mono ${
                      l.revoked
                        ? 'bg-zinc-50 border-zinc-200 text-zinc-400 line-through'
                        : 'bg-[#F6F5F1] border-[#E5E3DC] text-zinc-700'
                    }`}
                  >
                    <span className="truncate">{l.url}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-1.5 py-0.5 rounded bg-white border border-[#E5E3DC] text-[9.5px] uppercase">
                        {l.role}
                      </span>
                      {l.revoked ? (
                        <span className="text-[9.5px] text-rose-600 no-underline">REVOKED</span>
                      ) : (
                        <button
                          onClick={() => revokeShareLink(l.id)}
                          className="text-[10px] text-[#BE123C] hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
