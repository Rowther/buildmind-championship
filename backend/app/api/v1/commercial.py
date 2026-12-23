from __future__ import annotations

import csv
import io
import uuid
from decimal import Decimal, InvalidOperation

from fastapi import APIRouter, File, UploadFile
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require
from app.core.errors import ConflictError, NotFoundError, ValidationAppError
from app.core.permissions import Cap
from app.db.base import utcnow
from app.models import (
    AdjustmentStatus,
    ApprovalRequestType,
    BoqAdjustment,
    BoqItem,
    Drawing,
    DrawingComparison,
    PaymentCertificate,
    PaymentStatus,
    Project,
    ProjectEventKind,
    ReviewStatus,
    User,
    Variation,
    VariationItem,
    VariationStatus,
)
from app.services import approvals as approvals_service
from app.services import events as events_service
from app.services import payments as payments_service
from app.services.storage import get_store

router = APIRouter(tags=["commercial"])


@router.get("/boq")
def list_boq(ctx: dict = require(Cap.BOQ_VIEW), q: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    stmt = select(BoqItem).where(BoqItem.project_id == project.id, BoqItem.is_active.is_(True))
    if q:
        stmt = stmt.where((BoqItem.item_code.ilike(f"%{q}%")) | (BoqItem.description.ilike(f"%{q}%")))
    rows = db.execute(stmt.order_by(BoqItem.item_code)).scalars()
    items = []
    for item in rows:
        revised, delta = payments_service.revised_quantity(db, item)
        pending = payments_service.proposed_adjustments(db, item)
        items.append(
            {
                "id": str(item.id),
                "item_code": item.item_code,
                "description": item.description,
                "unit": item.unit,
                "original_quantity": str(item.original_quantity),
                "rate": str(item.rate),
                "original_amount": str(payments_service.q2(item.original_quantity * item.rate)),
                "revised_quantity": str(revised),
                "approved_delta": str(delta),
                "revised_amount": str(payments_service.q2(revised * item.rate)),
                "pending_adjustments": len(pending),
                "category": item.category,
                "discipline": item.discipline,
                "revision": item.revision,
            }
        )
    total_original = sum((Decimal(i["original_amount"]) for i in items), Decimal("0"))
    total_revised = sum((Decimal(i["revised_amount"]) for i in items), Decimal("0"))
    return {"items": items, "totals": {"original_amount": str(total_original), "revised_amount": str(total_revised), "count": len(items)}}


@router.post("/boq")
def create_boq_item(payload: dict, ctx: dict = require(Cap.BOQ_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    required = ["item_code", "description", "unit", "original_quantity", "rate"]
    if any(k not in payload for k in required):
        raise ValidationAppError(f"Missing fields: {required}")
    code = str(payload["item_code"]).strip().upper()
    if db.execute(select(BoqItem).where(BoqItem.project_id == project.id, BoqItem.item_code == code)).scalar_one_or_none():
        raise ConflictError("BOQ item code already exists in this project")
    item = BoqItem(
        project_id=project.id,
        item_code=code,
        description=str(payload["description"]),
        unit=str(payload["unit"]),
        original_quantity=Decimal(str(payload["original_quantity"])),
        rate=Decimal(str(payload["rate"])),
        category=payload.get("category"),
        discipline=payload.get("discipline"),
        created_by=user.id,
    )
    db.add(item)
    db.flush()
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.BOQ_CREATED.value,
        summary=f"BOQ item created: {item.item_code}",
        actor_user_id=user.id,
        record_type="boq_item",
        record_id=str(item.id),
        new_version=str(item.original_quantity),
    )
    db.commit()
    db.refresh(item)
    return {"id": str(item.id), "item_code": item.item_code}


@router.post("/boq/{item_id}/adjustments")
def propose_adjustment(item_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.BOQ_ADJUST)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    item = db.get(BoqItem, item_id)
    if item is None or item.project_id != project.id:
        raise NotFoundError("BOQ item not found")
    quantity_delta = Decimal(str(payload.get("quantity_delta", "0")))
    reason = str(payload.get("reason", "")).strip()
    if not reason:
        raise ValidationAppError("A reason is required for BOQ adjustments")
    adjustment = BoqAdjustment(
        project_id=project.id,
        boq_item_id=item.id,
        variation_id=uuid.UUID(str(payload["variation_id"])) if payload.get("variation_id") else None,
        quantity_delta=quantity_delta,
        rate_override=Decimal(str(payload["rate_override"])) if payload.get("rate_override") else None,
        reason=reason,
        status=AdjustmentStatus.PROPOSED,
        requested_by=user.id,
    )
    db.add(adjustment)
    db.flush()
    approval = None
    if Cap.APPROVALS_REQUEST in ctx["capabilities"]:
        adjustment.status = AdjustmentStatus.SUBMITTED
        approval = approvals_service.create_request(
            db,
            project=project,
            request_type=ApprovalRequestType.BOQ_ADJUSTMENT,
            title=f"BOQ adjustment {item.item_code} ({quantity_delta} {item.unit})",
            description=reason,
            requester=user,
            source_record_type="boq_adjustment",
            source_record_id=adjustment.id,
            previous_values={"original_quantity": str(item.original_quantity), "rate": str(item.rate)},
            proposed_values={"quantity_delta": str(quantity_delta), "reason": reason},
        )
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.BOQ_ADJUSTMENT_PROPOSED.value,
        summary=f"BOQ adjustment proposed for {item.item_code}: {quantity_delta} {item.unit}",
        actor_user_id=user.id,
        record_type="boq_adjustment",
        record_id=str(adjustment.id),
        prev_version=str(item.original_quantity),
        evidence=[],
    )
    db.commit()
    return {"adjustment_id": str(adjustment.id), "approval_request_id": str(approval.id) if approval else None, "status": adjustment.status.value}


@router.post("/boq/import")
def import_boq(ctx: dict = require(Cap.BOQ_CREATE), file: UploadFile = File(...)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]

    filename = (file.filename or "").lower()
    data = file.file.read()
    if not data:
        raise ValidationAppError("Empty file")

    rows: list[dict[str, str]] = []
    if filename.endswith(".csv"):
        text = data.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        for raw in reader:
            rows.append({(k or "").strip().lower(): ("" if v is None else str(v).strip()) for k, v in raw.items()})
    elif filename.endswith((".xlsx", ".xlsm")):
        import openpyxl

        wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
        ws = wb.active
        iter_rows = ws.iter_rows(values_only=True)
        header_row = next(iter_rows, None)
        if not header_row:
            raise ValidationAppError("Spreadsheet is empty")
        headers = [str(h or "").strip().lower() for h in header_row]
        for vals in iter_rows:
            if not vals or not any(v is not None and str(v).strip() for v in vals):
                continue
            rows.append({headers[i]: ("" if i >= len(vals) or vals[i] is None else str(vals[i]).strip()) for i in range(len(headers))})
    else:
        raise ValidationAppError("Upload a .csv or .xlsx file")

    def _pick(row: dict[str, str], keys: tuple[str, ...]) -> str:
        for k in keys:
            if k in row and row[k] != "":
                return row[k]
        for rk, rv in row.items():
            norm = rk.replace("_", " ").replace("-", " ")
            if norm in keys and rv != "":
                return rv
        return ""

    existing_codes = {
        c.upper()
        for c in db.execute(select(BoqItem.item_code).where(BoqItem.project_id == project.id)).scalars()
    }
    created = 0
    skipped = 0
    errors: list[dict] = []

    for idx, row in enumerate(rows, start=2):
        code = _pick(row, ("item_code", "item code", "code", "item no", "ref", "boq code")).upper()
        desc = _pick(row, ("description", "desc", "item description", "work description"))
        unit = _pick(row, ("unit", "uom", "units"))
        qty_raw = _pick(row, ("original_quantity", "original quantity", "quantity", "qty", "contract qty")).replace(",", "")
        rate_raw = _pick(row, ("rate", "unit rate", "unit_rate", "price")).replace(",", "")
        if not code and not desc:
            continue
        if not (code and desc and unit and qty_raw and rate_raw):
            errors.append({"row": idx, "code": code or None, "error": "Missing required column (item_code, description, unit, quantity, rate)"})
            continue
        if code in existing_codes:
            skipped += 1
            continue
        try:
            qty = Decimal(qty_raw)
            rate = Decimal(rate_raw)
        except InvalidOperation:
            errors.append({"row": idx, "code": code, "error": f"Invalid number (qty='{qty_raw}', rate='{rate_raw}')"})
            continue
        db.add(
            BoqItem(
                project_id=project.id,
                item_code=code[:80],
                description=desc[:2000],
                unit=unit[:40],
                original_quantity=qty,
                rate=rate,
                category=_pick(row, ("category", "group", "section"))[:120] or None,
                discipline=_pick(row, ("discipline", "trade"))[:120] or None,
                created_by=user.id,
            )
        )
        existing_codes.add(code)
        created += 1

    if created > 0:
        events_service.record_event(
            db,
            project_id=project.id,
            event_type=ProjectEventKind.BOQ_CREATED.value,
            summary=f"BOQ bulk import: {created} item(s) added, {skipped} skipped",
            actor_user_id=user.id,
            record_type="boq_import",
            record_id=str(project.id),
            metadata={"created": created, "skipped": skipped, "errors": len(errors)},
        )
    db.commit()
    return {"created": created, "skipped": skipped, "errors": errors[:50]}


@router.get("/boq/export")
def export_boq(ctx: dict = require(Cap.BOQ_VIEW), format: str = "xlsx") -> Response:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = db.execute(select(BoqItem).where(BoqItem.project_id == project.id, BoqItem.is_active.is_(True)).order_by(BoqItem.item_code)).scalars()
    headers = ["Item Code", "Description", "Unit", "Discipline", "Category", "Original Qty", "Approved Delta", "Revised Qty", "Rate", "Original Amount", "Revised Amount"]
    records = []
    tot_orig = Decimal("0")
    tot_rev = Decimal("0")
    for item in rows:
        revised, delta = payments_service.revised_quantity(db, item)
        orig_amt = payments_service.q2(item.original_quantity * item.rate)
        rev_amt = payments_service.q2(revised * item.rate)
        tot_orig += orig_amt
        tot_rev += rev_amt
        records.append([
            item.item_code,
            item.description,
            item.unit,
            item.discipline or "",
            item.category or "",
            float(item.original_quantity),
            float(delta),
            float(revised),
            float(item.rate),
            float(orig_amt),
            float(rev_amt),
        ])
    safe_code = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in project.code)
    if format.lower() == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(headers)
        writer.writerows(records)
        writer.writerow(["TOTAL", "", "", "", "", "", "", "", "", str(tot_orig), str(tot_rev)])
        return Response(
            content=buf.getvalue().encode("utf-8-sig"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{safe_code}_BOQ.csv"'},
        )
    import openpyxl

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "BOQ"
    ws.append([f"{project.name} ({project.code}) — Bill of Quantities ({project.currency})"])
    ws.append([])
    ws.append(headers)
    for rec in records:
        ws.append(rec)
    ws.append(["TOTAL", "", "", "", "", "", "", "", "", float(tot_orig), float(tot_rev)])
    out = io.BytesIO()
    wb.save(out)
    return Response(
        content=out.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_code}_BOQ.xlsx"'},
    )


@router.get("/boq/{item_id}")
def get_boq_item(item_id: uuid.UUID, ctx: dict = require(Cap.BOQ_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    item = db.get(BoqItem, item_id)
    if item is None or item.project_id != project.id:
        raise NotFoundError("BOQ item not found")
    from app.models import Mir, Wir, Claim, PaymentLine, RecordLink, EvidenceRef

    adjustments = db.execute(select(BoqAdjustment).where(BoqAdjustment.boq_item_id == item.id)).scalars()
    wirs = db.execute(select(Wir).where(Wir.boq_item_id == item.id, Wir.project_id == project.id)).scalars()
    mirs = db.execute(select(Mir).where(Mir.boq_item_id == item.id, Mir.project_id == project.id)).scalars()
    variations = db.execute(
        select(Variation).join(VariationItem, VariationItem.variation_id == Variation.id).where(
            VariationItem.boq_item_id == item.id, Variation.project_id == project.id
        )
    ).scalars()
    payments = db.execute(
        select(PaymentLine).join(PaymentCertificate, PaymentCertificate.id == PaymentLine.certificate_id).where(
            PaymentLine.boq_item_id == item.id, PaymentLine.project_id == project.id
        )
    ).scalars()
    links = db.execute(
        select(RecordLink).where(
            RecordLink.project_id == project.id,
            ((RecordLink.source_type == "boq_item") & (RecordLink.source_id == str(item.id)))
            | ((RecordLink.target_type == "boq_item") & (RecordLink.target_id == str(item.id)))
        )
    ).scalars()
    evidence = db.execute(
        select(EvidenceRef).where(EvidenceRef.project_id == project.id, EvidenceRef.source_type == "boq_item", EvidenceRef.source_id == str(item.id))
    ).scalars()
    revised, delta = payments_service.revised_quantity(db, item)
    supported = payments_service.wir_supported_quantity(db, project.id, item.id)
    return {
        "item": {
            "id": str(item.id),
            "item_code": item.item_code,
            "description": item.description,
            "unit": item.unit,
            "original_quantity": str(item.original_quantity),
            "rate": str(item.rate),
            "revised_quantity": str(revised),
            "approved_delta": str(delta),
            "wir_supported_quantity": str(supported),
            "category": item.category,
            "discipline": item.discipline,
            "source_document_id": str(item.source_document_id) if item.source_document_id else None,
        },
        "adjustments": [
            {
                "id": str(a.id),
                "quantity_delta": str(a.quantity_delta),
                "reason": a.reason,
                "status": a.status.value,
                "variation_id": str(a.variation_id) if a.variation_id else None,
                "created_at": a.created_at.isoformat(),
            }
            for a in adjustments
        ],
        "wirs": [{"id": str(w.id), "wir_number": w.wir_number, "status": w.status.value, "approved_quantity": str(w.approved_quantity)} for w in wirs],
        "mirs": [{"id": str(m.id), "mir_number": m.mir_number, "material_name": m.material_name, "status": m.status.value} for m in mirs],
        "variations": [{"id": str(v.id), "variation_number": v.variation_number, "title": v.title, "status": v.status.value} for v in variations],
        "payment_lines": [
            {
                "certificate_id": str(p.certificate_id),
                "eligible_quantity": str(p.eligible_quantity),
                "amount": str(p.amount),
                "flags": p.flags,
            }
            for p in payments
        ],
        "links": [{"relation_type": l.relation_type, "source_type": l.source_type, "target_type": l.target_type} for l in links],
        "evidence": [{"document_id": str(e.document_id) if e.document_id else None, "quote": e.quote, "page_number": e.page_number} for e in evidence],
    }


@router.get("/drawings")
def list_drawings(ctx: dict = require(Cap.DRAWINGS_VIEW), q: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    stmt = select(Drawing).where(Drawing.project_id == project.id)
    if q:
        stmt = stmt.where((Drawing.drawing_number.ilike(f"%{q}%")) | (Drawing.title.ilike(f"%{q}%")))
    rows = db.execute(stmt.order_by(Drawing.drawing_number, Drawing.revision)).scalars()
    return {
        "drawings": [
            {
                "id": str(d.id),
                "drawing_number": d.drawing_number,
                "title": d.title,
                "discipline": d.discipline,
                "revision": d.revision,
                "issue_date": d.issue_date.isoformat() if d.issue_date else None,
                "approval_status": d.approval_status.value,
                "superseded_by_id": str(d.superseded_by_id) if d.superseded_by_id else None,
                "source_document_id": str(d.source_document_id) if d.source_document_id else None,
            }
            for d in rows
        ]
    }


@router.post("/drawings")
def create_drawing(payload: dict, ctx: dict = require(Cap.DRAWINGS_UPLOAD)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    if not payload.get("drawing_number") or not payload.get("revision"):
        raise ValidationAppError("drawing_number and revision are required")
    drawing = Drawing(
        project_id=project.id,
        drawing_number=str(payload["drawing_number"]).strip().upper(),
        title=str(payload.get("title", "")),
        discipline=payload.get("discipline"),
        revision=str(payload["revision"]).strip().upper(),
        issue_date=payload.get("issue_date"),
        approval_status=ReviewStatus(payload.get("approval_status", "submitted")),
        source_document_id=uuid.UUID(str(payload["source_document_id"])) if payload.get("source_document_id") else None,
        created_by=user.id,
    )
    if db.execute(
        select(Drawing).where(
            Drawing.project_id == project.id, Drawing.drawing_number == drawing.drawing_number, Drawing.revision == drawing.revision
        )
    ).scalar_one_or_none():
        raise ConflictError("This drawing revision already exists")
    db.add(drawing)
    db.flush()
    previous = db.execute(
        select(Drawing).where(
            Drawing.project_id == project.id,
            Drawing.drawing_number == drawing.drawing_number,
            Drawing.id != drawing.id,
        ).order_by(Drawing.created_at.desc())
    ).scalars().first()
    if previous is not None:
        previous.superseded_by_id = drawing.id
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.DRAWING_UPLOADED.value,
        summary=f"Drawing {drawing.drawing_number} rev {drawing.revision} registered",
        actor_user_id=user.id,
        document_id=drawing.source_document_id,
        document_revision=drawing.revision,
        record_type="drawing",
        record_id=str(drawing.id),
        prev_version=previous.revision if previous else None,
        new_version=drawing.revision,
        discipline=drawing.discipline,
    )
    db.commit()
    db.refresh(drawing)
    return {"id": str(drawing.id), "drawing_number": drawing.drawing_number, "revision": drawing.revision, "previous_id": str(previous.id) if previous else None}


@router.post("/drawings/compare")
def compare_drawings(payload: dict, ctx: dict = require(Cap.DRAWINGS_COMPARE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    base = db.get(Drawing, uuid.UUID(str(payload.get("base_drawing_id"))))
    target = db.get(Drawing, uuid.UUID(str(payload.get("target_drawing_id"))))
    if base is None or target is None or base.project_id != project.id or target.project_id != project.id:
        raise NotFoundError("Drawings not found in this project")
    base_text = _document_text(db, base.source_document_id)
    target_text = _document_text(db, target.source_document_id)
    import difflib

    base_lines = [ln.strip() for ln in (base_text or "").splitlines() if ln.strip()]
    target_lines = [ln.strip() for ln in (target_text or "").splitlines() if ln.strip()]
    diff = list(difflib.unified_diff(base_lines, target_lines, lineterm="", n=1))
    changed = [ln[1:].strip() for ln in diff if ln.startswith(("+", "-")) and len(ln) > 1][:200]
    added = [ln for ln in changed if ln in target_lines and ln not in base_lines]
    removed = [ln for ln in changed if ln in base_lines and ln not in target_lines]

    from app.services.extraction import extract_entities

    entities_before = {e["value"].lower() for ln in base_lines for e in extract_entities(ln)}
    entities_after = {e["value"].lower() for ln in target_lines for e in extract_entities(ln)}
    changed_identifiers = sorted((entities_after - entities_before) | (entities_before - entities_after))

    from app.models import BoqItem

    affected_boq = []
    for item in db.execute(select(BoqItem).where(BoqItem.project_id == project.id)).scalars():
        if item.item_code.lower() in {c.lower() for c in changed_identifiers}:
            affected_boq.append(str(item.id))

    method = "text_diff" if base_text is not None and target_text is not None else "metadata_only"
    limitations = []
    if base_text is None or target_text is None:
        limitations.append(
            "Source files are not text-parseable (for example DWG/IFC). Only metadata-level comparison was performed."
        )
    if method == "text_diff":
        limitations.append("Text-level comparison cannot detect purely graphical changes in drawings without OCR/vector parsing.")

    comparison = DrawingComparison(
        project_id=project.id,
        base_drawing_id=base.id,
        target_drawing_id=target.id,
        method=method,
        changed_regions=[{"kind": "text_line", "content": c[:300]} for c in changed[:100]],
        affected_boq=affected_boq,
        quantity_impact={"determined": False, "note": "Quantity impact requires QS review; no automatic quantity conversion is applied."},
        confidence=0.35 if method == "text_diff" else 0.15,
        limitations=" ".join(limitations),
        report={"added": added[:100], "removed": removed[:100], "changed_identifiers": changed_identifiers[:50], "changed_line_count": len(changed)},
        review_status=ReviewStatus.DRAFT,
        created_by=user.id,
    )
    db.add(comparison)
    db.flush()
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.DRAWING_COMPARED.value,
        summary=f"Drawing comparison {base.drawing_number} rev {base.revision} → {target.drawing_number} rev {target.revision}",
        actor_user_id=user.id,
        record_type="drawing_comparison",
        record_id=str(comparison.id),
        prev_version=base.revision,
        new_version=target.revision,
        discipline=base.discipline,
        metadata={"method": method, "changed_lines": len(changed)},
    )
    db.commit()
    db.refresh(comparison)
    return {
        "comparison": {
            "id": str(comparison.id),
            "method": comparison.method,
            "changed_count": len(comparison.changed_regions),
            "affected_boq": comparison.affected_boq,
            "quantity_impact": comparison.quantity_impact,
            "cost_impact": str(comparison.cost_impact) if comparison.cost_impact else None,
            "confidence": float(comparison.confidence),
            "limitations": comparison.limitations,
            "report": comparison.report,
            "review_status": comparison.review_status.value,
        },
        "requires_human_review": True,
    }


def _document_text(db: Session, document_id) -> str | None:
    if document_id is None:
        return None
    from app.models import DocumentPage

    pages = db.execute(select(DocumentPage).where(DocumentPage.document_id == document_id).order_by(DocumentPage.page_number)).scalars()
    text = "\n".join(p.text for p in pages)
    return text if text.strip() else None


@router.post("/drawings/{drawing_id}/approve")
def approve_drawing(drawing_id: uuid.UUID, ctx: dict = require(Cap.DRAWINGS_APPROVE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    drawing = db.get(Drawing, drawing_id)
    if drawing is None or drawing.project_id != project.id:
        raise NotFoundError("Drawing not found")
    drawing.approval_status = ReviewStatus.APPROVED
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.DRAWING_REVISION_APPROVED.value,
        summary=f"Drawing {drawing.drawing_number} rev {drawing.revision} approved",
        actor_user_id=ctx["user"].id,
        record_type="drawing",
        record_id=str(drawing.id),
        approval_status="approved",
        new_version=drawing.revision,
    )
    db.commit()
    return {"id": str(drawing.id), "approval_status": drawing.approval_status.value}


@router.get("/drawings/comparisons")
def list_comparisons(ctx: dict = require(Cap.DRAWINGS_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = db.execute(
        select(DrawingComparison).where(DrawingComparison.project_id == project.id).order_by(DrawingComparison.created_at.desc())
    ).scalars()
    return {
        "comparisons": [
            {
                "id": str(c.id),
                "base_drawing_id": str(c.base_drawing_id),
                "target_drawing_id": str(c.target_drawing_id),
                "method": c.method,
                "changed_count": len(c.changed_regions),
                "affected_boq": c.affected_boq,
                "confidence": float(c.confidence),
                "limitations": c.limitations,
                "review_status": c.review_status.value,
                "created_at": c.created_at.isoformat(),
            }
            for c in rows
        ]
    }


@router.post("/variations")
def create_variation(payload: dict, ctx: dict = require(Cap.VARIATIONS_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    if not payload.get("title"):
        raise ValidationAppError("title is required")
    count = db.execute(select(Variation).where(Variation.project_id == project.id)).scalars().all()
    number = str(payload.get("variation_number") or f"VO-{len(count) + 1:03d}")
    variation = Variation(
        project_id=project.id,
        variation_number=number,
        title=str(payload["title"]),
        description=str(payload.get("description", "")),
        instruction_ref=payload.get("instruction_ref"),
        status=VariationStatus(payload.get("status", "potential")),
        proposed_cost=Decimal(str(payload.get("proposed_cost", "0"))),
        proposed_days=int(payload.get("proposed_days", 0)),
        notice_date=payload.get("notice_date"),
        requested_by=user.id,
    )
    db.add(variation)
    db.flush()
    for item in payload.get("items", []) or []:
        db.add(
            VariationItem(
                variation_id=variation.id,
                project_id=project.id,
                boq_item_id=uuid.UUID(str(item["boq_item_id"])) if item.get("boq_item_id") else None,
                description=str(item.get("description", "")),
                quantity_delta=Decimal(str(item.get("quantity_delta", "0"))),
                rate=Decimal(str(item.get("rate", "0"))),
                cost_impact=Decimal(str(item.get("cost_impact", "0"))),
            )
        )
    approval = None
    if Cap.APPROVALS_REQUEST in ctx["capabilities"] and variation.status == VariationStatus.SUBMITTED:
        approval = approvals_service.create_request(
            db,
            project=project,
            request_type=ApprovalRequestType.VARIATION,
            title=f"Variation {variation.variation_number}: {variation.title}",
            description=variation.description,
            requester=user,
            source_record_type="variation",
            source_record_id=variation.id,
            previous_values={},
            proposed_values={"proposed_cost": str(variation.proposed_cost), "proposed_days": variation.proposed_days},
        )
        variation.approval_request_id = approval.id
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.VARIATION_PROPOSED.value,
        summary=f"Variation {variation.variation_number} created: {variation.title}",
        actor_user_id=user.id,
        record_type="variation",
        record_id=str(variation.id),
        approval_status=variation.status.value,
    )
    db.commit()
    db.refresh(variation)
    return {"id": str(variation.id), "variation_number": variation.variation_number, "approval_request_id": str(approval.id) if approval else None}


@router.get("/variations")
def list_variations(ctx: dict = require(Cap.VARIATIONS_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = db.execute(select(Variation).where(Variation.project_id == project.id).order_by(Variation.created_at.desc())).scalars()
    totals = {"potential": "0", "submitted": "0", "approved": "0"}
    out = []
    for v in rows:
        key = v.status.value
        totals[key] = str(Decimal(totals.get(key, "0")) + (v.approved_cost if key in {"approved", "implemented"} and v.approved_cost else v.proposed_cost))
        if key in {"draft", "submitted", "under_review", "potential"}:
            totals["potential"] = str(Decimal(totals["potential"]) + v.proposed_cost)
        out.append(
            {
                "id": str(v.id),
                "variation_number": v.variation_number,
                "title": v.title,
                "status": v.status.value,
                "proposed_cost": str(v.proposed_cost),
                "approved_cost": str(v.approved_cost),
                "proposed_days": v.proposed_days,
                "approved_days": v.approved_days,
                "instruction_ref": v.instruction_ref,
                "notice_date": v.notice_date.isoformat() if v.notice_date else None,
                "approval_request_id": str(v.approval_request_id) if v.approval_request_id else None,
            }
        )
    return {"variations": out, "totals": totals}


@router.post("/variations/{variation_id}/implement")
def implement_variation(variation_id: uuid.UUID, ctx: dict = require(Cap.VARIATIONS_APPROVE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    variation = db.get(Variation, variation_id)
    if variation is None or variation.project_id != project.id:
        raise NotFoundError("Variation not found")
    if variation.status != VariationStatus.APPROVED:
        raise ValidationAppError("Only approved variations can be implemented")
    applied = []
    for item in db.execute(select(VariationItem).where(VariationItem.variation_id == variation.id)).scalars():
        if item.boq_item_id is None:
            continue
        adjustment = BoqAdjustment(
            project_id=project.id,
            boq_item_id=item.boq_item_id,
            variation_id=variation.id,
            quantity_delta=item.quantity_delta,
            reason=f"Implemented variation {variation.variation_number}",
            status=AdjustmentStatus.IMPLEMENTED,
            requested_by=variation.requested_by,
            approved_by=ctx["user"].id,
        )
        db.add(adjustment)
        applied.append(str(adjustment.id))
    variation.status = VariationStatus.IMPLEMENTED
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.VARIATION_IMPLEMENTED.value,
        summary=f"Variation {variation.variation_number} implemented into BOQ",
        actor_user_id=ctx["user"].id,
        record_type="variation",
        record_id=str(variation.id),
        approval_status="implemented",
        metadata={"adjustments": applied},
    )
    db.commit()
    return {"ok": True, "adjustments_created": applied}


@router.post("/payments/compute")
def compute_payment(payload: dict, ctx: dict = require(Cap.PAYMENTS_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    claimed: dict[uuid.UUID, Decimal] = {}
    for entry in payload.get("claimed", []) or []:
        try:
            claimed[uuid.UUID(str(entry["boq_item_id"]))] = Decimal(str(entry.get("quantity", "0")))
        except Exception:
            continue
    if not claimed:
        raise ValidationAppError("At least one claimed line is required")
    settings = project.settings or {}
    require_wir = bool(settings.get("certification", {}).get("require_wir_evidence", True))
    result = payments_service.compute_certificate(
        db,
        project_id=project.id,
        claimed_by_item=claimed,
        retention_percent=Decimal(str(payload.get("retention_percent", project.retention_percent))),
        vat_percent=Decimal(str(payload.get("vat_percent", project.vat_percent))),
        advance_recovery=Decimal(str(payload.get("advance_recovery", "0"))),
        other_deductions=Decimal(str(payload.get("other_deductions", "0"))),
        require_wir=require_wir,
    )
    return result


@router.post("/payments")
def create_certificate(payload: dict, ctx: dict = require(Cap.PAYMENTS_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    number = str(payload.get("certificate_number") or "")
    if not number:
        count = db.execute(select(PaymentCertificate).where(PaymentCertificate.project_id == project.id)).scalars().all()
        number = f"IPC-{len(count) + 1:03d}"
    certificate = PaymentCertificate(
        project_id=project.id,
        certificate_number=number,
        period_start=payload.get("period_start"),
        period_end=payload.get("period_end"),
        status=PaymentStatus.DRAFT,
        created_by=user.id,
    )
    db.add(certificate)
    db.flush()
    claimed = {}
    for entry in payload.get("claimed", []) or []:
        try:
            claimed[uuid.UUID(str(entry["boq_item_id"]))] = Decimal(str(entry.get("quantity", "0")))
        except Exception:
            continue
    settings = project.settings or {}
    require_wir = bool(settings.get("certification", {}).get("require_wir_evidence", True))
    computation = payments_service.compute_certificate(
        db,
        project_id=project.id,
        claimed_by_item=claimed,
        retention_percent=certificate.retention_percent,
        vat_percent=certificate.vat_percent,
        advance_recovery=certificate.advance_recovery,
        other_deductions=certificate.other_deductions,
        require_wir=require_wir,
        exclude_certificate_id=certificate.id,
    )
    payments_service.persist_certificate(db, certificate=certificate, computation=computation)
    approval = None
    if Cap.APPROVALS_REQUEST in ctx["capabilities"]:
        certificate.status = PaymentStatus.SUBMITTED
        approval = approvals_service.create_request(
            db,
            project=project,
            request_type=ApprovalRequestType.PAYMENT_CERTIFICATE,
            title=f"Payment certificate {certificate.certificate_number} ({certificate.net_payable} {certificate.currency})",
            description=computation["formula"],
            requester=user,
            source_record_type="payment_certificate",
            source_record_id=certificate.id,
            previous_values={},
            proposed_values={"net_payable": str(certificate.net_payable), "gross_amount": str(certificate.gross_amount)},
            evidence=[],
        )
        certificate.approval_request_id = approval.id
    try:
        from app.services import agents as agents_service

        agents_service.enqueue_autonomous_mission(
            db,
            project_id=project.id,
            trigger="ipc_submitted",
            ref_id=str(certificate.id),
            actor_user_id=user.id,
            goal=(
                f"Payment certificate {certificate.certificate_number} was submitted (net {certificate.net_payable} {certificate.currency}, "
                f"{len(certificate.flags or [])} initial flag(s)). Reconcile it against approved WIRs, BOQ revisions, and contract rules. "
                "Spawn a temporary auditor or delegate to Payment Certificate Auditor if discrepancies exist, "
                "draft an itemized IPC counter-certification memo for human review, and create any needed follow-up task."
            ),
            metadata={"certificate_id": str(certificate.id), "certificate_number": certificate.certificate_number},
        )
    except Exception:
        pass
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.PAYMENT_CERTIFICATE_CREATED.value,
        summary=f"Payment certificate {certificate.certificate_number} created: net {certificate.net_payable}",
        actor_user_id=user.id,
        record_type="payment_certificate",
        record_id=str(certificate.id),
        approval_status=certificate.status.value,
        metadata={"flags": len(computation["flags"])},
    )
    db.commit()
    db.refresh(certificate)
    return {"id": str(certificate.id), "certificate_number": certificate.certificate_number, "net_payable": str(certificate.net_payable), "flags": computation["flags"], "approval_request_id": str(approval.id) if approval else None}


@router.get("/payments")
def list_certificates(ctx: dict = require(Cap.PAYMENTS_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = db.execute(select(PaymentCertificate).where(PaymentCertificate.project_id == project.id).order_by(PaymentCertificate.created_at.desc())).scalars()
    return {
        "certificates": [
            {
                "id": str(c.id),
                "certificate_number": c.certificate_number,
                "status": c.status.value,
                "period_start": c.period_start.isoformat() if c.period_start else None,
                "period_end": c.period_end.isoformat() if c.period_end else None,
                "gross_amount": str(c.gross_amount),
                "retention_amount": str(c.retention_amount),
                "vat_amount": str(c.vat_amount),
                "net_payable": str(c.net_payable),
                "flags": c.flags,
                "created_at": c.created_at.isoformat(),
            }
            for c in rows
        ]
    }


@router.get("/payments/{certificate_id}")
def get_certificate(certificate_id: uuid.UUID, ctx: dict = require(Cap.PAYMENTS_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    cert = db.get(PaymentCertificate, certificate_id)
    if cert is None or cert.project_id != project.id:
        raise NotFoundError("Certificate not found")
    from app.models import PaymentLine

    lines = db.execute(select(PaymentLine).where(PaymentLine.certificate_id == cert.id)).scalars()
    return {
        "certificate": {
            "id": str(cert.id),
            "certificate_number": cert.certificate_number,
            "status": cert.status.value,
            "gross_amount": str(cert.gross_amount),
            "retention_percent": str(cert.retention_percent),
            "retention_amount": str(cert.retention_amount),
            "advance_recovery": str(cert.advance_recovery),
            "other_deductions": str(cert.other_deductions),
            "vat_percent": str(cert.vat_percent),
            "vat_amount": str(cert.vat_amount),
            "net_payable": str(cert.net_payable),
            "computation": cert.computation,
            "flags": cert.flags,
        },
        "lines": [
            {
                "boq_item_id": str(l.boq_item_id) if l.boq_item_id else None,
                "description": l.description,
                "unit": l.unit,
                "original_quantity": str(l.original_quantity),
                "approved_variation_quantity": str(l.approved_variation_quantity),
                "revised_quantity": str(l.revised_quantity),
                "previous_quantity": str(l.previous_quantity),
                "claimed_quantity": str(l.claimed_quantity),
                "wir_supported_quantity": str(l.wir_supported_quantity),
                "eligible_quantity": str(l.eligible_quantity),
                "rate": str(l.rate),
                "amount": str(l.amount),
                "flags": l.flags,
                "variance_notes": l.variance_notes,
            }
            for l in lines
        ],
    }


@router.get("/payments/{certificate_id}/export")
def export_certificate(certificate_id: uuid.UUID, ctx: dict = require(Cap.PAYMENTS_VIEW), format: str = "xlsx") -> Response:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    cert = db.get(PaymentCertificate, certificate_id)
    if cert is None or cert.project_id != project.id:
        raise NotFoundError("Certificate not found")
    from app.models import PaymentLine

    lines = list(db.execute(select(PaymentLine).where(PaymentLine.certificate_id == cert.id)).scalars())
    headers = [
        "Description", "Unit", "Original Qty", "Variation Qty", "Revised Qty",
        "Previous Qty", "Claimed This Period", "WIR Supported", "Eligible Cumulative",
        "Rate", "Amount", "Flags",
    ]
    rows = [
        [
            l.description,
            l.unit,
            float(l.original_quantity),
            float(l.approved_variation_quantity),
            float(l.revised_quantity),
            float(l.previous_quantity),
            float(l.claimed_quantity),
            float(l.wir_supported_quantity),
            float(l.eligible_quantity),
            float(l.rate),
            float(l.amount),
            "; ".join(f.get("code", "") for f in (l.flags or [])),
        ]
        for l in lines
    ]
    safe_num = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in cert.certificate_number)
    if format.lower() == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Certificate", cert.certificate_number, "Project", f"{project.name} ({project.code})", "Status", cert.status.value])
        writer.writerow(["Currency", project.currency, "Gross", str(cert.gross_amount), "Retention", str(cert.retention_amount), "VAT", str(cert.vat_amount), "Net Payable", str(cert.net_payable)])
        writer.writerow([])
        writer.writerow(headers)
        writer.writerows(rows)
        return Response(
            content=buf.getvalue().encode("utf-8-sig"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{safe_num}.csv"'},
        )
    import openpyxl

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = safe_num[:31] or "IPC"
    ws.append(["Interim Payment Certificate", cert.certificate_number])
    ws.append(["Project", f"{project.name} ({project.code})"])
    ws.append(["Client", project.client_name or "", "Contractor", project.contractor_name or ""])
    ws.append(["Status", cert.status.value, "Currency", project.currency])
    ws.append(["Period Start", str(cert.period_start or ""), "Period End", str(cert.period_end or "")])
    ws.append([])
    ws.append(headers)
    for r in rows:
        ws.append(r)
    ws.append([])
    ws.append(["Gross Amount", float(cert.gross_amount)])
    ws.append([f"Retention ({cert.retention_percent}%)", float(cert.retention_amount)])
    ws.append(["Advance Recovery", float(cert.advance_recovery)])
    ws.append(["Other Deductions", float(cert.other_deductions)])
    ws.append([f"VAT ({cert.vat_percent}%)", float(cert.vat_amount)])
    ws.append(["Net Payable", float(cert.net_payable)])
    out = io.BytesIO()
    wb.save(out)
    return Response(
        content=out.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_num}.xlsx"'},
    )
