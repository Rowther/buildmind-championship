from __future__ import annotations

import re
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationAppError
from app.core.permissions import RoleKey
from app.core.security import random_token, sha256_hex
from app.db.base import utcnow
from app.db.session import get_db
from app.models import (
    Invitation,
    Organization,
    OrgMemberRole,
    Project,
    ProjectMember,
    User,
    UserOrganization,
)
from app.schemas.common import (
    InviteAcceptIn,
    InviteCreateIn,
    InviteOut,
    MemberOut,
    MemberUpdateIn,
    OrganizationOut,
    OrgCreateIn,
    OrgUpdateIn,
)
from app.services import events

router = APIRouter(prefix="/orgs", tags=["organizations"])


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:80] or "org"
    return base


def _require_org_role(db: Session, user: User, organization_id: uuid.UUID, *roles: OrgMemberRole) -> OrgMemberRole:
    row = db.execute(
        select(UserOrganization).where(
            UserOrganization.user_id == user.id, UserOrganization.organization_id == organization_id
        )
    ).scalar_one_or_none()
    if row is None:
        raise NotFoundError("Organization not found")
    if roles and row.role not in roles and not user.is_platform_admin:
        raise ForbiddenError("Insufficient organization permissions")
    return row.role


@router.get("", response_model=list[OrganizationOut])
def list_orgs(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[OrganizationOut]:
    rows = db.execute(
        select(Organization)
        .join(UserOrganization, UserOrganization.organization_id == Organization.id)
        .where(UserOrganization.user_id == user.id)
    ).scalars()
    return [OrganizationOut.model_validate(o) for o in rows]


@router.post("", response_model=OrganizationOut)
def create_org(
    payload: OrgCreateIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> OrganizationOut:
    slug = _slugify(payload.name)
    candidate = slug
    i = 1
    while db.execute(select(Organization).where(Organization.slug == candidate)).scalar_one_or_none():
        i += 1
        candidate = f"{slug}-{i}"
    org = Organization(name=payload.name.strip(), slug=candidate, country=payload.country)
    db.add(org)
    db.flush()
    db.add(
        UserOrganization(
            user_id=user.id, organization_id=org.id, role=OrgMemberRole.OWNER if user.is_platform_admin else OrgMemberRole.ADMIN, created_at=utcnow()
        )
    )
    events.audit(
        db,
        organization_id=org.id,
        action="organization.created",
        resource_type="organization",
        resource_id=str(org.id),
        actor_user_id=user.id,
        after={"name": org.name},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(org)
    return OrganizationOut.model_validate(org)


@router.get("/{organization_id}", response_model=OrganizationOut)
def get_org(organization_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> OrganizationOut:
    _require_org_role(db, user, organization_id)
    org = db.get(Organization, organization_id)
    if org is None:
        raise NotFoundError("Organization not found")
    return OrganizationOut.model_validate(org)


@router.patch("/{organization_id}", response_model=OrganizationOut)
def update_org(
    organization_id: uuid.UUID,
    payload: OrgUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrganizationOut:
    _require_org_role(db, user, organization_id, OrgMemberRole.OWNER, OrgMemberRole.ADMIN)
    org = db.get(Organization, organization_id)
    before = {"name": org.name, "country": org.country, "settings": org.settings}
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        setattr(org, key, value)
    events.audit(
        db,
        organization_id=org.id,
        action="organization.updated",
        resource_type="organization",
        resource_id=str(org.id),
        actor_user_id=user.id,
        before=before,
        after=data,
    )
    db.commit()
    db.refresh(org)
    return OrganizationOut.model_validate(org)


@router.get("/{organization_id}/members", response_model=list[MemberOut])
def list_members(organization_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[MemberOut]:
    _require_org_role(db, user, organization_id)
    rows = db.execute(select(UserOrganization).where(UserOrganization.organization_id == organization_id)).scalars()
    return [
        MemberOut(
            user_id=r.user_id,
            full_name=r.user.full_name,
            email=r.user.email,
            role=r.role.value,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.patch("/{organization_id}/members/{member_user_id}", response_model=MemberOut)
def update_member(
    organization_id: uuid.UUID,
    member_user_id: uuid.UUID,
    payload: MemberUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MemberOut:
    _require_org_role(db, user, organization_id, OrgMemberRole.OWNER, OrgMemberRole.ADMIN)
    row = db.execute(
        select(UserOrganization).where(
            UserOrganization.organization_id == organization_id, UserOrganization.user_id == member_user_id
        )
    ).scalar_one_or_none()
    if row is None:
        raise NotFoundError("Member not found")
    try:
        new_role = OrgMemberRole(payload.role)
    except ValueError as exc:
        raise ValidationAppError("Invalid organization role") from exc
    if row.role == OrgMemberRole.OWNER and new_role != OrgMemberRole.OWNER:
        owners = db.execute(
            select(UserOrganization).where(
                UserOrganization.organization_id == organization_id, UserOrganization.role == OrgMemberRole.OWNER
            )
        ).scalars()
        if len(list(owners)) <= 1:
            raise ConflictError("The organization must retain at least one owner")
    before = {"role": row.role.value}
    row.role = new_role
    events.audit(
        db,
        organization_id=organization_id,
        action="organization.member_role_changed",
        resource_type="user_organization",
        resource_id=str(member_user_id),
        actor_user_id=user.id,
        before=before,
        after={"role": new_role.value},
    )
    db.commit()
    db.refresh(row)
    return MemberOut(user_id=row.user_id, full_name=row.user.full_name, email=row.user.email, role=row.role.value, created_at=row.created_at)


@router.delete("/{organization_id}/members/{member_user_id}")
def remove_member(
    organization_id: uuid.UUID, member_user_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict:
    _require_org_role(db, user, organization_id, OrgMemberRole.OWNER, OrgMemberRole.ADMIN)
    row = db.execute(
        select(UserOrganization).where(
            UserOrganization.organization_id == organization_id, UserOrganization.user_id == member_user_id
        )
    ).scalar_one_or_none()
    if row is None:
        raise NotFoundError("Member not found")
    if row.role == OrgMemberRole.OWNER:
        owners = db.execute(
            select(UserOrganization).where(
                UserOrganization.organization_id == organization_id, UserOrganization.role == OrgMemberRole.OWNER
            )
        ).scalars()
        if len(list(owners)) <= 1:
            raise ConflictError("Cannot remove the last organization owner")
    db.delete(row)
    for pm in db.execute(
        select(ProjectMember).where(
            ProjectMember.user_id == member_user_id,
            ProjectMember.project_id.in_(select(Project.id).where(Project.organization_id == organization_id)),
        )
    ).scalars():
        db.delete(pm)
    events.audit(
        db,
        organization_id=organization_id,
        action="organization.member_removed",
        resource_type="user_organization",
        resource_id=str(member_user_id),
        actor_user_id=user.id,
    )
    db.commit()
    return {"ok": True}


@router.post("/{organization_id}/invitations", response_model=InviteOut)
def create_invitation(
    organization_id: uuid.UUID,
    payload: InviteCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InviteOut:
    _require_org_role(db, user, organization_id, OrgMemberRole.OWNER, OrgMemberRole.ADMIN)
    try:
        role = OrgMemberRole(payload.role)
    except ValueError as exc:
        raise ValidationAppError("Invalid organization role") from exc
    project_role = None
    if payload.project_role:
        try:
            project_role = RoleKey(payload.project_role)
        except ValueError as exc:
            raise ValidationAppError("Invalid project role") from exc
    if payload.project_id:
        project = db.get(Project, payload.project_id)
        if project is None or project.organization_id != organization_id:
            raise NotFoundError("Project not found in this organization")
    token = random_token(24)
    invitation = Invitation(
        organization_id=organization_id,
        email=payload.email.lower().strip(),
        role=role,
        project_role=project_role,
        project_id=payload.project_id,
        token_hash=sha256_hex(token),
        invited_by=user.id,
        expires_at=utcnow() + timedelta(days=14),
        created_at=utcnow(),
    )
    db.add(invitation)
    events.audit(
        db,
        organization_id=organization_id,
        action="organization.invitation_created",
        resource_type="invitation",
        actor_user_id=user.id,
        after={"email": invitation.email, "role": role.value},
    )
    db.commit()
    db.refresh(invitation)
    out = InviteOut.model_validate(invitation)
    out.invite_token = token
    return out


@router.get("/{organization_id}/invitations", response_model=list[InviteOut])
def list_invitations(organization_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[InviteOut]:
    _require_org_role(db, user, organization_id, OrgMemberRole.OWNER, OrgMemberRole.ADMIN)
    rows = db.execute(select(Invitation).where(Invitation.organization_id == organization_id)).scalars()
    return [InviteOut.model_validate(r) for r in rows]


@router.post("/invitations/accept", response_model=dict)
def accept_invitation(payload: InviteAcceptIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    invitation = db.execute(
        select(Invitation).where(Invitation.token_hash == sha256_hex(payload.token), Invitation.accepted_at.is_(None))
    ).scalar_one_or_none()
    if invitation is None or invitation.expires_at < utcnow():
        raise ValidationAppError("Invitation is invalid or expired")
    if invitation.email.lower() != user.email.lower():
        raise ForbiddenError("This invitation was issued for a different email address")
    existing = db.execute(
        select(UserOrganization).where(
            UserOrganization.user_id == user.id, UserOrganization.organization_id == invitation.organization_id
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(
            UserOrganization(
                user_id=user.id, organization_id=invitation.organization_id, role=invitation.role, created_at=utcnow()
            )
        )
    if invitation.project_id and invitation.project_role:
        member = db.execute(
            select(ProjectMember).where(ProjectMember.project_id == invitation.project_id, ProjectMember.user_id == user.id)
        ).scalar_one_or_none()
        if member is None:
            db.add(ProjectMember(project_id=invitation.project_id, user_id=user.id, role=invitation.project_role))
    invitation.accepted_at = utcnow()
    db.commit()
    return {"ok": True, "organization_id": str(invitation.organization_id)}
