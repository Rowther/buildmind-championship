from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ForbiddenError, ValidationAppError
from app.core.permissions import Cap, RoleKey
from app.db.base import utcnow
from app.models import (
    ApprovalChain,
    ApprovalChainStep,
    ApprovalDecision,
    ApprovalRequest,
    ApprovalRequestType,
    ApprovalStatus,
    DecisionOutcome,
    Project,
    ProjectEventKind,
    ProjectMember,
    User,
)
from app.services import events, rbac


DEFAULT_CHAINS: dict[str, list[tuple[str, RoleKey]]] = {
    ApprovalRequestType.BOQ_ADJUSTMENT.value: [
        ("Quantity Surveyor review", RoleKey.QS),
        ("Senior Quantity Surveyor approval", RoleKey.SENIOR_QS),
        ("Resident Engineer endorsement", RoleKey.RESIDENT_ENGINEER),
    ],
    ApprovalRequestType.VARIATION.value: [
        ("Quantity Surveyor assessment", RoleKey.QS),
        ("Senior Quantity Surveyor approval", RoleKey.SENIOR_QS),
        ("Consultant approval", RoleKey.CONSULTANT),
        ("Resident Engineer endorsement", RoleKey.RESIDENT_ENGINEER),
    ],
    ApprovalRequestType.PAYMENT_CERTIFICATE.value: [
        ("Senior Quantity Surveyor certification", RoleKey.SENIOR_QS),
        ("Consultant approval", RoleKey.CONSULTANT),
        ("Resident Engineer certification", RoleKey.RESIDENT_ENGINEER),
    ],
    ApprovalRequestType.DRAWING_REVISION.value: [
        ("Document Controller verification", RoleKey.DOCUMENT_CONTROLLER),
        ("Consultant approval", RoleKey.CONSULTANT),
    ],
    ApprovalRequestType.CLAIM.value: [
        ("Quantity Surveyor assessment", RoleKey.QS),
        ("Consultant review", RoleKey.CONSULTANT),
        ("Resident Engineer endorsement", RoleKey.RESIDENT_ENGINEER),
    ],
    ApprovalRequestType.AGENT_PROPOSAL.value: [
        ("Supervisor review", RoleKey.SUPERVISOR),
    ],
    ApprovalRequestType.DOCUMENT_DELETE.value: [
        ("Document Controller review", RoleKey.DOCUMENT_CONTROLLER),
        ("Supervisor approval", RoleKey.SUPERVISOR),
    ],
    ApprovalRequestType.CONFIG_CHANGE.value: [
        ("Supervisor approval", RoleKey.SUPERVISOR),
    ],
}


def ensure_default_chain(db: Session, project: Project, request_type: str) -> ApprovalChain:
    chain = db.execute(
        select(ApprovalChain).where(
            ApprovalChain.project_id == project.id,
            ApprovalChain.request_type == request_type,
            ApprovalChain.is_default.is_(True),
        )
    ).scalar_one_or_none()
    if chain is not None:
        return chain
    chain = ApprovalChain(
        project_id=project.id,
        name=f"Default {request_type.replace('_', ' ')} chain",
        request_type=request_type,
        is_default=True,
    )
    db.add(chain)
    db.flush()
    steps = DEFAULT_CHAINS.get(request_type) or [("Supervisor approval", RoleKey.SUPERVISOR)]
    for order, (name, role) in enumerate(steps, start=1):
        db.add(
            ApprovalChainStep(
                chain_id=chain.id,
                step_order=order,
                name=name,
                role_required=role.value,
                min_role_rank=rbac.role_rank(role),
            )
        )
    db.flush()
    return chain


def ensure_default_chains(db: Session, project: Project) -> list[ApprovalChain]:
    return [ensure_default_chain(db, project, rt) for rt in DEFAULT_CHAINS]


def chain_steps(db: Session, chain_id: uuid.UUID) -> list[ApprovalChainStep]:
    return list(
        db.execute(
            select(ApprovalChainStep).where(ApprovalChainStep.chain_id == chain_id).order_by(ApprovalChainStep.step_order)
        ).scalars()
    )


def create_request(
    db: Session,
    *,
    project: Project,
    request_type: ApprovalRequestType,
    title: str,
    description: str = "",
    requester: User | None = None,
    requester_agent_id: uuid.UUID | None = None,
    source_record_type: str | None = None,
    source_record_id: uuid.UUID | None = None,
    previous_values: dict | None = None,
    proposed_values: dict | None = None,
    evidence: list | None = None,
    submit: bool = True,
) -> ApprovalRequest:
    chain = ensure_default_chain(db, project, request_type.value)
    request = ApprovalRequest(
        project_id=project.id,
        request_type=request_type,
        title=title,
        description=description,
        status=ApprovalStatus.SUBMITTED if submit else ApprovalStatus.DRAFT,
        chain_id=chain.id,
        current_step=1 if submit else 0,
        requester_user_id=requester.id if requester else None,
        requester_agent_id=requester_agent_id,
        source_record_type=source_record_type,
        source_record_id=source_record_id,
        previous_values=previous_values or {},
        proposed_values=proposed_values or {},
        evidence=evidence or [],
        submitted_at=utcnow() if submit else None,
    )
    db.add(request)
    db.flush()
    if submit:
        _notify_step_reviewers(db, project, request, chain)
        events.record_event(
            db,
            project_id=project.id,
            event_type=ProjectEventKind.APPROVAL_SUBMITTED.value,
            summary=f"Approval requested: {title}",
            actor_user_id=requester.id if requester else None,
            actor_agent_id=requester_agent_id,
            record_type=source_record_type,
            record_id=str(source_record_id) if source_record_id else None,
            approval_status=request.status.value,
            metadata={"request_type": request_type.value, "approval_request_id": str(request.id)},
        )
        events.audit(
            db,
            organization_id=project.organization_id,
            action="approval.submitted",
            resource_type="approval_request",
            resource_id=str(request.id),
            project_id=project.id,
            actor_user_id=requester.id if requester else None,
            after={"requester_agent_id": str(requester_agent_id) if requester_agent_id else None, "title": title, "request_type": request_type.value},
        )
    db.flush()
    return request


def _reviewer_candidates(db: Session, project: Project, role_required: str) -> list[uuid.UUID]:
    rows = db.execute(
        select(ProjectMember).where(ProjectMember.project_id == project.id, ProjectMember.role == RoleKey(role_required))
    ).scalars()
    candidates = [r.user_id for r in rows]
    if candidates:
        return candidates
    fallback_roles = {
        RoleKey.QS: [RoleKey.SENIOR_QS, RoleKey.SUPERVISOR],
        RoleKey.SENIOR_QS: [RoleKey.SUPERVISOR],
        RoleKey.CONSULTANT: [RoleKey.SUPERVISOR],
        RoleKey.RESIDENT_ENGINEER: [RoleKey.SUPERVISOR],
        RoleKey.DOCUMENT_CONTROLLER: [RoleKey.SUPERVISOR],
        RoleKey.SUPERVISOR: [RoleKey.PROJECT_MANAGER],
    }.get(RoleKey(role_required), [])
    for role in fallback_roles:
        rows = db.execute(
            select(ProjectMember).where(ProjectMember.project_id == project.id, ProjectMember.role == role)
        ).scalars()
        candidates = [r.user_id for r in rows]
        if candidates:
            return candidates
    from app.models import UserOrganization, OrgMemberRole

    admins = db.execute(
        select(UserOrganization).where(
            UserOrganization.organization_id == project.organization_id,
            UserOrganization.role.in_([OrgMemberRole.OWNER, OrgMemberRole.ADMIN]),
        )
    ).scalars()
    return [a.user_id for a in admins]


def _notify_step_reviewers(db: Session, project: Project, request: ApprovalRequest, chain: ApprovalChain) -> None:
    steps = chain_steps(db, chain.id)
    step = next((s for s in steps if s.step_order == request.current_step), None)
    if step is None:
        return
    for user_id in _reviewer_candidates(db, project, step.role_required):
        if request.requester_user_id and user_id == request.requester_user_id:
            continue
        events.notify(
            db,
            user_id=user_id,
            title=f"Approval required: {request.title}",
            body=request.description or f"Step {request.current_step}: {step.name}",
            type="approval",
            project_id=project.id,
            link=f"/approvals?project_id={project.id}",
        )


def current_step(db: Session, request: ApprovalRequest) -> ApprovalChainStep | None:
    if request.chain_id is None:
        return None
    steps = chain_steps(db, request.chain_id)
    return next((s for s in steps if s.step_order == request.current_step), None)


def can_review(db: Session, user: User, project: Project, request: ApprovalRequest) -> bool:
    if user.is_platform_admin:
        return True
    if request.requester_user_id == user.id:
        return False
    if request.requester_agent_id is not None:
        agent_owner = getattr(request, "_agent_owner", None)
        if agent_owner is not None and agent_owner == user.id:
            return False
    roles = set(rbac.effective_role_keys(db, user, project))
    caps = rbac.effective_capabilities(db, user, project)
    if not ({Cap.APPROVALS_REVIEW, Cap.APPROVALS_DECIDE} & caps):
        return False
    step = current_step(db, request)
    if step is None:
        return False
    required = RoleKey(step.role_required)
    if required in roles:
        return True
    return rbac.highest_role_rank(list(roles)) >= rbac.role_rank(required) and Cap.SUPERVISOR_CONSOLE in caps


def decide(
    db: Session,
    *,
    project: Project,
    request: ApprovalRequest,
    reviewer: User,
    outcome: DecisionOutcome,
    comment: str = "",
    seen_version: int | None = None,
) -> ApprovalRequest:
    if request.status in {ApprovalStatus.APPROVED, ApprovalStatus.REJECTED, ApprovalStatus.CANCELLED}:
        raise ConflictError("This approval request is already closed")
    if request.status == ApprovalStatus.DRAFT:
        raise ValidationAppError("Approval request has not been submitted")
    if request.requester_user_id and request.requester_user_id == reviewer.id:
        raise ForbiddenError("A requester cannot decide their own approval request")
    if not can_review(db, reviewer, project, request):
        raise ForbiddenError("You are not authorized to review this approval request")
    if seen_version is not None and seen_version != request.record_version:
        raise ConflictError(
            "This request was modified since you loaded it. Reload before deciding.",
            details={"current_version": request.record_version, "your_version": seen_version},
        )

    step = current_step(db, request)
    reviewer_role = sorted(rbac.effective_role_keys(db, reviewer, project), key=rbac.role_rank)[-1]
    db.add(
        ApprovalDecision(
            request_id=request.id,
            project_id=project.id,
            step_order=request.current_step,
            reviewer_user_id=reviewer.id,
            reviewer_role=reviewer_role.value if hasattr(reviewer_role, "value") else str(reviewer_role),
            outcome=outcome,
            comment=comment,
            record_version_seen=request.record_version,
        )
    )
    request.record_version += 1

    if outcome == DecisionOutcome.REJECT:
        request.status = ApprovalStatus.REJECTED
        request.decided_at = utcnow()
    elif outcome == DecisionOutcome.REQUEST_CHANGES:
        request.status = ApprovalStatus.CHANGES_REQUESTED
        request.decided_at = utcnow()
    else:
        steps = chain_steps(db, request.chain_id) if request.chain_id else []
        if request.current_step >= len(steps):
            request.status = ApprovalStatus.APPROVED
            request.decided_at = utcnow()
        else:
            request.status = ApprovalStatus.UNDER_REVIEW
            request.current_step += 1
            if request.chain_id:
                chain = db.get(ApprovalChain, request.chain_id)
                _notify_step_reviewers(db, project, request, chain)

    if request.requester_user_id:
        events.notify(
            db,
            user_id=request.requester_user_id,
            title=f"Approval {request.status.value}: {request.title}",
            body=comment or f"Decision by {reviewer.full_name}",
            type="approval",
            project_id=project.id,
            link=f"/approvals?project_id={project.id}",
        )
    events.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.APPROVAL_DECIDED.value,
        summary=f"Approval {outcome.value}: {request.title}",
        actor_user_id=reviewer.id,
        record_type=request.source_record_type,
        record_id=str(request.source_record_id) if request.source_record_id else None,
        approval_status=request.status.value,
        metadata={
            "approval_request_id": str(request.id),
            "outcome": outcome.value,
            "step": request.current_step,
            "decision": comment,
        },
    )
    events.audit(
        db,
        organization_id=project.organization_id,
        action=f"approval.{outcome.value}",
        resource_type="approval_request",
        resource_id=str(request.id),
        project_id=project.id,
        actor_user_id=reviewer.id,
        after={"title": request.title, "outcome": outcome.value, "status": request.status.value, "comment": comment[:200]},
    )
    db.flush()
    return request


def pending_for_user(db: Session, project: Project, user: User) -> list[ApprovalRequest]:
    requests = db.execute(
        select(ApprovalRequest)
        .where(
            ApprovalRequest.project_id == project.id,
            ApprovalRequest.status.in_(
                [ApprovalStatus.SUBMITTED, ApprovalStatus.UNDER_REVIEW]
            ),
        )
        .order_by(ApprovalRequest.submitted_at)
    ).scalars()
    return [r for r in requests if can_review(db, user, project, r)]
