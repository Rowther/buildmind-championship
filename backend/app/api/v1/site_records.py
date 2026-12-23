from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require
from app.core.errors import NotFoundError, ValidationAppError
from app.core.permissions import Cap
from app.models import (
    ApprovalRequestType,
    Claim,
    ClaimEvent,
    ClaimStatus,
    ContractClause,
    Mir,
    MirLine,
    Project,
    ProjectEventKind,
    ReviewStatus,
    User,
    Wir,
    WirLine,
)
from app.services import approvals as approvals_service
from app.services import events as events_service

router = APIRouter(tags=["site-records"])


@router.get("/wir")
def list_wir(ctx: dict = require(Cap.WIR_VIEW), status: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    stmt = select(Wir).where(Wir.project_id == project.id)
    if status:
        stmt = stmt.where(Wir.status == ReviewStatus(status))
    rows = db.execute(stmt.order_by(Wir.created_at.desc())).scalars()
    return {
        "wirs": [
            {
                "id": str(w.id),
                "wir_number": w.wir_number,
                "activity": w.activity,
                "location": w.location,
                "unit": w.unit,
                "submitted_quantity": str(w.submitted_quantity),
                "inspected_quantity": str(w.inspected_quantity),
                "approved_quantity": str(w.approved_quantity),
                "status": w.status.value,
                "inspection_date": w.inspection_date.isoformat() if w.inspection_date else None,
                "boq_item_id": str(w.boq_item_id) if w.boq_item_id else None,
                "remarks": w.remarks,
            }
            for w in rows
        ]
    }


@router.post("/wir")
def create_wir(payload: dict, ctx: dict = require(Cap.WIR_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    if not payload.get("wir_number") or not payload.get("activity"):
        raise ValidationAppError("wir_number and activity are required")
    wir = Wir(
        project_id=project.id,
        wir_number=str(payload["wir_number"]).strip().upper(),
        activity=str(payload["activity"]),
        location=payload.get("location"),
        unit=payload.get("unit"),
        boq_item_id=uuid.UUID(str(payload["boq_item_id"])) if payload.get("boq_item_id") else None,
        submitted_quantity=Decimal(str(payload.get("submitted_quantity", "0"))),
        inspected_quantity=Decimal(str(payload.get("inspected_quantity", "0"))),
        approved_quantity=Decimal(str(payload.get("approved_quantity", "0"))),
        status=ReviewStatus(payload.get("status", "submitted")),
        inspection_date=payload.get("inspection_date"),
        inspector_user_id=user.id,
        remarks=str(payload.get("remarks", "")),
        evidence=payload.get("evidence", []) or [],
        created_by=user.id,
    )
    db.add(wir)
    db.flush()
    for line in payload.get("lines", []) or []:
        db.add(
            WirLine(
                wir_id=wir.id,
                project_id=project.id,
                description=str(line.get("description", "")),
                unit=line.get("unit"),
                submitted_quantity=Decimal(str(line.get("submitted_quantity", "0"))),
                inspected_quantity=Decimal(str(line.get("inspected_quantity", "0"))),
                approved_quantity=Decimal(str(line.get("approved_quantity", "0"))),
                remarks=str(line.get("remarks", "")),
            )
        )
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.WIR_CREATED.value,
        summary=f"WIR {wir.wir_number} created for {wir.activity}",
        actor_user_id=user.id,
        record_type="wir",
        record_id=str(wir.id),
        approval_status=wir.status.value,
        evidence=wir.evidence,
    )
    db.commit()
    db.refresh(wir)
    return {"id": str(wir.id), "wir_number": wir.wir_number, "status": wir.status.value}


@router.post("/wir/{wir_id}/review")
def review_wir(wir_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.WIR_REVIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    wir = db.get(Wir, wir_id)
    if wir is None or wir.project_id != project.id:
        raise NotFoundError("WIR not found")
    decision = str(payload.get("decision", ""))
    if decision not in {"approve", "reject", "changes_requested"}:
        raise ValidationAppError("decision must be approve, reject or changes_requested")
    if decision == "approve" and Cap.WIR_APPROVE not in ctx["capabilities"]:
        raise ValidationAppError("You cannot approve WIRs; review-only access")
    before = {"status": wir.status.value, "approved_quantity": str(wir.approved_quantity)}
    if decision == "approve":
        wir.status = ReviewStatus.APPROVED
        if payload.get("approved_quantity") is not None:
            wir.approved_quantity = Decimal(str(payload["approved_quantity"]))
        else:
            wir.approved_quantity = wir.inspected_quantity
        event = ProjectEventKind.WIR_APPROVED.value
    elif decision == "reject":
        wir.status = ReviewStatus.REJECTED
        event = ProjectEventKind.WIR_REJECTED.value
    else:
        wir.status = ReviewStatus.CHANGES_REQUESTED
        event = ProjectEventKind.WIR_CREATED.value
    wir.reviewer_user_id = user.id
    if payload.get("remarks"):
        wir.remarks = str(payload["remarks"])
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=event,
        summary=f"WIR {wir.wir_number} {wir.status.value}",
        actor_user_id=user.id,
        record_type="wir",
        record_id=str(wir.id),
        prev_version=before["status"],
        new_version=wir.status.value,
        approval_status=wir.status.value,
    )
    db.commit()
    return {"id": str(wir.id), "status": wir.status.value, "approved_quantity": str(wir.approved_quantity)}


@router.get("/mir")
def list_mir(ctx: dict = require(Cap.MIR_VIEW), status: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    stmt = select(Mir).where(Mir.project_id == project.id)
    if status:
        stmt = stmt.where(Mir.status == ReviewStatus(status))
    rows = db.execute(stmt.order_by(Mir.created_at.desc())).scalars()
    return {
        "mirs": [
            {
                "id": str(m.id),
                "mir_number": m.mir_number,
                "material_name": m.material_name,
                "supplier": m.supplier,
                "batch_lot": m.batch_lot,
                "delivered_quantity": str(m.delivered_quantity),
                "unit": m.unit,
                "grade_spec": m.grade_spec,
                "status": m.status.value,
                "inspection_date": m.inspection_date.isoformat() if m.inspection_date else None,
                "boq_item_id": str(m.boq_item_id) if m.boq_item_id else None,
            }
            for m in rows
        ]
    }


@router.post("/mir")
def create_mir(payload: dict, ctx: dict = require(Cap.MIR_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    if not payload.get("mir_number") or not payload.get("material_name"):
        raise ValidationAppError("mir_number and material_name are required")
    mir = Mir(
        project_id=project.id,
        mir_number=str(payload["mir_number"]).strip().upper(),
        material_name=str(payload["material_name"]),
        supplier=payload.get("supplier"),
        batch_lot=payload.get("batch_lot"),
        delivered_quantity=Decimal(str(payload.get("delivered_quantity", "0"))),
        unit=payload.get("unit"),
        grade_spec=payload.get("grade_spec"),
        status=ReviewStatus(payload.get("status", "submitted")),
        inspection_date=payload.get("inspection_date"),
        boq_item_id=uuid.UUID(str(payload["boq_item_id"])) if payload.get("boq_item_id") else None,
        remarks=str(payload.get("remarks", "")),
        evidence=payload.get("evidence", []) or [],
        created_by=user.id,
    )
    db.add(mir)
    db.flush()
    for line in payload.get("lines", []) or []:
        db.add(
            MirLine(
                mir_id=mir.id,
                project_id=project.id,
                description=str(line.get("description", "")),
                quantity=Decimal(str(line.get("quantity", "0"))),
                unit=line.get("unit"),
                outcome=str(line.get("outcome", "pending")),
                remarks=str(line.get("remarks", "")),
            )
        )
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.MIR_CREATED.value,
        summary=f"MIR {mir.mir_number} created for {mir.material_name}",
        actor_user_id=user.id,
        record_type="mir",
        record_id=str(mir.id),
        approval_status=mir.status.value,
    )
    db.commit()
    db.refresh(mir)
    return {"id": str(mir.id), "mir_number": mir.mir_number, "status": mir.status.value}


@router.post("/mir/{mir_id}/review")
def review_mir(mir_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.MIR_REVIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    mir = db.get(Mir, mir_id)
    if mir is None or mir.project_id != project.id:
        raise NotFoundError("MIR not found")
    decision = str(payload.get("decision", ""))
    if decision not in {"approve", "reject", "changes_requested"}:
        raise ValidationAppError("decision must be approve, reject or changes_requested")
    if decision == "approve" and Cap.MIR_APPROVE not in ctx["capabilities"]:
        raise ValidationAppError("You cannot approve MIRs; review-only access")
    before = mir.status.value
    if decision == "approve":
        mir.status = ReviewStatus.APPROVED
        event = ProjectEventKind.MIR_APPROVED.value
    elif decision == "reject":
        mir.status = ReviewStatus.REJECTED
        event = ProjectEventKind.MIR_REJECTED.value
    else:
        mir.status = ReviewStatus.CHANGES_REQUESTED
        event = ProjectEventKind.MIR_CREATED.value
    mir.reviewer_user_id = user.id
    if payload.get("remarks"):
        mir.remarks = str(payload["remarks"])
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=event,
        summary=f"MIR {mir.mir_number} {mir.status.value}",
        actor_user_id=user.id,
        record_type="mir",
        record_id=str(mir.id),
        prev_version=before,
        new_version=mir.status.value,
        approval_status=mir.status.value,
    )
    db.commit()
    return {"id": str(mir.id), "status": mir.status.value}


@router.get("/claims")
def list_claims(ctx: dict = require(Cap.CLAIMS_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = db.execute(select(Claim).where(Claim.project_id == project.id).order_by(Claim.created_at.desc())).scalars()
    return {
        "claims": [
            {
                "id": str(c.id),
                "claim_number": c.claim_number,
                "title": c.title,
                "claim_type": c.claim_type,
                "status": c.status.value,
                "notice_date": c.notice_date.isoformat() if c.notice_date else None,
                "notice_deadline": c.notice_deadline.isoformat() if c.notice_deadline else None,
                "notice_deadline_basis": c.notice_deadline_basis,
                "claimed_amount": str(c.claimed_amount),
                "claimed_days": c.claimed_days,
                "approved_amount": str(c.approved_amount),
                "approved_days": c.approved_days,
                "contractual_clause_ref": c.contractual_clause_ref,
            }
            for c in rows
        ]
    }


@router.post("/claims")
def create_claim(payload: dict, ctx: dict = require(Cap.CLAIMS_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    if not payload.get("claim_number") or not payload.get("title"):
        raise ValidationAppError("claim_number and title are required")
    claim = Claim(
        project_id=project.id,
        claim_number=str(payload["claim_number"]).strip().upper(),
        title=str(payload["title"]),
        claim_type=str(payload.get("claim_type", "cost")),
        status=ClaimStatus(payload.get("status", "draft")),
        notice_date=payload.get("notice_date"),
        notice_deadline=payload.get("notice_deadline"),
        notice_deadline_basis=payload.get("notice_deadline_basis"),
        grounds=str(payload.get("grounds", "")),
        contractual_clause_ref=payload.get("contractual_clause_ref"),
        claimed_amount=Decimal(str(payload.get("claimed_amount", "0"))),
        claimed_days=int(payload.get("claimed_days", 0)),
        evidence=payload.get("evidence", []) or [],
        created_by=user.id,
    )
    db.add(claim)
    db.flush()
    for event in payload.get("events", []) or []:
        db.add(
            ClaimEvent(
                claim_id=claim.id,
                project_id=project.id,
                event_date=event.get("event_date"),
                event_type=str(event.get("event_type", "event")),
                description=str(event.get("description", "")),
                delay_days=int(event.get("delay_days", 0)),
                cost_impact=Decimal(str(event.get("cost_impact", "0"))),
                correspondence_ref=event.get("correspondence_ref"),
                evidence=event.get("evidence", []) or [],
            )
        )
    if claim.status == ClaimStatus.NOTIFIED:
        events_service.record_event(
            db,
            project_id=project.id,
            event_type=ProjectEventKind.CLAIM_NOTICE.value,
            summary=f"Claim notice {claim.claim_number} issued (deadline: {claim.notice_deadline})",
            actor_user_id=user.id,
            record_type="claim",
            record_id=str(claim.id),
            approval_status=claim.status.value,
            evidence=claim.evidence,
        )
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.CLAIM_CREATED.value,
        summary=f"Claim {claim.claim_number} created: {claim.title}",
        actor_user_id=user.id,
        record_type="claim",
        record_id=str(claim.id),
        approval_status=claim.status.value,
    )
    db.commit()
    db.refresh(claim)
    return {"id": str(claim.id), "claim_number": claim.claim_number, "notice_deadline": claim.notice_deadline.isoformat() if claim.notice_deadline else None}


@router.post("/claims/{claim_id}/events")
def add_claim_event(claim_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.CLAIMS_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    claim = db.get(Claim, claim_id)
    if claim is None or claim.project_id != project.id:
        raise NotFoundError("Claim not found")
    event = ClaimEvent(
        claim_id=claim.id,
        project_id=project.id,
        event_date=payload.get("event_date"),
        event_type=str(payload.get("event_type", "event")),
        description=str(payload.get("description", "")),
        delay_days=int(payload.get("delay_days", 0)),
        cost_impact=Decimal(str(payload.get("cost_impact", "0"))),
        correspondence_ref=payload.get("correspondence_ref"),
        evidence=payload.get("evidence", []) or [],
    )
    db.add(event)
    db.commit()
    return {"id": str(event.id)}


@router.post("/claims/{claim_id}/decide")
def decide_claim(claim_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.CLAIMS_APPROVE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    claim = db.get(Claim, claim_id)
    if claim is None or claim.project_id != project.id:
        raise NotFoundError("Claim not found")
    decision = str(payload.get("decision", ""))
    if decision not in {"approve", "partial", "reject", "close"}:
        raise ValidationAppError("decision must be approve, partial, reject or close")
    mapping = {
        "approve": ClaimStatus.APPROVED,
        "partial": ClaimStatus.PARTIALLY_APPROVED,
        "reject": ClaimStatus.REJECTED,
        "close": ClaimStatus.CLOSED,
    }
    claim.status = mapping[decision]
    claim.decision = str(payload.get("rationale", ""))[:2000]
    if payload.get("approved_amount") is not None:
        claim.approved_amount = Decimal(str(payload["approved_amount"]))
    if payload.get("approved_days") is not None:
        claim.approved_days = int(payload["approved_days"])
    claim.decided_at = None
    from app.db.base import utcnow

    claim.decided_at = utcnow()
    claim.decided_by = ctx["user"].id
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.CLAIM_DECIDED.value,
        summary=f"Claim {claim.claim_number} {claim.status.value}",
        actor_user_id=ctx["user"].id,
        record_type="claim",
        record_id=str(claim.id),
        approval_status=claim.status.value,
    )
    db.commit()
    return {"id": str(claim.id), "status": claim.status.value}


@router.get("/clauses")
def list_clauses(ctx: dict = require(Cap.BRAIN_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = db.execute(select(ContractClause).where(ContractClause.project_id == project.id)).scalars()
    return {
        "clauses": [
            {
                "id": str(c.id),
                "clause_number": c.clause_number,
                "title": c.title,
                "category": c.category,
                "text": c.text[:2000],
                "source_document_id": str(c.source_document_id) if c.source_document_id else None,
                "page_number": c.page_number,
            }
            for c in rows
        ]
    }
