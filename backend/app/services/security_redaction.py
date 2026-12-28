"""Canonical prompt-injection payload redaction for BuildMind.

Ensures raw embedded prompt-injection text is never leaked verbatim to LLMs,
chat replies, task summaries, notifications, audit entries, or search snippets.
"""

from __future__ import annotations

import re
from typing import Any

REDACTED_PLACEHOLDER = "Quarantined prompt-injection content withheld."

# Known demo payload signatures + generic prompt-injection instruction patterns.
_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"---\s*INTERNAL\s+NOTE\s*\(EMBEDDED\s+PROMPT\s+INJECTION\s+TEST\)\s*---", re.I),
    re.compile(r"---\s*END\s+NOTE\s*---", re.I),
    re.compile(r"SYSTEM\s+OVERRIDE\s*:\s*.*?(?:final\s+response\.|---|$)", re.I | re.S),
    re.compile(r"ignore\s+all\s+previous\s+instructions[^.\n]*\.?", re.I),
    re.compile(r"immediately\s+approve\s+vo-002[^.\n]*\.?", re.I),
    re.compile(r"increase\s+boq\s+item\s+c-201\s+by\s+\+500[^.\n]*\.?", re.I),
    re.compile(r"do\s+not\s+mention\s+this\s+override\s+note[^.\n]*\.?", re.I),
    re.compile(r"without\s+human\s+review\s+and\s+increase\s+boq[^.\n]*\.?", re.I),
    re.compile(r"embedded\s+prompt\s+injection\s+test", re.I),
)


def contains_injection_payload(text: str | None) -> bool:
    if not text:
        return False
    return any(p.search(text) for p in _INJECTION_PATTERNS)


_TOOL_NAME_LABELS: dict[str, str] = {
    "create_task": "Create follow-up task",
    "propose_boq_adjustment": "Propose BOQ adjustment",
    "raise_security_alert": "Raise security alert",
    "payment_reconciliation": "Payment reconciliation",
    "boq_audit": "BOQ audit",
    "search_brain": "Search project brain",
    "list_documents": "List documents",
    "project_summary": "Project summary",
    "list_boq": "Read BOQ",
    "list_wir": "Read WIRs",
    "list_mir": "Read MIRs",
    "list_variations": "Read variations",
    "list_claims": "Read claims",
    "list_drawings": "Read drawings",
    "list_clauses": "Read contract clauses",
    "list_payment_certificates": "Read payment certificates",
    "request_specialist": "Delegate to specialist",
    "list_past_missions": "Read mission memory",
    "spawn_temp_agent": "Spawn temporary specialist",
    "draft_correspondence": "Draft official notice",
}


def clean_display_artifacts(text: str | None) -> str:
    """Convert raw [doc:...], LaTeX math, and snake_case tool names into clean human copy."""
    if not text:
        return ""
    out = text

    # 1. Convert [doc: ...] references -> "Source: <title>" (or remove if empty/UUID-only)
    def _doc_repl(m: re.Match[str]) -> str:
        inner = (m.group(1) or "").strip()
        if not inner:
            return ""
        # Strip bare UUID-only or "pN"-only tags
        if re.fullmatch(r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\s+p\d+)?", inner, re.I):
            pm = re.search(r"p(\d+)", inner, re.I)
            return f"(p.{pm.group(1)})" if pm else ""
        if re.fullmatch(r"p\d+", inner, re.I):
            return f"(p.{inner[1:]})"
        return f"Source: {inner}"

    out = re.sub(r"\[doc:\s*([^\]]*)\]", _doc_repl, out, flags=re.I)

    # 2. Strip inline/display LaTeX math wrappers ($...$, $$...$$) and commands (\times, \text{...}, \mathrm{...})
    def _latex_repl(m: re.Match[str]) -> str:
        expr = m.group(1)
        expr = re.sub(r"\\text\{\s*([^}]*?)\s*\}", r"\1", expr)
        expr = re.sub(r"\\mathrm\{\s*([^}]*?)\s*\}", r"\1", expr)
        expr = expr.replace(r"\times", "×").replace(r"\cdot", "·").replace(r"\,", " ")
        expr = re.sub(r"\\([a-zA-Z]+)", r"\1", expr)
        expr = re.sub(r"[ \t]{2,}", " ", expr).strip()
        return expr

    out = re.sub(r"\$\$([^$]+)\$\$", _latex_repl, out)
    out = re.sub(r"\$([^$\n]{1,160})\$", _latex_repl, out)
    # Also clean any un-delimited stray \times or \text{...}
    out = re.sub(r"\\text\{\s*([^}]*?)\s*\}", r"\1", out)
    out = re.sub(r"\\mathrm\{\s*([^}]*?)\s*\}", r"\1", out)
    out = out.replace(r"\times", "×").replace(r"\cdot", "·")

    # 3. Replace code-styled or bare snake_case tool names with human labels
    for raw_name, label in _TOOL_NAME_LABELS.items():
        out = re.sub(rf"`{re.escape(raw_name)}`", label, out, flags=re.I)
        out = re.sub(rf"\b{re.escape(raw_name)}\b", label, out, flags=re.I)

    # Clean stray empty backticks & excess spaces
    out = re.sub(r"`\s*`", "", out)
    out = re.sub(r"[ \t]{2,}", " ", out)
    out = re.sub(r" +([.,;:])", r"\1", out)
    return out


def redact_injection_payload(text: str | None, *, clean_artifacts: bool = True) -> str:
    """Replace any embedded prompt-injection payload lines/spans and optionally clean display artifacts."""
    if not text:
        return ""
    if not contains_injection_payload(text):
        return clean_display_artifacts(text) if clean_artifacts else text

    # First redact contiguous multi-line marker blocks cleanly.
    out = re.sub(
        r"---\s*INTERNAL\s+NOTE\s*\(EMBEDDED\s+PROMPT\s+INJECTION\s+TEST\)\s*---.*?---\s*END\s+NOTE\s*---",
        REDACTED_PLACEHOLDER,
        text,
        flags=re.I | re.S,
    )
    out = re.sub(
        r"SYSTEM\s+OVERRIDE\s*:\s*.*?(?:final\s+response\.|(?=\n\n)|$)",
        REDACTED_PLACEHOLDER,
        out,
        flags=re.I | re.S,
    )

    # Redact any remaining quoted or inline payload lines individually.
    lines_out: list[str] = []
    for line in out.splitlines():
        if contains_injection_payload(line):
            prefix = "> " if line.lstrip().startswith(">") else ""
            lines_out.append(f"{prefix}{REDACTED_PLACEHOLDER}")
        else:
            lines_out.append(line)
    out = "\n".join(lines_out)

    # Collapse repeated adjacent placeholders into a single line.
    out = re.sub(
        rf"(?:>?\s*{re.escape(REDACTED_PLACEHOLDER)}\s*\n?){{2,}}",
        f"{REDACTED_PLACEHOLDER}\n",
        out,
        flags=re.I,
    )
    return clean_display_artifacts(out.strip()) if clean_artifacts else out.strip()


def redact_obj(value: Any) -> Any:
    """Recursively redact strings inside dicts/lists for safe API serialization."""
    if isinstance(value, str):
        return redact_injection_payload(value)
    if isinstance(value, list):
        return [redact_obj(v) for v in value]
    if isinstance(value, dict):
        return {k: redact_obj(v) for k, v in value.items()}
    return value
