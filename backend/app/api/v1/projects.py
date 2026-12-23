from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, get_project, project_ctx, require
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationAppError
from app.core.permissions import Cap, RoleKey
from app.db.base import utcnow
from app.db.session import get_db
from app.models import OrgMemberRole, Project, ProjectAgent, ProjectEventKind, ProjectMember, User, UserOrganization
from app.schemas.common import (
    MemberOut,
    ProjectCreateIn,
    ProjectMemberIn,
    ProjectMemberOut,
    ProjectOut,
    ProjectUpdateIn,
)
from app.services import agents as agents_service
from app.services import events, rbac

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectOut])
def list_projects(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[ProjectOut]:
    org_ids = db.execute(select(UserOrganization.organization_id).where(UserOrganization.user_id == user.id)).scalars()
    org_ids = list(org_ids)
    projects: dict[uuid.UUID, Project] = {}
    if org_ids:
        for p in db.execute(select(Project).where(Project.organization_id.in_(org_ids))).scalars():
            projects[p.id] = p
    for pm in db.execute(select(ProjectMember).where(ProjectMember.user_id == user.id)).scalars():
        project = db.get(Project, pm.project_id)
        if project is not None:
            projects[project.id] = project
    if user.is_platform_admin:
        for p in db.execute(select(Project)).scalars():
            projects[p.id] = p
    return [ProjectOut.model_validate(p) for p in projects.values()]


@router.post("", response_model=ProjectOut)
def create_project(
    payload: ProjectCreateIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ProjectOut:
    org = db.get(UserOrganization, db.execute(
        select(UserOrganization.id).where(
            UserOrganization.user_id == user.id, UserOrganization.organization_id == payload.organization_id
        )
    ).scalar_one_or_none() or uuid.uuid4())
    if org is None and not user.is_platform_admin:
        raise ForbiddenError("You are not a member of this organization")
    if org is not None and org.role not in {OrgMemberRole.OWNER, OrgMemberRole.ADMIN} and not user.is_platform_admin:
        raise ForbiddenError("Only organization owners and administrators can create projects")
    existing = db.execute(
        select(Project).where(Project.organization_id == payload.organization_id, Project.code == payload.code)
    ).scalar_one_or_none()
    if existing is not None:
        raise ConflictError("A project with this code already exists in the organization")
    project = Project(
        organization_id=payload.organization_id,
        name=payload.name.strip(),
        code=payload.code.strip().upper(),
        description=payload.description,
        contract_value=payload.contract_value,
        currency=payload.currency,
        start_date=payload.start_date,
        end_date=payload.end_date,
        client_name=payload.client_name,
        contractor_name=payload.contractor_name,
        consultant_name=payload.consultant_name,
        location=payload.location,
        contract_type=payload.contract_type,
        created_by=user.id,
    )
    db.add(project)
    db.flush()
    db.add(ProjectMember(project_id=project.id, user_id=user.id, role=RoleKey.PROJECT_MANAGER))
    agents_service.ensure_personal_agent(db, project, user)
    from app.services import approvals as approvals_service

    approvals_service.ensure_default_chains(db, project)
    events.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.SETTINGS_CHANGED.value,
        summary=f"Project created: {project.name} ({project.code})",
        actor_user_id=user.id,
        record_type="project",
        record_id=str(project.id),
    )
    events.audit(
        db,
        organization_id=project.organization_id,
        action="project.created",
        resource_type="project",
        resource_id=str(project.id),
        project_id=project.id,
        actor_user_id=user.id,
        after={"name": project.name, "code": project.code},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(project)
    return ProjectOut.model_validate(project)


@router.get("/{project_id}", response_model=ProjectOut)
def get_project_detail(ctx: dict = require(Cap.PROJECT_VIEW)) -> ProjectOut:
    return ProjectOut.model_validate(ctx["project"])


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(payload: ProjectUpdateIn, ctx: dict = require(Cap.PROJECT_MANAGE)) -> ProjectOut:
    project: Project = ctx["project"]
    db: Session = ctx["db"]
    user: User = ctx["user"]
    data = payload.model_dump(exclude_unset=True)
    if "status" in data and payload.status is not None:
        from app.models import ProjectStatus

        try:
            project.status = ProjectStatus(payload.status)
        except Exception as exc:
            raise ValidationAppError("Invalid project status") from exc
        data.pop("status")
    if data.get("code"):
        data["code"] = data["code"].upper()
    before = {k: str(getattr(project, k)) for k in data.keys()}
    for key, value in data.items():
        setattr(project, key, value)
    events.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.SETTINGS_CHANGED.value,
        summary="Project settings updated",
        actor_user_id=user.id,
        record_type="project",
        record_id=str(project.id),
        prev_version=str(before),
        new_version=str(data),
    )
    db.commit()
    db.refresh(project)
    return ProjectOut.model_validate(project)


@router.get("/{project_id}/members", response_model=list[ProjectMemberOut])
def list_project_members(ctx: dict = require(Cap.TEAM_VIEW)) -> list[ProjectMemberOut]:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    rows = db.execute(select(ProjectMember).where(ProjectMember.project_id == project.id)).scalars()
    return [
        ProjectMemberOut(user_id=r.user_id, full_name=r.user.full_name, email=r.user.email, role=r.role.value, created_at=r.created_at)
        for r in rows
    ]


@router.post("/{project_id}/members", response_model=ProjectMemberOut)
def add_project_member(payload: ProjectMemberIn, ctx: dict = require(Cap.TEAM_MANAGE)) -> ProjectMemberOut:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    target = db.get(User, payload.user_id)
    if target is None:
        raise NotFoundError("User not found in this platform")
    member_of_org = db.execute(
        select(UserOrganization).where(
            UserOrganization.user_id == payload.user_id, UserOrganization.organization_id == project.organization_id
        )
    ).scalar_one_or_none()
    if member_of_org is None:
        raise ValidationAppError("The user must belong to the organization before being added to a project")
    try:
        role = RoleKey(payload.role)
    except ValueError as exc:
        raise ValidationAppError("Invalid project role") from exc
    existing = db.execute(
        select(ProjectMember).where(ProjectMember.project_id == project.id, ProjectMember.user_id == payload.user_id)
    ).scalar_one_or_none()
    if existing is not None:
        raise ConflictError("User is already a member of this project")
    member = ProjectMember(project_id=project.id, user_id=payload.user_id, role=role)
    db.add(member)
    agents_service.ensure_personal_agent(db, project, target)
    events.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.MEMBER_JOINED.value,
        summary=f"{target.full_name} added as {role.value}",
        actor_user_id=user.id,
        record_type="project_member",
        record_id=str(payload.user_id),
        metadata={"role": role.value},
    )
    db.commit()
    db.refresh(member)
    return ProjectMemberOut(user_id=member.user_id, full_name=target.full_name, email=target.email, role=role.value, created_at=member.created_at)


@router.patch("/{project_id}/members/{member_user_id}", response_model=ProjectMemberOut)
def change_project_member_role(
    member_user_id: uuid.UUID, payload: ProjectMemberIn, ctx: dict = require(Cap.TEAM_MANAGE)
) -> ProjectMemberOut:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    actor: User = ctx["user"]
    member = db.execute(
        select(ProjectMember).where(ProjectMember.project_id == project.id, ProjectMember.user_id == member_user_id)
    ).scalar_one_or_none()
    if member is None:
        raise NotFoundError("Project member not found")
    try:
        role = RoleKey(payload.role)
    except ValueError as exc:
        raise ValidationAppError("Invalid project role") from exc
    before = member.role.value
    member.role = role
    events.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.MEMBER_ROLE_CHANGED.value,
        summary=f"{member.user.full_name} role changed to {role.value}",
        actor_user_id=actor.id,
        record_type="project_member",
        record_id=str(member_user_id),
        prev_version=before,
        new_version=role.value,
    )
    db.commit()
    db.refresh(member)
    return ProjectMemberOut(
        user_id=member.user_id, full_name=member.user.full_name, email=member.user.email, role=role.value, created_at=member.created_at
    )


@router.delete("/{project_id}/members/{member_user_id}")
def remove_project_member(member_user_id: uuid.UUID, ctx: dict = require(Cap.TEAM_MANAGE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    member = db.execute(
        select(ProjectMember).where(ProjectMember.project_id == project.id, ProjectMember.user_id == member_user_id)
    ).scalar_one_or_none()
    if member is None:
        raise NotFoundError("Project member not found")
    db.delete(member)
    for agent in db.execute(
        select(ProjectAgent).where(ProjectAgent.project_id == project.id, ProjectAgent.owner_user_id == member_user_id)
    ).scalars():
        from app.models import AgentStatus

        agent.status = AgentStatus.RETIRED
    db.commit()
    return {"ok": True}


@router.get("/{project_id}/roles")
def list_roles(ctx: dict = require(Cap.TEAM_VIEW)) -> dict:
    return {
        "roles": [{"key": r.value, "name": r.value.replace("_", " ").title()} for r in RoleKey],
        "your_roles": [r.value for r in ctx["roles"]],
        "your_capabilities": sorted(c.value for c in ctx["capabilities"]),
    }
