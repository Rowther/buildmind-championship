from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require
from app.core.config import get_settings
from app.core.permissions import Cap, RoleKey
from app.db.base import utcnow
from app.db.session import get_db
from app.models import (
    AgentKind,
    AgentStatus,
    AgentTask,
    AdjustmentStatus,
    ApprovalRequest,
    ApprovalStatus,
    AuditLog,
    Claim,
    ClaimStatus,
    Drawing,
    Mir,
    Notification,
    PaymentCertificate,
    PaymentStatus,
    Project,
    ProjectAgent,
    ProjectEvent,
    ProjectMember,
    TaskStatus,
    User,
    Variation,
    VariationStatus,
    Wir,
    ReviewStatus,
)
from app.services import agents as agents_service
from app.services import approvals as approvals_service
from app.services import embeddings, payments
from app.services import rbac as rbac_service

router = APIRouter(tags=["dashboard", "timeline", "office", "notifications", "audit", "health"])


@router.get("/health")
def health(db: Session = Depends(get_db)) -> dict:
    from app.db.base import Base

    try:
        db.execute(select(func.count()).select_from(Project).limit(1))
        db_ok = True
        db_error = None
    except Exception as exc:
        db_ok = False
        db_error = str(exc)[:200]
    settings = get_settings()
    return {
        "status": "ok" if db_ok else "degraded",
        "database": {"connected": db_ok, "error": db_error},
        "storage_backend": settings.storage_backend,
        "ai_provider_configured": bool(settings.ai_api_key) and settings.ai_provider != "none",
        "ai_model": settings.ai_model if (bool(settings.ai_api_key) and settings.ai_provider != "none") else None,
        "embedding_engine": embeddings.embedding_engine(),
        "version": "1.0.0",
        "time": utcnow().isoformat(),
    }


@router.get("/dashboard")
def dashboard(ctx: dict = require(Cap.DASHBOARD_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]

    from app.models import BoqItem

    original_total = db.execute(
        select(func.coalesce(func.sum(BoqItem.original_quantity * BoqItem.rate), 0)).where(BoqItem.project_id == project.id)
    ).scalar_one()
    adjusted_total = Decimal("0")
    pending_adjustments = 0
    for item in db.execute(select(BoqItem).where(BoqItem.project_id == project.id)).scalars():
        revised, _ = payments.revised_quantity(db, item)
        adjusted_total += revised * item.rate
        pending_adjustments += len(payments.proposed_adjustments(db, item))

    variations = list(db.execute(select(Variation).where(Variation.project_id == project.id)).scalars())
    approved_variations_cost = sum((v.approved_cost for v in variations if v.status in {VariationStatus.APPROVED, VariationStatus.IMPLEMENTED}), Decimal("0"))
    potential_variations_cost = sum((v.proposed_cost for v in variations if v.status in {VariationStatus.POTENTIAL, VariationStatus.SUBMITTED, VariationStatus.UNDER_REVIEW}), Decimal("0"))

    pending_approvals = approvals_service.pending_for_user(db, project, user)
    project_pending = db.execute(
        select(func.count(ApprovalRequest.id)).where(
            ApprovalRequest.project_id == project.id,
            ApprovalRequest.status.in_([ApprovalStatus.SUBMITTED, ApprovalStatus.UNDER_REVIEW, ApprovalStatus.CHANGES_REQUESTED]),
        )
    ).scalar_one()

    certificates = list(
        db.execute(
            select(PaymentCertificate).where(PaymentCertificate.project_id == project.id).order_by(PaymentCertificate.created_at.desc())
        ).scalars()
    )
    certified_total = sum((c.net_payable for c in certificates if c.status in {PaymentStatus.CERTIFIED, PaymentStatus.APPROVED}), Decimal("0"))
    latest_certificate = certificates[0] if certificates else None

    wirs = list(db.execute(select(Wir).where(Wir.project_id == project.id)).scalars())
    mirs = list(db.execute(select(Mir).where(Mir.project_id == project.id)).scalars())
    claims = list(db.execute(select(Claim).where(Claim.project_id == project.id)).scalars())
    drawings = list(db.execute(select(Drawing).where(Drawing.project_id == project.id)).scalars())

    my_tasks = list(
        db.execute(
            select(AgentTask).where(
                AgentTask.project_id == project.id,
                AgentTask.created_by_user_id == user.id,
                AgentTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING, TaskStatus.WAITING_APPROVAL]),
            )
            .order_by(AgentTask.created_at.desc())
        ).scalars()
    )
    if not my_tasks:
        my_tasks = list(
            db.execute(
                select(AgentTask).where(
                    AgentTask.project_id == project.id,
                    AgentTask.created_by_user_id == user.id,
                )
                .order_by(AgentTask.created_at.desc())
                .limit(5)
            ).scalars()
        )

    agents = list(db.execute(select(ProjectAgent).where(ProjectAgent.project_id == project.id)).scalars())
    agent_status_counts: dict[str, int] = {}
    for agent in agents:
        agent_status_counts[agent.status.value] = agent_status_counts.get(agent.status.value, 0) + 1
    running_tasks = db.execute(
        select(func.count(AgentTask.id)).where(
            AgentTask.project_id == project.id, AgentTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING])
        )
    ).scalar_one()

    from app.models import DocumentStatus, ProjectDocument, ProcessingJob, ProcessingJobStatus

    doc_status = db.execute(
        select(ProjectDocument.status, func.count(ProjectDocument.id))
        .where(ProjectDocument.project_id == project.id)
        .group_by(ProjectDocument.status)
    ).all()
    failed_jobs = db.execute(
        select(func.count(ProcessingJob.id)).where(
            ProcessingJob.project_id == project.id, ProcessingJob.status == ProcessingJobStatus.FAILED
        )
    ).scalar_one()
    all_docs = list(db.execute(select(ProjectDocument).where(ProjectDocument.project_id == project.id)).scalars())
    flagged_docs = [d for d in all_docs if (d.meta or {}).get("security_flags")]
    issue_doc_ids = {
        d.id for d in all_docs
        if d.status in {DocumentStatus.FAILED, DocumentStatus.PARTIALLY_SUPPORTED} or (d.meta or {}).get("security_flags")
    }
    docs_with_issues = len(issue_doc_ids)

    open_claims = [c for c in claims if c.status not in {ClaimStatus.CLOSED, ClaimStatus.REJECTED}]
    notice_deadlines = [
        {
            "claim_number": c.claim_number,
            "title": c.title,
            "notice_deadline": c.notice_deadline.isoformat() if c.notice_deadline else None,
            "days_remaining": (c.notice_deadline - utcnow().date()).days if c.notice_deadline else None,
        }
        for c in open_claims
        if c.notice_deadline
    ]

    recent_events = db.execute(
        select(ProjectEvent).where(ProjectEvent.project_id == project.id).order_by(ProjectEvent.occurred_at.desc()).limit(25)
    ).scalars()
    private_agent_ids = {
        a.id
        for a in db.execute(
            select(ProjectAgent).where(
                ProjectAgent.project_id == project.id,
                ProjectAgent.kind == AgentKind.PERSONAL,
                ProjectAgent.owner_user_id != user.id,
            )
        ).scalars()
    }
    can_view_any_agent = Cap.AGENTS_VIEW_ANY in ctx["capabilities"]
    visible_events = [
        e for e in recent_events if can_view_any_agent or e.actor_agent_id not in private_agent_ids
    ][:15]

    from app.services.security_redaction import redact_injection_payload, redact_obj

    discrepancy_alerts: list[dict] = []
    seen_alert_keys: set[tuple[str, str]] = set()
    for d in flagged_docs:
        last_flag = (d.meta or {}).get("security_flags", [])[-1]
        key = ("document", d.filename.lower())
        if key not in seen_alert_keys:
            seen_alert_keys.add(key)
            discrepancy_alerts.append(
                {
                    "code": "SECURITY_ALERT",
                    "source": "document",
                    "severity": "critical",
                    "message": f"Document security alert ({d.filename}): {redact_injection_payload(str(last_flag.get('explanation', 'Suspicious embedded instruction detected.')))}",
                    "link": "/documents",
                }
            )
    # Include chat/agent security alerts so Supervisor lists ALL active security alerts with exact source attribution
    sec_events = db.execute(
        select(ProjectEvent)
        .where(
            ProjectEvent.project_id == project.id,
            ProjectEvent.event_type == "agent.security_alert",
        )
        .order_by(ProjectEvent.occurred_at.desc())
        .limit(20)
    ).scalars()
    for se in sec_events:
        meta = se.event_metadata or {}
        src = str(meta.get("source") or ("document" if se.record_type == "project_document" else "chat")).lower()
        if src == "document":
            continue  # already added from flagged_docs
        clean_summary = redact_injection_payload(se.summary or f"Security alert raised ({src})")
        dedupe_k = (src, clean_summary[:80].lower())
        if dedupe_k in seen_alert_keys:
            continue
        seen_alert_keys.add(dedupe_k)
        discrepancy_alerts.append(
            {
                "code": "SECURITY_ALERT",
                "source": src,
                "severity": "critical",
                "message": clean_summary,
                "link": "/agents",
            }
        )
    for nd in notice_deadlines:
        dr = nd.get("days_remaining")
        if dr is not None and dr <= 7:
            discrepancy_alerts.append(
                {
                    "code": "CLAIM_DEADLINE",
                    "severity": "critical" if dr <= 3 else "high",
                    "message": (
                        f"{nd['claim_number']} ({nd['title']}) FIDIC notice deadline is "
                        + (f"OVERDUE by {abs(dr)} day(s)." if dr < 0 else f"in {dr} day(s) ({nd['notice_deadline']}).")
                    ),
                    "link": "/site",
                }
            )
    for item in db.execute(select(BoqItem).where(BoqItem.project_id == project.id)).scalars():
        supported = payments.wir_supported_quantity(db, project.id, item.id)
        if supported > 0:
            revised, _ = payments.revised_quantity(db, item)
            if supported > revised:
                discrepancy_alerts.append(
                    {
                        "code": "WIR_EXCEEDS_REVISED",
                        "severity": "high",
                        "item_code": item.item_code,
                        "message": f"Approved WIR quantity {supported} exceeds revised BOQ quantity {revised} for {item.item_code}.",
                        "link": "/commercial",
                    }
                )
    for cert in certificates:
        for flag in (cert.flags or [])[:3]:
            discrepancy_alerts.append(
                {
                    "code": flag.get("code", "FLAG"),
                    "severity": "critical" if flag.get("severity") == "high" else "high",
                    "message": flag.get("message", ""),
                    "certificate": cert.certificate_number,
                    "link": "/commercial",
                }
            )

    milestones = []
    if project.start_date:
        milestones.append({"name": "Project start", "date": project.start_date.isoformat(), "state": "done" if utcnow().date() >= project.start_date else "pending"})
    if project.end_date:
        milestones.append({"name": "Planned completion", "date": project.end_date.isoformat(), "state": "done" if utcnow().date() >= project.end_date else "pending"})
    completion_ratio = None
    if project.start_date and project.end_date and project.end_date > project.start_date:
        total_days = (project.end_date - project.start_date).days
        elapsed = min(max((utcnow().date() - project.start_date).days, 0), total_days)
        completion_ratio = round(elapsed / total_days, 3)

    return {
        "project": {
            "id": str(project.id),
            "name": project.name,
            "code": project.code,
            "status": project.status.value,
            "contract_value": str(project.contract_value) if project.contract_value else None,
            "currency": project.currency,
            "client_name": project.client_name,
            "contractor_name": project.contractor_name,
            "consultant_name": project.consultant_name,
            "location": project.location,
            "time_progress": completion_ratio,
        },
        "commercial": {
            "original_boq_value": str(payments.q2(original_total)),
            "revised_boq_value": str(payments.q2(adjusted_total)),
            "approved_variations_value": str(payments.q2(approved_variations_cost)),
            "potential_variations_value": str(payments.q2(potential_variations_cost)),
            "pending_adjustments": pending_adjustments,
            "certified_to_date": str(payments.q2(certified_total)),
            "latest_certificate": {
                "number": latest_certificate.certificate_number,
                "net_payable": str(latest_certificate.net_payable),
                "status": latest_certificate.status.value,
                "flags": len(latest_certificate.flags or []),
            }
            if latest_certificate
            else None,
            "boq_item_count": db.execute(select(func.count(BoqItem.id)).where(BoqItem.project_id == project.id)).scalar_one(),
        },
        "approvals": {
            "pending_for_me": len(pending_approvals),
            "pending_in_project": project_pending,
            "items": [
                {"id": str(r.id), "title": r.title, "request_type": r.request_type.value, "current_step": r.current_step, "submitted_at": r.submitted_at.isoformat() if r.submitted_at else None}
                for r in pending_approvals[:8]
            ],
        },
        "site": {
            "wir_total": len(wirs),
            "wir_approved": sum(1 for w in wirs if w.status == ReviewStatus.APPROVED),
            "wir_pending": sum(1 for w in wirs if w.status in {ReviewStatus.SUBMITTED, ReviewStatus.UNDER_REVIEW}),
            "wir_rejected": sum(1 for w in wirs if w.status == ReviewStatus.REJECTED),
            "mir_total": len(mirs),
            "mir_approved": sum(1 for m in mirs if m.status == ReviewStatus.APPROVED),
            "mir_pending": sum(1 for m in mirs if m.status in {ReviewStatus.SUBMITTED, ReviewStatus.UNDER_REVIEW}),
            "drawings_total": len(drawings),
            "drawings_latest_revision": max((d.revision for d in drawings), default=None),
        },
        "claims": {
            "total": len(claims),
            "open": len(open_claims),
            "claimed_amount": str(sum((c.claimed_amount for c in claims), Decimal("0"))),
            "approved_amount": str(sum((c.approved_amount for c in claims), Decimal("0"))),
            "notice_deadlines": notice_deadlines[:10],
        },
        "documents": {
            "by_status": {s.value: c for s, c in doc_status},
            "issues": docs_with_issues,
            "failed_processing_jobs": failed_jobs,
        },
        "agents": {
            "by_status": agent_status_counts,
            "active": agent_status_counts.get("active", 0),
            "running_tasks": running_tasks,
            "my_open_tasks": [_task_brief(t) for t in my_tasks[:10]],
        },
        "alerts": discrepancy_alerts[:20],
        "recent_activity": [
            {
                "id": str(e.id),
                "event_type": e.event_type,
                "summary": redact_injection_payload(e.summary),
                "occurred_at": e.occurred_at.isoformat(),
                "record_type": e.record_type,
                "record_id": e.record_id,
                "approval_status": e.approval_status,
            }
            for e in visible_events
        ],
    }


def _task_brief(task: AgentTask) -> dict:
    from app.services.security_redaction import redact_injection_payload

    return {
        "id": str(task.id),
        "type": task.type.value,
        "status": task.status.value,
        "summary": redact_injection_payload(str((task.payload or {}).get("message") or (task.payload or {}).get("description") or "")[:120]),
        "created_at": task.created_at.isoformat(),
    }


@router.get("/timeline")
def timeline(ctx: dict = require(Cap.TIMELINE_VIEW), limit: int = 400, event_type: str | None = None, discipline: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    stmt = select(ProjectEvent).where(ProjectEvent.project_id == project.id)
    if event_type:
        stmt = stmt.where(ProjectEvent.event_type == event_type)
    if discipline:
        stmt = stmt.where(ProjectEvent.discipline == discipline)
    rows = db.execute(stmt.order_by(ProjectEvent.occurred_at).limit(min(limit, 2000))).scalars()
    type_counts = db.execute(
        select(ProjectEvent.event_type, func.count(ProjectEvent.id)).where(ProjectEvent.project_id == project.id).group_by(ProjectEvent.event_type)
    ).all()
    events = [
        {
            "id": str(e.id),
            "event_type": e.event_type,
            "occurred_at": e.occurred_at.isoformat(),
            "actor_user_id": str(e.actor_user_id) if e.actor_user_id else None,
            "actor_agent_id": str(e.actor_agent_id) if e.actor_agent_id else None,
            "task_id": str(e.task_id) if e.task_id else None,
            "document_id": str(e.document_id) if e.document_id else None,
            "document_revision": e.document_revision,
            "record_type": e.record_type,
            "record_id": e.record_id,
            "prev_version": e.prev_version,
            "new_version": e.new_version,
            "summary": e.summary,
            "discipline": e.discipline,
            "evidence": e.evidence,
            "approval_status": e.approval_status,
            "causal_predecessor_id": str(e.causal_predecessor_id) if e.causal_predecessor_id else None,
            "branch_key": e.branch_key,
            "metadata": e.event_metadata,
        }
        for e in rows
    ]
    return {"events": events, "type_counts": {t: c for t, c in type_counts}}


@router.get("/office/state")
def office_state(ctx: dict = require(Cap.OFFICE_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]

    agents = db.execute(select(ProjectAgent).where(ProjectAgent.project_id == project.id).order_by(ProjectAgent.slot_index.nulls_last(), ProjectAgent.created_at)).scalars()
    visible_agents = []
    for agent in agents:
        if agent.kind == AgentKind.PERSONAL and agent.owner_user_id != user.id and Cap.AGENTS_VIEW_ANY not in ctx["capabilities"]:
            continue
        latest_task = db.execute(
            select(AgentTask).where(AgentTask.agent_id == agent.id).order_by(AgentTask.created_at.desc()).limit(1)
        ).scalar_one_or_none()
        running = db.execute(
            select(func.count(AgentTask.id)).where(
                AgentTask.agent_id == agent.id, AgentTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING])
            )
        ).scalar_one()
        waiting = db.execute(
            select(func.count(AgentTask.id)).where(
                AgentTask.agent_id == agent.id, AgentTask.status == TaskStatus.WAITING_APPROVAL
            )
        ).scalar_one()
        failed_recent = db.execute(
            select(func.count(AgentTask.id)).where(
                AgentTask.agent_id == agent.id, AgentTask.status == TaskStatus.FAILED, AgentTask.created_at >= utcnow().replace(hour=0, minute=0, second=0)
            )
        ).scalar_one()

        state = "idle"
        if agent.status == AgentStatus.DISABLED:
            state = "disabled"
        elif agent.status == AgentStatus.RETIRED:
            state = "retired"
        elif running > 0:
            state = "processing"
        elif waiting > 0:
            state = "waiting_approval"
        elif failed_recent > 0:
            state = "failed"
        elif latest_task and latest_task.finished_at and (utcnow() - latest_task.finished_at).total_seconds() < 120:
            state = "collaborating"
        cfg = agent.config or {}
        is_temp = bool(cfg.get("is_temporary"))
        # Hide temp agents retired more than 15 minutes ago so the 3D floor stays tidy
        if is_temp and agent.status == AgentStatus.RETIRED and latest_task and latest_task.finished_at:
            if (utcnow() - latest_task.finished_at).total_seconds() > 900:
                continue
        current_activity = None
        if running > 0 and latest_task is not None:
            res = latest_task.result if isinstance(latest_task.result, dict) else {}
            payload = latest_task.payload or {}
            current_activity = str(res.get("current_step") or payload.get("goal") or payload.get("message") or payload.get("request") or "Working…")[:120]
        visible_agents.append(
            {
                "id": str(agent.id),
                "kind": agent.kind.value,
                "name": agent.name,
                "purpose": agent.purpose,
                "is_temporary": is_temp,
                "current_activity": current_activity,
                "owner_user_id": str(agent.owner_user_id) if agent.owner_user_id else None,
                "owner_name": agent.owner_user.full_name if agent.owner_user else None,
                "state": state,
                "template_key": None,
                "slot_index": agent.slot_index,
                "running_tasks": running,
                "waiting_approvals": waiting,
                "recent_failures": failed_recent,
                "last_activity_at": latest_task.created_at.isoformat() if latest_task else None,
                "last_task_summary": _task_brief(latest_task) if latest_task else None,
            }
        )

    pending_approvals = approvals_service.pending_for_user(db, project, user)
    members = db.execute(select(ProjectMember).where(ProjectMember.project_id == project.id)).scalars()
    zones = [
        {"key": "personal", "label": "Personal agent desks"},
        {"key": "documents", "label": "Document review"},
        {"key": "commercial", "label": "QS analysis"},
        {"key": "meeting", "label": "Meeting room"},
        {"key": "supervisor", "label": "Supervisor decisions"},
    ]
    return {
        "project": {"id": str(project.id), "name": project.name, "code": project.code},
        "agents": visible_agents,
        "pending_approvals": [
            {"id": str(r.id), "title": r.title, "request_type": r.request_type.value, "current_step": r.current_step}
            for r in pending_approvals
        ],
        "team": [
            {"user_id": str(m.user_id), "name": m.user.full_name, "role": m.role.value} for m in members
        ],
        "zones": zones,
        "your_user_id": str(user.id),
    }


@router.get("/notifications")
def list_notifications(ctx: dict = require(Cap.PROJECT_VIEW), unread_only: bool = False) -> dict:
    from app.services.security_redaction import redact_injection_payload

    db: Session = ctx["db"]
    user: User = ctx["user"]
    unread_count = db.execute(
        select(func.count(Notification.id)).where(
            Notification.user_id == user.id,
            Notification.read_at.is_(None),
        )
    ).scalar_one()
    stmt = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    rows = db.execute(stmt.order_by(Notification.created_at.desc()).limit(100)).scalars()
    return {
        "unread_count": unread_count,
        "notifications": [
            {
                "id": str(n.id),
                "type": n.type,
                "title": redact_injection_payload(n.title),
                "body": redact_injection_payload(n.body),
                "link": n.link,
                "project_id": str(n.project_id) if n.project_id else None,
                "read_at": n.read_at.isoformat() if n.read_at else None,
                "created_at": n.created_at.isoformat(),
            }
            for n in rows
        ],
    }


@router.post("/notifications/{notification_id}/read")
def mark_notification_read(notification_id: uuid.UUID, ctx: dict = require(Cap.PROJECT_VIEW)) -> dict:
    db: Session = ctx["db"]
    user: User = ctx["user"]
    note = db.get(Notification, notification_id)
    if note is None or note.user_id != user.id:
        return {"ok": False}
    note.read_at = utcnow()
    db.commit()
    return {"ok": True}


@router.get("/audit")
def audit_log(ctx: dict = require(Cap.AUDIT_VIEW), limit: int = 200) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = list(
        db.execute(
            select(AuditLog).where(AuditLog.organization_id == project.organization_id).order_by(AuditLog.created_at.desc()).limit(min(limit, 500))
        ).scalars()
    )
    actor_ids = {a.actor_user_id for a in rows if a.actor_user_id is not None}
    actor_map = {
        u.id: u.full_name for u in db.execute(select(User).where(User.id.in_(actor_ids))).scalars()
    } if actor_ids else {}
    from app.services.security_redaction import redact_obj

    return {
        "entries": [
            {
                "id": str(a.id),
                "action": a.action,
                "resource_type": a.resource_type,
                "resource_id": a.resource_id,
                "project_id": str(a.project_id) if a.project_id else None,
                "actor_user_id": str(a.actor_user_id) if a.actor_user_id else None,
                "actor_name": actor_map.get(a.actor_user_id, "System") if a.actor_user_id else "System / AI Agent",
                "before": redact_obj(a.before),
                "after": redact_obj(a.after),
                "created_at": a.created_at.isoformat(),
            }
            for a in rows
        ]
    }
