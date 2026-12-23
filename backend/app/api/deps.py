from __future__ import annotations

import uuid

import jwt
from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ForbiddenError, UnauthorizedError
from app.core.permissions import Cap
from app.core.security import decode_token
from app.db.session import get_db
from app.models import Project, User
from app.services import rbac


def get_client_ip(request: Request) -> str | None:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else None


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    settings = get_settings()
    token = None
    auth = request.headers.get("authorization")
    if auth and auth.lower().startswith("bearer "):
        token = auth[7:].strip()
    if not token:
        token = request.cookies.get(settings.cookie_name)
    if not token:
        raise UnauthorizedError("Authentication required")
    try:
        payload = decode_token(token)
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedError("Session expired") from exc
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("Invalid session") from exc
    if payload.get("typ") != "access":
        raise UnauthorizedError("Invalid token type")
    user = db.get(User, uuid.UUID(payload["sub"]))
    if user is None or not user.is_active:
        raise UnauthorizedError("Account is not active")
    return user


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    try:
        return get_current_user(request, db)
    except UnauthorizedError:
        return None


def get_project(project_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise ForbiddenError("Project not found or access denied")
    if not rbac.effective_role_keys(db, user, project):
        raise ForbiddenError("Project not found or access denied")
    return project


def project_ctx(
    project: Project = Depends(get_project),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    roles = rbac.effective_role_keys(db, user, project)
    caps = rbac.effective_capabilities(db, user, project)
    return {"project": project, "user": user, "db": db, "roles": roles, "capabilities": caps}


def require(cap: Cap):
    def _dep(ctx: dict = Depends(project_ctx)) -> dict:
        if cap not in ctx["capabilities"] and not ctx["user"].is_platform_admin:
            raise ForbiddenError(f"Missing required capability: {cap.value}")
        return ctx

    return Depends(_dep)


def org_access(organization_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.is_platform_admin:
        return None
    role = rbac.org_role_for(db, user.id, organization_id)
    if role is None:
        raise ForbiddenError("Organization not found or access denied")
    return role
