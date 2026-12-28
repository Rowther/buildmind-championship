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


def redact_injection_payload(text: str | None) -> str:
    """Replace any embedded prompt-injection payload lines/spans with a safe notice."""
    if not text:
        return ""
    if not contains_injection_payload(text):
        return text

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
    return out.strip()


def redact_obj(value: Any) -> Any:
    """Recursively redact strings inside dicts/lists for safe API serialization."""
    if isinstance(value, str):
        return redact_injection_payload(value)
    if isinstance(value, list):
        return [redact_obj(v) for v in value]
    if isinstance(value, dict):
        return {k: redact_obj(v) for k, v in value.items()}
    return value
