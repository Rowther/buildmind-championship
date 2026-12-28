from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require
from app.core.errors import ForbiddenError, NotFoundError, ValidationAppError
from app.core.permissions import Cap
from app.models import (
    ApprovalChain,
    ApprovalChainStep,
    ApprovalDecision,
    ApprovalRequest,
    ApprovalRequestType,
    ApprovalStatus,
    DecisionOutcome,
    Project,
    User,
)
from app.services import approvals as approvals_service

router = APIRouter(prefix="/approvals", tags=["approvals"])


def _request_out(db: Session, request: ApprovalRequest, project: Project, user: User) -> dict:
    from app.models import PaymentCertificate, ProjectDocument, Variation

    steps = approvals_service.chain_steps(db, request.chain_id) if request.chain_id else []
    decisions = db.execute(select(ApprovalDecision).where(ApprovalDecision.request_id == request.id)).scalars()
    step = approvals_service.current_step(db, request)
    audit_flags: list[dict] = []
    security_warnings: list[dict] = []
    if request.source_record_type == "payment_certificate" and request.source_record_id:
        cert = db.get(PaymentCertificate, request.source_record_id)
        if cert is not None:
            audit_flags = list(cert.flags or [])
    if request.source_record_type == "variation" and request.source_record_id:
        var = db.get(Variation, request.source_record_id)
        if var is not None and var.variation_number:
            vn_low = var.variation_number.lower()
            for doc in db.execute(select(ProjectDocument).where(ProjectDocument.project_id == project.id)).scalars():
                sflags = (doc.meta or {}).get("security_flags") or []
                if sflags and (vn_low in doc.filename.lower()):
                    latest = sflags[-1]
                    security_warnings.append({
                        "filename": doc.filename,
                        "severity": latest.get("severity", "high"),
                        "explanation": latest.get("explanation", "Potential embedded prompt injection detected in backup document."),
                    })
    is_override = bool(
        step
        and user.is_platform_admin
        and step.role_required not in {"org_owner", "org_admin", "project_manager", "supervisor"}
    )
    return {
        "id": str(request.id),
        "project_id": str(request.project_id),
        "request_type": request.request_type.value,
        "title": request.title,
        "description": request.description,
        "status": request.status.value,
        "current_step": request.current_step,
        "current_step_name": step.name if step else None,
        "current_step_role": step.role_required if step else None,
        "is_override": is_override,
        "audit_flags": audit_flags,
        "security_warnings": security_warnings,
        "requester_user_id": str(request.requester_user_id) if request.requester_user_id else None,
        "requester_agent_id": str(request.requester_agent_id) if request.requester_agent_id else None,
        "source_record_type": request.source_record_type,
        "source_record_id": str(request.source_record_id) if request.source_record_id else None,
        "previous_values": request.previous_values,
        "proposed_values": request.proposed_values,
        "evidence": request.evidence,
        "record_version": request.record_version,
        "submitted_at": request.submitted_at.isoformat() if request.submitted_at else None,
        "decided_at": request.decided_at.isoformat() if request.decided_at else None,
        "created_at": request.created_at.isoformat(),
        "can_review": approvals_service.can_review(db, user, project, request),
        "chain": [
            {"step_order": s.step_order, "name": s.name, "role_required": s.role_required}
            for s in steps
        ],
        "decisions": [
            {
                "step_order": d.step_order,
                "reviewer_user_id": str(d.reviewer_user_id),
                "reviewer_role": d.reviewer_role,
                "outcome": d.outcome.value,
                "comment": d.comment,
                "decided_at": d.decided_at.isoformat(),
            }
            for d in decisions
        ],
    }


@router.get("")
def list_requests(ctx: dict = require(Cap.APPROVALS_VIEW_ALL), status: str | None = None, request_type: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    stmt = select(ApprovalRequest).where(ApprovalRequest.project_id == project.id)
    if status:
        stmt = stmt.where(ApprovalRequest.status == ApprovalStatus(status))
    if request_type:
        stmt = stmt.where(ApprovalRequest.request_type == ApprovalRequestType(request_type))
    rows = db.execute(stmt.order_by(ApprovalRequest.created_at.desc()).limit(300)).scalars()
    user: User = ctx["user"]
    return {"requests": [_request_out(db, r, project, user) for r in rows]}


@router.get("/pending")
def pending(ctx: dict = require(Cap.PROJECT_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    rows = approvals_service.pending_for_user(db, project, user)
    return {"requests": [_request_out(db, r, project, user) for r in rows]}


@router.get("/chains/config")
def list_chains(ctx: dict = require(Cap.APPROVALS_CONFIGURE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    chains = db.execute(select(ApprovalChain).where(ApprovalChain.project_id == project.id)).scalars()
    out = []
    for chain in chains:
        steps = approvals_service.chain_steps(db, chain.id)
        out.append(
            {
                "id": str(chain.id),
                "name": chain.name,
                "request_type": chain.request_type,
                "is_default": chain.is_default,
                "is_active": chain.is_active,
                "steps": [
                    {"step_order": s.step_order, "name": s.name, "role_required": s.role_required}
                    for s in steps
                ],
            }
        )
    return {"chains": out}


@router.put("/chains/{chain_id}/steps")
def replace_chain_steps(chain_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.APPROVALS_CONFIGURE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    chain = db.get(ApprovalChain, chain_id)
    if chain is None or chain.project_id != project.id:
        raise NotFoundError("Chain not found")
    steps = payload.get("steps")
    if not isinstance(steps, list) or not steps:
        raise ValidationAppError("At least one step is required")
    from app.core.permissions import RoleKey, role_rank

    for step in steps:
        try:
            RoleKey(str(step.get("role_required")))
        except Exception as exc:
            raise ValidationAppError(f"Invalid role: {step.get('role_required')}") from exc
    for existing in db.execute(select(ApprovalChainStep).where(ApprovalChainStep.chain_id == chain.id)).scalars():
        db.delete(existing)
    db.flush()
    for order, step in enumerate(steps, start=1):
        role = RoleKey(str(step["role_required"]))
        db.add(
            ApprovalChainStep(
                chain_id=chain.id,
                step_order=order,
                name=str(step.get("name") or f"Step {order}")[:160],
                role_required=role.value,
                min_role_rank=role_rank(role),
            )
        )
    db.commit()
    return {"ok": True}


@router.get("/{request_id}")
def get_request(request_id: uuid.UUID, ctx: dict = require(Cap.PROJECT_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    request = db.get(ApprovalRequest, request_id)
    if request is None or request.project_id != project.id:
        raise NotFoundError("Approval request not found")
    caps = ctx["capabilities"]
    is_requester = request.requester_user_id is not None and request.requester_user_id == user.id
    if not (
        Cap.APPROVALS_VIEW_ALL in caps
        or is_requester
        or approvals_service.can_review(db, user, project, request)
    ):
        raise ForbiddenError("You are not authorized to view this approval request")
    return {"request": _request_out(db, request, project, user)}


@router.post("/{request_id}/decision")
def decide(request_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.PROJECT_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    request = db.get(ApprovalRequest, request_id)
    if request is None or request.project_id != project.id:
        raise NotFoundError("Approval request not found")
    try:
        outcome = DecisionOutcome(str(payload.get("outcome", "")))
    except ValueError as exc:
        raise ValidationAppError("Invalid decision outcome") from exc
    seen_version = payload.get("record_version")
    override_reason = str(payload.get("override_reason") or "").strip()
    comment = str(payload.get("comment", ""))[:2000]
    if outcome == DecisionOutcome.APPROVE:
        out_preview = _request_out(db, request, project, user)
        needs_override = bool(out_preview["audit_flags"] or out_preview["security_warnings"] or out_preview["is_override"])
        if needs_override and payload.get("require_guard", False) and len(override_reason or comment) < 10:
            raise ValidationAppError("An explicit override reason (at least 10 characters) is required to approve a flagged or admin-override request.")
        if override_reason and not comment:
            comment = f"Override: {override_reason}"
    updated = approvals_service.decide(
        db,
        project=project,
        request=request,
        reviewer=user,
        outcome=outcome,
        comment=comment,
        seen_version=int(seen_version) if seen_version is not None else None,
    )
    db.commit()
    db.refresh(updated)
    return {"request": _request_out(db, updated, project, user)}


@router.post("/{request_id}/apply")
def apply_request(request_id: uuid.UUID, ctx: dict = require(Cap.APPROVALS_DECIDE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    request = db.get(ApprovalRequest, request_id)
    if request is None or request.project_id != project.id:
        raise NotFoundError("Approval request not found")
    if request.status != ApprovalStatus.APPROVED:
        raise ValidationAppError("Only approved requests can be applied")
    if request.source_record_type == "boq_adjustment":
        from app.models import BoqAdjustment, AdjustmentStatus, BoqItem
        from app.services import payments as payments_service

        adjustment = db.get(BoqAdjustment, request.source_record_id) if request.source_record_id else None
        if adjustment is None:
            raise NotFoundError("Source adjustment not found")
        if adjustment.status in {AdjustmentStatus.APPROVED, AdjustmentStatus.IMPLEMENTED}:
            return {"ok": True, "already_applied": True, "revised_quantity": str(payments_service.revised_quantity(db, db.get(BoqItem, adjustment.boq_item_id))[0])}
        adjustment.status = AdjustmentStatus.IMPLEMENTED
        adjustment.approved_by = ctx["user"].id
        item = db.get(BoqItem, adjustment.boq_item_id)
        db.flush()
        revised, delta = payments_service.revised_quantity(db, item)
        from app.services import events as events_service
        from app.models import ProjectEventKind

        events_service.record_event(
            db,
            project_id=project.id,
            event_type=ProjectEventKind.BOQ_ADJUSTMENT_APPROVED.value,
            summary=f"BOQ adjustment implemented for {item.item_code}: delta {adjustment.quantity_delta} {item.unit}",
            actor_user_id=ctx["user"].id,
            record_type="boq_adjustment",
            record_id=str(adjustment.id),
            prev_version=str(item.original_quantity),
            new_version=str(revised),
            evidence=request.evidence,
        )
        db.commit()
        return {"ok": True, "revised_quantity": str(revised), "approved_delta": str(delta)}
    return {"ok": True, "note": "No automatic apply step for this request type"}
