from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ForbiddenError
from app.core.permissions import Cap, RoleKey, capabilities_for_roles, role_rank
from app.models import OrgMemberRole, Project, ProjectMember, User, UserOrganization


def org_role_for(db: Session, user_id: uuid.UUID, organization_id: uuid.UUID) -> OrgMemberRole | None:
    row = db.execute(
        select(UserOrganization).where(
            UserOrganization.user_id == user_id,
            UserOrganization.organization_id == organization_id,
        )
    ).scalar_one_or_none()
    return row.role if row else None


def org_roles(db: Session, user_id: uuid.UUID) -> dict[uuid.UUID, OrgMemberRole]:
    rows = db.execute(select(UserOrganization).where(UserOrganization.user_id == user_id)).scalars()
    return {r.organization_id: r.role for r in rows}


def project_role_for(db: Session, user_id: uuid.UUID, project_id: uuid.UUID) -> RoleKey | None:
    row = db.execute(
        select(ProjectMember).where(
            ProjectMember.user_id == user_id, ProjectMember.project_id == project_id
        )
    ).scalar_one_or_none()
    return row.role if row else None


def effective_role_keys(
    db: Session, user: User, project: Project
) -> list[RoleKey]:
    roles: list[RoleKey] = []
    org_role = org_role_for(db, user.id, project.organization_id)
    if org_role == OrgMemberRole.OWNER:
        roles.append(RoleKey.ORG_OWNER)
    elif org_role == OrgMemberRole.ADMIN:
        roles.append(RoleKey.ORG_ADMIN)
    proj_role = project_role_for(db, user.id, project.id)
    if proj_role:
        roles.append(proj_role)
    elif org_role is not None:
        roles.append(RoleKey.READ_ONLY_AUDITOR)
    return roles


def effective_capabilities(db: Session, user: User, project: Project) -> set[Cap]:
    if user.is_platform_admin:
        return set(Cap)
    return capabilities_for_roles(effective_role_keys(db, user, project))


def has_capability(db: Session, user: User, project: Project, cap: Cap) -> bool:
    if user.is_platform_admin:
        return True
    if cap == Cap.PROJECT_VIEW:
        return bool(effective_role_keys(db, user, project))
    return cap in effective_capabilities(db, user, project)


def require_capability(db: Session, user: User, project: Project, cap: Cap) -> None:
    if not has_capability(db, user, project, cap):
        raise ForbiddenError(f"Missing required capability: {cap.value}")


def highest_role_rank(roles: list[RoleKey]) -> int:
    return max((role_rank(r) for r in roles), default=-1)
