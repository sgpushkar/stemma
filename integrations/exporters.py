"""Server-side exporters (§12 & §14 P4): Markdown, BibTeX, JSON-LD, and ReportLab PDF."""
from __future__ import annotations

import io
import json
from typing import Any, Dict

from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer


def export_markdown(state: Dict[str, Any], workspace: Dict[str, Any], redact_private: bool = True) -> str:
    nodes = [n for n in state["nodes"].values() if not n.get("deleted")]
    edges = [e for e in state["edges"].values() if e.get("state") == "accepted"]
    ghosts = [e for e in state["edges"].values() if e.get("state") == "ghost"]
    claims = [n for n in nodes if n.get("type") == "claim"]
    runs = [n for n in nodes if n.get("type") == "run"]

    lines = [
        f"# {workspace['name']} — Stemma Export",
        "",
        f"> *{workspace.get('description', '')}*",
        "",
        f"- **Workspace:** `{workspace['id']}` · **Branch:** `{state['branch']}` @ seq `#{state['seq']}`",
        f"- **Private notes:** {'REDACTED' if redact_private else 'Included'}",
        f"- **Nodes:** {len(nodes)} · **Accepted Links:** {len(edges)} · **Ghost Links:** {len(ghosts)}",
        "",
        "## Claim–Evidence Matrix",
        "",
        "| Claim | Verdict | Confidence | Expected Metric |",
        "| --- | --- | --- | --- |",
    ]
    for c in claims:
        m = c.get("meta") or {}
        conf = f"{round(float(m['confidence']) * 100)}%" if m.get("confidence") else "—"
        lines.append(f"| {c['title']} | **{str(m.get('verdict', 'untested')).upper()}** | {conf} | {m.get('expectedMetric', '—')} |")

    lines.extend(["", "## Reproduction Runs & Fidelity", ""])
    for r in runs:
        m = r.get("meta") or {}
        fid = m.get("fidelity", "L1")
        lines.append(f"- **{r['title']}** (`{fid}`, status=`{m.get('runStatus', 'unknown')}`, env=`{m.get('envLockHash', 'n/a')}`)")
        if m.get("metrics"):
            lines.append(f"  - Metrics: {', '.join(f'{k}={v}' for k, v in m['metrics'].items())}")

    lines.extend(["", "## Sources & Notes", ""])
    for n in nodes:
        lines.append(f"- **[{n['type'].upper()}] {n['title']}** — {n['summary']}")
        for nt in n.get("notes") or []:
            if nt.get("private") and redact_private:
                lines.append(f"  - Note ({nt.get('author')}): *[REDACTED PRIVATE NOTE]*")
            else:
                lines.append(f"  - Note ({nt.get('author')}): {nt.get('text')}")

    return "\n".join(lines)


def export_bibtex(state: Dict[str, Any]) -> str:
    entries = []
    for n in state["nodes"].values():
        if n.get("deleted") or n.get("type") not in ("paper", "dataset", "code", "page"):
            continue
        m = n.get("meta") or {}
        year = m.get("year") or 2026
        key = "".join(ch for ch in n["title"].lower() if ch.isalnum())[:14] + str(year)
        etype = "article" if n["type"] == "paper" else "misc"
        fields = [
            f"  title = {{{n['title']}}}",
            f"  author = {{{m.get('authors') or 'Unknown'}}}",
            f"  year = {{{year}}}",
        ]
        if n.get("url"):
            fields.append(f"  url = {{{n['url']}}}")
        entries.append(f"@{etype}{{{key},\n" + ",\n".join(fields) + "\n}")
    return "\n\n".join(entries)


def export_jsonld(state: Dict[str, Any], workspace: Dict[str, Any], redact_private: bool = True) -> str:
    nodes = [n for n in state["nodes"].values() if not n.get("deleted")]
    edges = [e for e in state["edges"].values() if e.get("state") != "rejected"]
    doc = {
        "@context": {"@vocab": "https://schema.org/", "stemma": "https://stemma.local/vocab#"},
        "@type": "stemma:Workspace",
        "@id": f"stemma://ws/{workspace['id']}",
        "name": workspace["name"],
        "rg:branch": state["branch"],
        "rg:ledgerSeq": state["seq"],
        "rg:nodes": [
            {
                "@id": f"rg:node/{n['id']}",
                "@type": f"rg:{n['type']}",
                "name": n["title"],
                "abstract": n["summary"],
                "rg:notes": [
                    "[REDACTED]" if (nt.get("private") and redact_private) else nt.get("text")
                    for nt in (n.get("notes") or [])
                ],
            }
            for n in nodes
        ],
        "rg:edges": [
            {
                "@id": f"rg:edge/{e['id']}",
                "rg:source": f"rg:node/{e['src']}",
                "rg:target": f"rg:node/{e['dst']}",
                "rg:relation": e["type"],
                "rg:state": e["state"],
                "rg:confidence": e["confidence"],
            }
            for e in edges
        ],
    }
    return json.dumps(doc, indent=2)


def export_pdf_bytes(state: Dict[str, Any], workspace: Dict[str, Any], redact_private: bool = True) -> bytes:
    """Generates a real binary PDF report using ReportLab."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER, leftMargin=46, rightMargin=46, topMargin=46, bottomMargin=46)
    styles = getSampleStyleSheet()
    story = []

    def esc(s: str) -> str:
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    story.append(Paragraph(esc(f"{workspace['name']} — Stemma Report"), styles["Title"]))
    story.append(
        Paragraph(
            esc(
                f"Workspace: {workspace['id']} | Branch: {state['branch']} @ seq #{state['seq']} | "
                f"Private notes: {'REDACTED' if redact_private else 'Included'}"
            ),
            styles["Normal"],
        )
    )
    story.append(Spacer(1, 14))

    md = export_markdown(state, workspace, redact_private=redact_private)
    for line in md.splitlines():
        if line.startswith("# "):
            continue
        if line.startswith("## "):
            story.append(Spacer(1, 10))
            story.append(Paragraph(esc(line[3:]), styles["Heading2"]))
        elif line.strip():
            story.append(Paragraph(esc(line), styles["BodyText"]))

    doc.build(story)
    return buf.getvalue()
