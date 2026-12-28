from __future__ import annotations

import re
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user
from app.core.config import get_settings
from app.core.errors import ConflictError, UnauthorizedError, ValidationAppError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    hash_password,
    random_token,
    sha256_hex,
    verify_password,
)
from app.db.base import utcnow
from app.db.session import get_db
from app.models import (
    Invitation,
    Organization,
    OrgMemberRole,
    PasswordReset,
    Project,
    ProjectMember,
    User,
    UserOrganization,
    UserSession,
)
from app.schemas.common import (
    BootstrapIn,
    ChangePasswordIn,
    ForgotPasswordIn,
    LoginIn,
    MeContextOut,
    OrganizationOut,
    RegisterIn,
    ResetPasswordIn,
    SessionOut,
    TokenOut,
    UserOut,
)
from app.services import events

router = APIRouter(prefix="/auth", tags=["auth"])


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:80] or "org"
    return base


def _unique_slug(db: Session, name: str) -> str:
    slug = _slugify(name)
    candidate = slug
    i = 1
    while db.execute(select(Organization).where(Organization.slug == candidate)).scalar_one_or_none():
        i += 1
        candidate = f"{slug}-{i}"
    return candidate


def _set_session_cookies(response: Response, access: str, refresh_signed: str) -> None:
    settings = get_settings()
    response.set_cookie(
        settings.cookie_name,
        access,
        httponly=True,
        samesite=settings.cookie_samesite,
        secure=settings.cookie_secure,
        max_age=settings.access_token_expire_minutes * 60,
        path="/",
    )
    response.set_cookie(
        f"{settings.cookie_name}_refresh",
        refresh_signed,
        httponly=True,
        samesite=settings.cookie_samesite,
        secure=settings.cookie_secure,
        max_age=settings.refresh_token_expire_days * 86400,
        path="/api/v1/auth",
    )


def _issue_tokens(db: Session, user: User, request: Request, response: Response) -> TokenOut:
    settings = get_settings()
    org = db.execute(
        select(UserOrganization.organization_id).where(UserOrganization.user_id == user.id).limit(1)
    ).scalar_one_or_none()
    access = create_access_token(user_id=str(user.id), org_id=str(org) if org else None)
    raw_refresh, signed_refresh, expires = create_refresh_token(user_id=str(user.id))
    db.add(
        UserSession(
            user_id=user.id,
            refresh_jti=str(u := uuid.uuid4()),
            expires_at=expires,
            user_agent=(request.headers.get("user-agent") or "")[:300],
            ip_address=get_client_ip(request),
        )
    )
    user.last_login_at = utcnow()
    db.commit()
    _set_session_cookies(response, access, signed_refresh)
    return TokenOut(access_token=access, user=UserOut.model_validate(user))


@router.get("/bootstrap-status")
def bootstrap_status(db: Session = Depends(get_db)) -> dict:
    user_count = db.execute(select(func.count(User.id))).scalar_one()
    return {"bootstrapped": user_count > 0, "user_count": user_count}


@router.post("/bootstrap", response_model=TokenOut)
def bootstrap(payload: BootstrapIn, request: Request, response: Response, db: Session = Depends(get_db)) -> TokenOut:
    user_count = db.execute(select(func.count(User.id))).scalar_one()
    if user_count > 0:
        raise ConflictError("The platform has already been bootstrapped. Use an invitation instead.")
    user = User(
        email=payload.email.lower().strip(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_platform_admin=True,
    )
    db.add(user)
    db.flush()
    org = Organization(name=payload.organization_name.strip(), slug=_unique_slug(db, payload.organization_name), country="AE")
    db.add(org)
    db.flush()
    db.add(UserOrganization(user_id=user.id, organization_id=org.id, role=OrgMemberRole.OWNER, created_at=utcnow()))
    events.audit(
        db,
        organization_id=org.id,
        action="platform.bootstrap",
        resource_type="organization",
        resource_id=str(org.id),
        actor_user_id=user.id,
        after={"organization": org.name},
        ip_address=get_client_ip(request),
    )
    return _issue_tokens(db, user, request, response)


@router.post("/register", response_model=TokenOut)
def register(payload: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)) -> TokenOut:
    email = payload.email.lower().strip()
    if db.execute(select(User).where(User.email == email)).scalar_one_or_none():
        raise ConflictError("An account with this email already exists")
    invitation = None
    if payload.invite_token:
        invitation = db.execute(
            select(Invitation).where(
                Invitation.token_hash == sha256_hex(payload.invite_token),
                Invitation.accepted_at.is_(None),
            )
        ).scalar_one_or_none()
        if invitation is None or invitation.expires_at < utcnow():
            raise ValidationAppError("Invitation is invalid or expired")
        if invitation.email.lower() != email:
            raise ValidationAppError("This invitation was issued for a different email address")
    user_count = db.execute(select(func.count(User.id))).scalar_one()
    if user_count > 0 and invitation is None:
        raise UnauthorizedError("Registration requires a valid invitation")
    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_platform_admin=user_count == 0,
    )
    db.add(user)
    db.flush()
    if invitation is not None:
        db.add(
            UserOrganization(
                user_id=user.id,
                organization_id=invitation.organization_id,
                role=invitation.role,
                created_at=utcnow(),
            )
        )
        invitation.accepted_at = utcnow()
        if invitation.project_id and invitation.project_role:
            from app.core.permissions import RoleKey

            existing = db.execute(
                select(ProjectMember).where(
                    ProjectMember.project_id == invitation.project_id, ProjectMember.user_id == user.id
                )
            ).scalar_one_or_none()
            if existing is None:
                db.add(ProjectMember(project_id=invitation.project_id, user_id=user.id, role=invitation.project_role))
    if invitation is not None:
        events.audit(
            db,
            organization_id=invitation.organization_id,
            action="auth.register",
            resource_type="user",
            resource_id=str(user.id),
            actor_user_id=user.id,
            ip_address=get_client_ip(request),
        )
    return _issue_tokens(db, user, request, response)


@router.post("/login", response_model=TokenOut)
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)) -> TokenOut:
    user = db.execute(select(User).where(User.email == payload.email.lower().strip())).scalar_one_or_none()
    if user is None or not verify_password(user.password_hash, payload.password):
        raise UnauthorizedError("Invalid email or password")
    if not user.is_active:
        raise UnauthorizedError("Account is deactivated")
    org_id = db.execute(
        select(UserOrganization.organization_id).where(UserOrganization.user_id == user.id).limit(1)
    ).scalar_one_or_none()
    if org_id is not None:
        events.audit(
            db,
            organization_id=org_id,
            action="auth.login",
            resource_type="user",
            resource_id=str(user.id),
            actor_user_id=user.id,
            after={"email": user.email},
            ip_address=get_client_ip(request),
        )
    return _issue_tokens(db, user, request, response)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    settings = get_settings()
    response.delete_cookie(settings.cookie_name, path="/")
    response.delete_cookie(f"{settings.cookie_name}_refresh", path="/api/v1/auth")
    return {"ok": True}


@router.get("/me", response_model=MeContextOut)
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> MeContextOut:
    orgs = db.execute(
        select(Organization)
        .join(UserOrganization, UserOrganization.organization_id == Organization.id)
        .where(UserOrganization.user_id == user.id)
    ).scalars()
    org_models = [OrganizationOut.model_validate(o) for o in orgs]
    org_ids = [o.id for o in orgs]
    project_count = 0
    if org_ids:
        project_count = db.execute(
            select(func.count(Project.id)).where(Project.organization_id.in_(org_ids))
        ).scalar_one()
        member_projects = db.execute(select(func.count(ProjectMember.id)).where(ProjectMember.user_id == user.id)).scalar_one()
        project_count = max(project_count, member_projects)
    return MeContextOut(user=UserOut.model_validate(user), organizations=org_models, project_count=project_count)


@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[SessionOut]:
    rows = db.execute(
        select(UserSession).where(UserSession.user_id == user.id).order_by(UserSession.created_at.desc()).limit(50)
    ).scalars()
    return [SessionOut.model_validate(r) for r in rows]


@router.delete("/sessions/{session_id}")
def revoke_session(
    session_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict:
    row = db.get(UserSession, session_id)
    if row is None or row.user_id != user.id:
        raise UnauthorizedError("Session not found")
    row.revoked_at = utcnow()
    db.commit()
    return {"ok": True}


@router.post("/password/change")
def change_password(
    payload: ChangePasswordIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict:
    if not verify_password(user.password_hash, payload.current_password):
        raise UnauthorizedError("Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"ok": True}


@router.post("/password/forgot")
def forgot_password(payload: ForgotPasswordIn, db: Session = Depends(get_db)) -> dict:
    user = db.execute(select(User).where(User.email == payload.email.lower().strip())).scalar_one_or_none()
    if user is None:
        return {"ok": True, "reset_token": None}
    token = random_token(32)
    db.add(
        PasswordReset(
            user_id=user.id,
            token_hash=sha256_hex(token),
            expires_at=utcnow() + timedelta(hours=2),
            created_at=utcnow(),
        )
    )
    db.commit()
    settings = get_settings()
    if settings.environment == "development":
        return {"ok": True, "reset_token": token}
    return {"ok": True, "reset_token": None}


@router.post("/password/reset")
def reset_password(payload: ResetPasswordIn, response: Response, db: Session = Depends(get_db)) -> dict:
    row = db.execute(
        select(PasswordReset).where(PasswordReset.token_hash == sha256_hex(payload.token), PasswordReset.used_at.is_(None))
    ).scalar_one_or_none()
    if row is None or row.expires_at < utcnow():
        raise ValidationAppError("Reset token is invalid or expired")
    user = db.get(User, row.user_id)
    if user is None:
        raise ValidationAppError("Reset token is invalid")
    user.password_hash = hash_password(payload.new_password)
    row.used_at = utcnow()
    db.commit()
    return {"ok": True}
