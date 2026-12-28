"use client";

import React from "react";

const TOOL_LABELS: Record<string, string> = {
  create_task: "Create follow-up task",
  propose_boq_adjustment: "Propose BOQ adjustment",
  raise_security_alert: "Raise security alert",
  payment_reconciliation: "Payment reconciliation",
  boq_audit: "BOQ audit",
  search_brain: "Search project brain",
  list_documents: "List documents",
  project_summary: "Project summary",
  list_boq: "Read BOQ",
  list_wir: "Read WIRs",
  list_mir: "Read MIRs",
  list_variations: "Read variations",
  list_claims: "Read claims",
  list_drawings: "Read drawings",
  list_clauses: "Read contract clauses",
  list_payment_certificates: "Read payment certificates",
  request_specialist: "Delegate to specialist",
  list_past_missions: "Read mission memory",
  spawn_temp_agent: "Spawn temporary specialist",
  draft_correspondence: "Draft official notice",
};

function cleanLine(text: string): string {
  let out = (text || "").replace(/\[doc:\s*([^\]]*)\]/gi, (_, inner: string) => {
    const t = String(inner || "").trim();
    if (!t) return "";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\s+p\d+)?$/i.test(t)) {
      const pm = t.match(/p(\d+)/i);
      return pm ? ` (p.${pm[1]})` : "";
    }
    if (/^p\d+$/i.test(t)) return ` (p.${t.slice(1)})`;
    return `Source: ${t}`;
  });
  out = out.replace(/\s*\[doc:[^\]]*$/i, "");
  // Strip LaTeX math ($...$, \times, \text{...})
  out = out.replace(/\$([^$\n]{1,160})\$/g, (_, expr: string) =>
    expr
      .replace(/\\text\{\s*([^}]*?)\s*\}/g, "$1")
      .replace(/\\mathrm\{\s*([^}]*?)\s*\}/g, "$1")
      .replace(/\\times/g, "×")
      .replace(/\\cdot/g, "·")
      .replace(/\\,/g, " ")
      .replace(/\\([a-zA-Z]+)/g, "$1")
      .replace(/[ \t]{2,}/g, " ")
      .trim(),
  );
  out = out
    .replace(/\\text\{\s*([^}]*?)\s*\}/g, "$1")
    .replace(/\\mathrm\{\s*([^}]*?)\s*\}/g, "$1")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·");
  // Replace code-styled or bare snake_case tool names
  for (const [raw, label] of Object.entries(TOOL_LABELS)) {
    out = out.replace(new RegExp(`\`${raw}\``, "gi"), label);
    out = out.replace(new RegExp(`\\b${raw}\\b`, "gi"), label);
  }
  return out.replace(/`\s*`/g, "").replace(/[ \t]{2,}/g, " ");
}

export function stripMarkdown(text: string): string {
  return cleanLine(text || "")
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/^[-*_]{3,}\s*$/gm, " ")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function renderInline(raw: string, keyPrefix: string, depth = 0): React.ReactNode[] {
  const text = depth === 0 ? cleanLine(raw) : raw;
  const parts: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > last) {
      parts.push(text.slice(last, m.index));
    }
    const tok = m[0];
    if (tok.startsWith("**") && tok.endsWith("**")) {
      const inner = tok.slice(2, -2);
      parts.push(
        <strong key={`${keyPrefix}-b-${i}`} className="font-semibold text-ink">
          {depth < 2 ? renderInline(inner, `${keyPrefix}-b-${i}`, depth + 1) : inner}
        </strong>,
      );
    } else if (tok.startsWith("`") && tok.endsWith("`")) {
      parts.push(
        <code key={`${keyPrefix}-c-${i}`} className="rounded bg-ivory px-1 py-0.5 font-mono text-[0.9em] text-arctic-deep">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("*") && tok.endsWith("*")) {
      const inner = tok.slice(1, -1);
      parts.push(<em key={`${keyPrefix}-i-${i}`}>{depth < 2 ? renderInline(inner, `${keyPrefix}-i-${i}`, depth + 1) : inner}</em>);
    }
    last = m.index + tok.length;
    i++;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function RichText({ text, className = "" }: { text: string; className?: string }) {
  const lines = (text || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;

  const flushList = (key: string) => {
    if (listItems.length === 0) return;
    const Tag = listOrdered ? "ol" : "ul";
    blocks.push(
      <Tag key={key} className={`my-1.5 space-y-1 pl-5 ${listOrdered ? "list-decimal" : "list-disc"}`}>
        {listItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInline(item, `${key}-${idx}`)}
          </li>
        ))}
      </Tag>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList(`fl-${idx}`);
      return;
    }
    if (/^-{3,}$/.test(trimmed)) {
      flushList(`fl-${idx}`);
      blocks.push(<hr key={`hr-${idx}`} className="my-2 border-line/70" />);
      return;
    }
    const heading = trimmed.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      flushList(`fl-${idx}`);
      blocks.push(
        <p key={`h-${idx}`} className="mt-2.5 text-sm font-semibold text-ink">
          {renderInline(heading[1], `h-${idx}`)}
        </p>,
      );
      return;
    }
    const bullet = trimmed.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      if (listItems.length > 0 && listOrdered) flushList(`fl-${idx}`);
      listOrdered = false;
      listItems.push(bullet[1]);
      return;
    }
    const numbered = trimmed.match(/^\d+\.\s+(.*)$/);
    if (numbered) {
      if (listItems.length > 0 && !listOrdered) flushList(`fl-${idx}`);
      listOrdered = true;
      listItems.push(numbered[1]);
      return;
    }
    flushList(`fl-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInline(trimmed, `p-${idx}`)}
      </p>,
    );
  });
  flushList("fl-end");

  return <div className={`space-y-1.5 text-sm ${className}`}>{blocks}</div>;
}
