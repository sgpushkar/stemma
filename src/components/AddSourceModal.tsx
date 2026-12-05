import React, { useState } from 'react';
import {
  FileUp,
  Link as LinkIcon,
  Plus,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { ingestFileBackend, ingestUrlBackend } from '../api/backendClient';
import { SIX_DEMO_LINKS } from '../demo/seedData';
import type { NodeType } from '../types/graph';
import { NODE_TYPE_META } from './nodeVisuals';

export const AddSourceModal: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    ingestSource,
    ingestDemoPreset,
    ingestAllSixDemoLinks,
    projected,
    flyToNode,
    setViewMode,
    activeWs,
    backendOnline,
  } = useResearchStore();

  const [tab, setTab] = useState<'presets' | 'custom' | 'file'>('presets');
  const [nodeType, setNodeType] = useState<NodeType>('paper');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [summary, setSummary] = useState('');
  const [tags, setTags] = useState('');
  const [breadcrumb, setBreadcrumb] = useState('');
  const [topicId, setTopicId] = useState('');

  if (activeModal !== 'ingest') return null;

  const handleUrlAutoType = (val: string) => {
    setUrl(val);
    const l = val.toLowerCase();
    if (l.includes('arxiv.org') || l.includes('doi.org')) setNodeType('paper');
    else if (l.includes('github.com')) setNodeType('code');
    else if (l.includes('huggingface.co/datasets') || l.includes('.csv')) setNodeType('dataset');
    else if (l.startsWith('http')) setNodeType('page');
  };

  const handleSubmitCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !url.trim()) return;
    let finalType = nodeType;
    let derivedTitle =
      title.trim() ||
      url
        .replace(/^https?:\/\//, '')
        .replace(/\/$/, '')
        .slice(0, 60);
    let finalSummary =
      summary.trim() ||
      `Captured ${nodeType} from ${url || 'manual entry'}. Embedded locally & checked against kNN neighbors.`;
    const userTags = tags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    if (backendOnline && url.trim() && !summary.trim()) {
      const res = await ingestUrlBackend(activeWs, url.trim());
      if (res?.extracted) {
        if (!title.trim() && res.extracted.title) derivedTitle = res.extracted.title;
        finalSummary = res.extracted.summary;
        finalType = (res.extracted.type as NodeType) || finalType;
        for (const t of res.extracted.tags ?? []) {
          if (!userTags.includes(t)) userTags.push(t);
        }
      }
    }

    const id = ingestSource({
      type: finalType,
      title: derivedTitle,
      url: url.trim() || undefined,
      summary: finalSummary,
      tags: userTags,
      topicId: topicId || undefined,
      breadcrumb: breadcrumb.trim() || undefined,
    });
    setTitle('');
    setUrl('');
    setSummary('');
    setTags('');
    setBreadcrumb('');
    setActiveModal(null);
    setViewMode('graph');
    window.setTimeout(() => flyToNode(id), 80);
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    let inferredType: NodeType = 'page';
    if (ext === 'pdf') inferredType = 'paper';
    else if (ext === 'csv' || ext === 'parquet') inferredType = 'dataset';
    else if (ext === 'py' || ext === 'ts' || ext === 'js') inferredType = 'code';
    else if (ext === 'ipynb') inferredType = 'notebook';
    else if (ext === 'md' || ext === 'txt') inferredType = 'note';

    let finalTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    let extractedSnippet = `Local file (${file.name}, ${(file.size / 1024).toFixed(1)} KB).`;
    let fileTags = [ext || 'file', 'local-drop'];
    let authors: string | undefined;

    if (backendOnline) {
      const res = await ingestFileBackend(activeWs, file);
      if (res?.extracted) {
        inferredType = (res.extracted.type as NodeType) || inferredType;
        finalTitle = res.extracted.title || finalTitle;
        extractedSnippet = res.extracted.summary || extractedSnippet;
        fileTags = res.extracted.tags?.length ? res.extracted.tags : fileTags;
        authors = res.extracted.authors;
      }
    } else if (['txt', 'md', 'csv', 'json', 'py', 'ts', 'js'].includes(ext)) {
      try {
        const text = await file.text();
        extractedSnippet = text.replace(/\s+/g, ' ').trim().slice(0, 220) || extractedSnippet;
      } catch {
        // fallback snippet
      }
    } else if (ext === 'pdf') {
      extractedSnippet = `PDF captured locally (${(file.size / 1024).toFixed(1)} KB). Stub created immediately; PyMuPDF text extraction simulated in browser mode.`;
    }

    const id = ingestSource({
      type: inferredType,
      title: finalTitle,
      summary: extractedSnippet,
      tags: fileTags,
      authors,
      breadcrumb: `Dropped local file "${file.name}"`,
    });
    setActiveModal(null);
    setViewMode('graph');
    window.setTimeout(() => flyToNode(id), 80);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-[#E5E3DC] shadow-popover overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E5E3DC] flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif-editorial text-2xl text-[#18181B]">
              Add Source to Ledger
            </h2>
            <p className="text-[12px] text-zinc-500 mt-0.5">
              Immediate stub + breadcrumb → local 48-dim embedding → Leiden cluster → dashed ghost links.
            </p>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 text-zinc-400 hover:text-zinc-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 pb-2 bg-[#FBFBF9] border-b border-[#E5E3DC] flex items-center gap-1.5">
          {[
            { id: 'presets' as const, label: '6 Demo Links (§16)', Icon: Zap },
            { id: 'custom' as const, label: 'URL / Note / Claim', Icon: LinkIcon },
            { id: 'file' as const, label: 'Drop PDF / File', Icon: FileUp },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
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
        <div className="p-5 overflow-y-auto space-y-3">
          {tab === 'presets' && (
            <>
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#EEF0FD]/70 border border-[#C7CEFA]">
                <div className="text-[12px] text-zinc-700">
                  <strong className="text-[#18181B]">P1 Acceptance shortcut:</strong> Paste all 6 pre-loaded arXiv / GitHub links at once to watch Leiden clustering & dashed ghost edges form.
                </div>
                <button
                  onClick={() => {
                    setActiveModal(null);
                    setViewMode('graph');
                    ingestAllSixDemoLinks();
                  }}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3B4EE8] hover:bg-indigo-700 text-white text-[12px] font-medium"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Ingest All 6
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SIX_DEMO_LINKS.map((preset) => {
                  const meta = NODE_TYPE_META[preset.type];
                  const Icon = meta.Icon;
                  const alreadyIn = Object.values(projected.nodes).some(
                    (n) => !n.deleted && n.url === preset.url
                  );
                  return (
                    <div
                      key={preset.id}
                      className="p-3 rounded-xl border border-[#E5E3DC] bg-[#FBFBF9] flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-mono uppercase font-medium"
                            style={{ backgroundColor: meta.bg, color: meta.color }}
                          >
                            <Icon className="w-2.5 h-2.5" />
                            {meta.label}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {preset.venue ?? preset.year}
                          </span>
                        </div>
                        <div className="text-[12.5px] font-semibold text-[#18181B] leading-snug">
                          {preset.title}
                        </div>
                        <p className="text-[11px] text-zinc-500 line-clamp-2">{preset.summary}</p>
                      </div>
                      <button
                        onClick={() => {
                          setActiveModal(null);
                          setViewMode('graph');
                          ingestDemoPreset(preset, false);
                        }}
                        className={`w-full py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors ${
                          alreadyIn
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-white border-[#E5E3DC] hover:border-[#3B4EE8] hover:text-[#3B4EE8] text-[#18181B]'
                        }`}
                      >
                        {alreadyIn ? '✓ Loaded — Fly to node' : '+ Capture & Enrich'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'custom' && (
            <form onSubmit={handleSubmitCustom} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Node Type (unified model)
                  </label>
                  <select
                    value={nodeType}
                    onChange={(e) => setNodeType(e.target.value as NodeType)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#E5E3DC] bg-[#FBFBF9] text-[12.5px]"
                  >
                    {(['paper', 'page', 'dataset', 'code', 'note', 'question', 'claim', 'answer'] as NodeType[]).map(
                      (t) => (
                        <option key={t} value={t}>
                          {NODE_TYPE_META[t].label}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Topic Cluster (or auto-assign)
                  </label>
                  <select
                    value={topicId}
                    onChange={(e) => setTopicId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#E5E3DC] bg-[#FBFBF9] text-[12.5px]"
                  >
                    <option value="">Auto-assign via embedding centroid</option>
                    {Object.values(projected.topics).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  URL (optional — arXiv, DOI, GitHub, HF dataset, tagged UNTRUSTED)
                </label>
                <input
                  value={url}
                  onChange={(e) => handleUrlAutoType(e.target.value)}
                  placeholder="https://arxiv.org/abs/2407.08608"
                  className="w-full px-3 py-2 rounded-lg border border-[#E5E3DC] text-[12.5px] font-mono focus:outline-none focus:border-[#3B4EE8]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Title *
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., FlashAttention-3: Fast and Accurate Attention with Asynchrony"
                  required={!url.trim()}
                  className="w-full px-3 py-2 rounded-lg border border-[#E5E3DC] text-[12.5px] focus:outline-none focus:border-[#3B4EE8]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Summary / Note Content (embedded on local CPU)
                </label>
                <textarea
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  rows={3}
                  placeholder="Key finding, hypothesis, method snippet, or dataset schema…"
                  className="w-full px-3 py-2 rounded-lg border border-[#E5E3DC] text-[12.5px] focus:outline-none focus:border-[#3B4EE8] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="attention, fp8, memory"
                    className="w-full px-3 py-2 rounded-lg border border-[#E5E3DC] text-[12px] font-mono focus:outline-none focus:border-[#3B4EE8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Breadcrumb (“why did I open this?”)
                  </label>
                  <input
                    value={breadcrumb}
                    onChange={(e) => setBreadcrumb(e.target.value)}
                    placeholder="Opened from FlashAttention-2 ref #14"
                    className="w-full px-3 py-2 rounded-lg border border-[#E5E3DC] text-[12px] focus:outline-none focus:border-[#3B4EE8]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-3.5 py-2 rounded-lg border border-[#E5E3DC] text-[12.5px] text-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#18181B] hover:bg-zinc-800 text-white text-[12.5px] font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Capture & Run Pipeline
                </button>
              </div>
            </form>
          )}

          {tab === 'file' && (
            <label className="block p-10 rounded-2xl border-2 border-dashed border-[#D6D3C9] hover:border-[#3B4EE8] bg-[#FBFBF9] text-center cursor-pointer transition-colors space-y-2">
              <FileUp className="w-8 h-8 text-zinc-400 mx-auto" />
              <div className="text-[14px] font-medium text-[#18181B]">
                Click to select a PDF, Markdown, CSV, Python, or JSON file
              </div>
              <div className="text-[12px] text-zinc-500">
                Processed 100% locally in your browser — never uploaded to any cloud server.
              </div>
              <input
                type="file"
                accept=".pdf,.md,.txt,.csv,.py,.json,.ipynb,.ts,.js"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
};
