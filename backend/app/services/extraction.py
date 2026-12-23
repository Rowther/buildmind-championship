from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field
from pathlib import Path

SUPPORTED_TEXT = {
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
    "text/plain",
}
SUPPORTED_IMAGE = {"image/png", "image/jpeg", "image/tiff", "image/webp"}
PRESERVED_ONLY = {
    ".dwg", ".dxf", ".ifc", ".step", ".stp", ".rvt", ".skp",
}

ENTITY_PATTERNS: list[tuple[str, str]] = [
    ("drawing_no", r"\b[A-Z]{1,4}-[A-Z0-9]{1,4}-\d{2,4}(?:-[A-Z0-9]{1,4})?(?:\s?REV\.?\s?[A-Z0-9]{1,3})?\b"),
    ("boq_ref", r"\b(?:BOQ\s?)[A-Z0-9][A-Z0-9./-]{1,20}\b"),
    ("spec_ref", r"\b(?:SPEC|SECTION)\s?[0-9]{2}\s?[0-9]{2}\s?[0-9]{2}\b"),
    ("clause_ref", r"\b(?:Clause|Sub-?Clause|GC)\s?[0-9]{1,3}(?:\.[0-9]{1,3}){0,3}\b"),
    ("wir_ref", r"\bWIR[-\s]?[A-Z0-9/-]{2,20}\b"),
    ("mir_ref", r"\bMIR[-\s]?[A-Z0-9/-]{2,20}\b"),
    ("variation_ref", r"\b(?:VO|VI|CV)[-\s]?[A-Z0-9/-]{2,20}\b"),
    ("claim_ref", r"\b(?:Claim|EOT)[-\s]?[A-Z0-9/-]{1,20}\b"),
    ("revision", r"\b(?:REV(?:ISION)?\.?\s?)([A-Z]{1,2}[0-9]{0,2}|\d{1,2})\b"),
    ("date", r"\b\d{1,2}[-/](?:0?[1-9]|1[0-2])[-/](?:19|20)\d{2}\b"),
    ("currency_amount", r"\b(?:AED|USD|EUR)\s?\d[\d,]*(?:\.\d{2})?\b"),
]
_COMPILED = [(name, re.compile(pat, re.IGNORECASE)) for name, pat in ENTITY_PATTERNS]


@dataclass
class ExtractedContent:
    pages: list[str] = field(default_factory=list)
    tables: list[dict] = field(default_factory=list)
    text: str = ""
    status: str = "processed"
    capability_notes: str = ""
    parser: str = ""


def _extract_pdf(data: bytes) -> ExtractedContent:
    content = ExtractedContent(parser="pdfplumber")
    try:
        import pdfplumber

        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for i, page in enumerate(pdf.pages, start=1):
                text = page.extract_text() or ""
                content.pages.append(text)
                try:
                    for t_idx, table in enumerate(page.extract_tables() or []):
                        if not table:
                            continue
                        headers = [str(c or "") for c in table[0]]
                        rows = [[str(c or "") for c in row] for row in table[1:]]
                        content.tables.append(
                            {"page_number": i, "table_index": t_idx, "headers": headers, "rows": rows}
                        )
                except Exception:
                    pass
    except Exception as exc:
        content.status = "failed"
        content.capability_notes = f"PDF parsing failed: {exc}"
    content.text = "\n\n".join(content.pages)
    if not content.text.strip():
        content.status = "partially_supported"
        content.capability_notes = (
            "No embedded text found. This appears to be a scanned drawing or image PDF; "
            "OCR requires TESSERACT_CMD to be configured."
        )
    return content


def _extract_docx(data: bytes) -> ExtractedContent:
    content = ExtractedContent(parser="python-docx")
    try:
        import docx

        doc = docx.Document(io.BytesIO(data))
        paras = [p.text for p in doc.paragraphs]
        for table in doc.tables:
            headers = [c.text for c in table.rows[0].cells] if table.rows else []
            rows = [[c.text for c in row.cells] for row in table.rows[1:]]
            content.tables.append({"page_number": None, "table_index": len(content.tables), "headers": headers, "rows": rows})
        content.text = "\n".join(paras)
        content.pages = [content.text]
    except Exception as exc:
        content.status = "failed"
        content.capability_notes = f"DOCX parsing failed: {exc}"
    return content


def _extract_xlsx(data: bytes) -> ExtractedContent:
    content = ExtractedContent(parser="openpyxl")
    try:
        import openpyxl

        wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
        lines: list[str] = []
        for ws in wb.worksheets:
            lines.append(f"# Sheet: {ws.title}")
            for row in ws.iter_rows(values_only=True):
                if row is None:
                    continue
                values = ["" if v is None else str(v) for v in row]
                if not any(v.strip() for v in values):
                    continue
                lines.append(" | ".join(values).strip())
                content.tables.append(
                    {
                        "page_number": None,
                        "table_index": len(content.tables),
                        "headers": [f"col_{i + 1}" for i in range(len(values))],
                        "rows": [values],
                        "sheet": ws.title,
                    }
                )
        content.text = "\n".join(lines)
        content.pages = [content.text]
    except Exception as exc:
        content.status = "failed"
        content.capability_notes = f"XLSX parsing failed: {exc}"
    return content


def _extract_csv(data: bytes) -> ExtractedContent:
    content = ExtractedContent(parser="csv")
    try:
        text = data.decode("utf-8", errors="replace")
        reader = csv.reader(io.StringIO(text))
        rows = list(reader)
        headers = rows[0] if rows else []
        content.tables.append({"page_number": None, "table_index": 0, "headers": headers, "rows": rows[1:]})
        content.text = text
        content.pages = [text]
    except Exception as exc:
        content.status = "failed"
        content.capability_notes = f"CSV parsing failed: {exc}"
    return content


def _extract_plain(data: bytes) -> ExtractedContent:
    content = ExtractedContent(parser="text")
    text = data.decode("utf-8", errors="replace")
    content.text = text
    content.pages = [text]
    return content


def _extract_image(data: bytes, mime: str) -> ExtractedContent:
    content = ExtractedContent(parser="pillow", status="partially_supported")
    try:
        from PIL import Image

        img = Image.open(io.BytesIO(data))
        content.capability_notes = (
            f"Image preserved ({img.width}x{img.height} {img.mode}). Visual analysis limited to "
            "metadata; text extraction requires OCR (TESSERACT_CMD)."
        )
        content.text = ""
    except Exception as exc:
        content.status = "failed"
        content.capability_notes = f"Image parsing failed: {exc}"
    return content


def extract_content(data: bytes, mime_type: str, filename: str) -> ExtractedContent:
    suffix = Path(filename).suffix.lower()
    if suffix in PRESERVED_ONLY:
        return ExtractedContent(
            status="unsupported",
            parser="preserve_only",
            capability_notes=(
                f"Format {suffix} is preserved and version-tracked but not semantically parsed. "
                "DWGs/IFC require a dedicated conversion pipeline that is not enabled in this deployment."
            ),
        )
    if mime_type == "application/pdf" or suffix == ".pdf":
        return _extract_pdf(data)
    if suffix == ".docx":
        return _extract_docx(data)
    if suffix in {".xlsx", ".xlsm"}:
        return _extract_xlsx(data)
    if suffix == ".csv" or mime_type == "text/csv":
        return _extract_csv(data)
    if mime_type in SUPPORTED_IMAGE or suffix in {".png", ".jpg", ".jpeg", ".tiff", ".webp"}:
        return _extract_image(data, mime_type)
    if mime_type.startswith("text/"):
        return _extract_plain(data)
    return ExtractedContent(
        status="unsupported",
        parser="none",
        capability_notes=f"No parser available for {mime_type or suffix}.",
    )


def extract_entities(text: str, page_number: int | None = None) -> list[dict]:
    found: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for name, pattern in _COMPILED:
        for match in pattern.finditer(text or ""):
            value = match.group(0).strip()
            key = (name, value.lower())
            if key in seen:
                continue
            seen.add(key)
            confidence = 0.6
            if name in {"drawing_no", "boq_ref", "clause_ref", "wir_ref", "mir_ref"}:
                confidence = 0.75
            found.append(
                {"entity_type": name, "value": value, "normalized_value": value.lower(), "page_number": page_number, "confidence": confidence}
            )
    return found


def classify_text(text: str, filename: str) -> str:
    haystack = f"{filename}\n{text[:20000]}".lower()
    rules = [
        ("boq", ["bill of quantities", "boq", "item no", "quantity", "rate"]),
        ("drawing", ["drawing", "dwg", "scale 1:", "revision", "detail"]),
        ("wir", ["work inspection request", "wir"]),
        ("mir", ["material inspection request", "mir", "material submittal"]),
        ("variation", ["variation order", "variation", "vo no", "change order"]),
        ("claim", ["claim", "extension of time", "eot", "notice of delay"]),
        ("payment", ["payment certificate", "interim payment", "ipc", "valuation"]),
        ("contract", ["conditions of contract", "agreement", "fidic", "clause"]),
        ("specification", ["specification", "section 0", "technical specification"]),
        ("correspondence", ["letter", "memo", "correspondence"]),
    ]
    for category, keywords in rules:
        hits = sum(1 for kw in keywords if kw in haystack)
        if hits >= 2 or (hits >= 1 and len(haystack) < 4000 and keywords[0] in haystack):
            return category
    if filename.lower().endswith((".dwg", ".dxf", ".ifc", ".step", ".stp")):
        return "drawing"
    return "other"
