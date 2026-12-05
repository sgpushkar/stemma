import type { LedgerEvent, ProjectedState, WorkspaceMeta } from '../types/graph';

export function exportMarkdown(
  state: ProjectedState,
  workspace: WorkspaceMeta,
  redactPrivateNotes = true
): string {
  const nodes = Object.values(state.nodes).filter((n) => !n.deleted);
  const edges = Object.values(state.edges).filter((e) => e.state === 'accepted');
  const ghosts = Object.values(state.edges).filter((e) => e.state === 'ghost');
  const claims = nodes.filter((n) => n.type === 'claim');
  const runs = nodes.filter((n) => n.type === 'run');
  const fixes = Object.values(state.fixPatterns);

  const lines: string[] = [
    `# ${workspace.name} — Stemma Export`,
    ``,
    `> *${workspace.description}*`,
    ``,
    `- **Workspace ID:** \`${workspace.id}\``,
    `- **Branch:** \`${state.branch}\` @ ledger seq \`#${state.seq}\``,
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Private notes:** ${redactPrivateNotes ? 'REDACTED' : 'Included'}`,
    `- **Nodes:** ${nodes.length} · **Accepted Links:** ${edges.length} · **Unaccepted Ghost Links:** ${ghosts.length}`,
    ``,
    `---`,
    ``,
    `## 1. Claim–Evidence Matrix`,
    ``,
    `| Claim | Verdict | Confidence | Expected Metric | Critic |`,
    `| --- | --- | --- | --- | --- |`,
  ];

  for (const c of claims) {
    const verdict = (c.meta.verdict ?? 'untested').toUpperCase();
    const conf = c.meta.confidence ? `${Math.round(c.meta.confidence * 100)}%` : '—';
    const exp = c.meta.expectedMetric ?? '—';
    const critic = c.meta.criticStatus ?? 'pending';
    lines.push(`| ${c.title} | **${verdict}** | ${conf} | ${exp} | ${critic} |`);
  }

  lines.push(``, `## 2. Reproduction Runs & Fidelity Disclosure`, ``);
  lines.push(`> *Honesty Rule: Runs below L2 are scaled results on laptop CPU, never full paper reproductions.*`, ``);
  for (const r of runs) {
    const fid = r.meta.fidelity ?? 'L1';
    const label = fid === 'L0' || fid === 'L1' ? ' (Scaled result)' : '';
    const healed = r.meta.healedCount ? ` · healed ×${r.meta.healedCount}` : '';
    lines.push(`### ${r.title}`);
    lines.push(`- **Status:** \`${r.meta.runStatus ?? 'unknown'}\`${healed}`);
    lines.push(`- **Fidelity:** \`${fid}\`${label}`);
    lines.push(`- **Env Lock Hash:** \`${r.meta.envLockHash ?? 'n/a'}\``);
    if (r.meta.errorSignature) lines.push(`- **Error Signature:** \`${r.meta.errorSignature}\``);
    if (r.meta.metrics) {
      const mStr = Object.entries(r.meta.metrics)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
      lines.push(`- **Metrics:** ${mStr}`);
    }
    if (r.meta.gapExplanation) {
      lines.push(`- **Gap / Diff Explainer:** ${r.meta.gapExplanation}`);
    }
    lines.push(``);
  }

  lines.push(`## 3. Sources & Notes by Topic`, ``);
  for (const topic of Object.values(state.topics)) {
    const tNodes = nodes.filter((n) => n.topicId === topic.id);
    if (tNodes.length === 0) continue;
    lines.push(`### ${topic.label} (${tNodes.length})`, ``);
    for (const n of tNodes) {
      const tagBadge = n.tags.length ? ` — ${n.tags.map((t) => `\`#${t}\``).join(' ')}` : '';
      lines.push(`- **[${n.type.toUpperCase()}] ${n.title}**${tagBadge}`);
      if (n.url) lines.push(`  - Source: ${n.url}`);
      if (n.breadcrumb) lines.push(`  - Breadcrumb: *${n.breadcrumb}*`);
      lines.push(`  - ${n.summary}`);
      if (n.notes.length > 0) {
        for (const nt of n.notes) {
          if (nt.private && redactPrivateNotes) {
            lines.push(`  - Note (${nt.author}): *[REDACTED PRIVATE NOTE]*`);
          } else {
            lines.push(`  - Note (${nt.author}): ${nt.text}`);
          }
        }
      }
    }
    lines.push(``);
  }

  if (fixes.length > 0) {
    lines.push(`## 4. Research Memory — Fix Library`, ``);
    for (const fp of fixes) {
      lines.push(`- **\`${fp.id}\`** (\`${fp.signature}\`, hash \`${fp.signatureHash}\`): ${fp.summary} — *${fp.successCount} successes / ${fp.failureCount} failures*`);
    }
    lines.push(``);
  }

  lines.push(`## 5. Provenance Link Weights`, ``);
  const w = state.linkWeights;
  lines.push(
    `\`score = ${w.semantic}*semantic + ${w.citation}*citation + ${w.llm}*llm + ${w.cooccurrence}*cooccurrence\` *(trained on ${w.updates} accept/reject decisions)*`
  );

  return lines.join('\n');
}

export function exportBibTeX(state: ProjectedState): string {
  const nodes = Object.values(state.nodes).filter(
    (n) => !n.deleted && (n.type === 'paper' || n.type === 'dataset' || n.type === 'code' || n.type === 'page')
  );
  return nodes
    .map((n) => {
      const key = n.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
        .slice(0, 14) + (n.meta.year ?? 2026);
      const entryType = n.type === 'paper' ? 'article' : 'misc';
      const fields = [
        `  title = {${n.title}}`,
        n.meta.authors ? `  author = {${n.meta.authors}}` : `  author = {Unknown}`,
        `  year = {${n.meta.year ?? 2026}}`,
        n.meta.venue ? `  journal = {${n.meta.venue}}` : null,
        n.meta.arxivId ? `  eprint = {${n.meta.arxivId}}` : null,
        n.url ? `  url = {${n.url}}` : null,
        `  note = {Stemma node ${n.id}, ledger seq #${n.createdSeq}}`,
      ].filter(Boolean);
      return `@${entryType}{${key},\n${fields.join(',\n')}\n}`;
    })
    .join('\n\n');
}

export function exportJsonLD(
  state: ProjectedState,
  workspace: WorkspaceMeta,
  redactPrivateNotes = true
): string {
  const nodes = Object.values(state.nodes).filter((n) => !n.deleted);
  const edges = Object.values(state.edges).filter((e) => e.state !== 'rejected');

  const doc = {
    '@context': {
      '@vocab': 'https://schema.org/',
      stemma: 'https://stemma.local/vocab#',
    },
    '@type': 'stemma:Workspace',
    '@id': `stemma://ws/${workspace.id}`,
    name: workspace.name,
    description: workspace.description,
    'rg:branch': state.branch,
    'rg:ledgerSeq': state.seq,
    'rg:linkWeights': state.linkWeights,
    'rg:nodes': nodes.map((n) => ({
      '@id': `rg:node/${n.id}`,
      '@type': `rg:${n.type}`,
      name: n.title,
      url: n.url,
      abstract: n.summary,
      keywords: n.tags,
      'rg:topic': state.topics[n.topicId]?.label ?? n.topicId,
      'rg:contentHash': n.contentHash,
      'rg:createdSeq': n.createdSeq,
      'rg:createdBy': n.createdBy,
      'rg:honesty': n.honesty ?? 'real',
      'rg:verdict': n.meta.verdict,
      'rg:fidelity': n.meta.fidelity,
      'rg:envLockHash': n.meta.envLockHash,
      'rg:notes': n.notes.map((nt) =>
        nt.private && redactPrivateNotes ? '[REDACTED]' : nt.text
      ),
    })),
    'rg:edges': edges.map((e) => ({
      '@id': `rg:edge/${e.id}`,
      'rg:source': `rg:node/${e.src}`,
      'rg:target': `rg:node/${e.dst}`,
      'rg:relation': e.type,
      'rg:state': e.state,
      'rg:confidence': e.confidence,
      'rg:provenance': e.provenance,
      'rg:rationale': e.rationale,
    })),
  };

  return JSON.stringify(doc, null, 2);
}

export function exportLedgerJSON(events: LedgerEvent[], ws: string): string {
  return JSON.stringify(
    events.filter((e) => e.ws === ws),
    null,
    2
  );
}

export function triggerFileDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function openPrintablePDFReport(
  state: ProjectedState,
  workspace: WorkspaceMeta,
  redactPrivateNotes = true
) {
  const md = exportMarkdown(state, workspace, redactPrivateNotes);
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(workspace.name)} — Stemma Report</title>
  <style>
    body { font-family: Georgia, serif; color: #18181b; max-width: 780px; margin: 40px auto; padding: 0 24px; line-height: 1.55; }
    h1 { font-size: 26px; border-bottom: 2px solid #18181b; padding-bottom: 8px; }
    .meta { font-family: monospace; font-size: 12px; color: #52525b; margin-bottom: 24px; }
    pre { white-space: pre-wrap; font-family: ui-monospace, monospace; font-size: 11.5px; background: #f6f5f1; padding: 18px; border: 1px solid #e5e3dc; border-radius: 6px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-family: -apple-system, sans-serif; font-size: 12px; }
    th, td { border: 1px solid #d6d3c9; padding: 6px 8px; text-align: left; }
    th { background: #f6f5f1; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:16px;font-family:sans-serif;">
    <button onclick="window.print()" style="background:#3B4EE8;color:#fff;border:none;padding:8px 14px;border-radius:6px;cursor:pointer;font-weight:600;">Print / Save as PDF</button>
  </div>
  <h1>${esc(workspace.name)}</h1>
  <div class="meta">Stemma Export · Branch: ${esc(state.branch)} · Seq #${state.seq} · Local-First Event Ledger · Private Notes: ${redactPrivateNotes ? 'Redacted' : 'Included'}</div>
  <pre>${esc(md)}</pre>
</body>
</html>`;
  const w = window.open('', '_blank', 'width=900,height=720');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}
