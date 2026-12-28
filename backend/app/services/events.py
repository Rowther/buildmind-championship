from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import AuditLog, Notification, ProjectEvent
from app.services.security_redaction import redact_injection_payload, redact_obj


def record_event(
    db: Session,
    *,
    project_id: uuid.UUID,
    event_type: str,
    summary: str,
    actor_user_id: uuid.UUID | None = None,
    actor_agent_id: uuid.UUID | None = None,
    task_id: uuid.UUID | None = None,
    document_id: uuid.UUID | None = None,
    document_revision: str | None = None,
    record_type: str | None = None,
    record_id: str | None = None,
    prev_version: str | None = None,
    new_version: str | None = None,
    discipline: str | None = None,
    evidence: list | None = None,
    approval_status: str | None = None,
    causal_predecessor_id: uuid.UUID | None = None,
    branch_key: str | None = None,
    metadata: dict | None = None,
) -> ProjectEvent:
    event = ProjectEvent(
        project_id=project_id,
        event_type=event_type,
        occurred_at=utcnow(),
        actor_user_id=actor_user_id,
        actor_agent_id=actor_agent_id,
        task_id=task_id,
        document_id=document_id,
        document_revision=document_revision,
        record_type=record_type,
        record_id=record_id,
        prev_version=prev_version,
        new_version=new_version,
        summary=redact_injection_payload(summary),
        discipline=discipline,
        evidence=redact_obj(evidence or []),
        approval_status=approval_status,
        causal_predecessor_id=causal_predecessor_id,
        branch_key=branch_key,
        event_metadata=redact_obj(metadata or {}),
    )
    db.add(event)
    return event


def audit(
    db: Session,
    *,
    organization_id: uuid.UUID,
    action: str,
    resource_type: str,
    project_id: uuid.UUID | None = None,
    actor_user_id: uuid.UUID | None = None,
    resource_id: str | None = None,
    before: dict | None = None,
    after: dict | None = None,
    ip_address: str | None = None,
) -> AuditLog:
    entry = AuditLog(
        organization_id=organization_id,
        project_id=project_id,
        actor_user_id=actor_user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        before=redact_obj(before) if before is not None else None,
        after=redact_obj(after) if after is not None else None,
        ip_address=ip_address,
    )
    db.add(entry)
    return entry


def notify(
    db: Session,
    *,
    user_id: uuid.UUID,
    title: str,
    body: str = "",
    type: str = "info",
    project_id: uuid.UUID | None = None,
    link: str | None = None,
) -> Notification:
    note = Notification(
        user_id=user_id,
        project_id=project_id,
        type=type,
        title=redact_injection_payload(title),
        body=redact_injection_payload(body),
        link=link,
    )
    db.add(note)
    return note
