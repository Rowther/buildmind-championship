from __future__ import annotations

import uuid

from sqlalchemy import select

from app.core.security import create_access_token, hash_password
from app.models import Organization, OrgMemberRole, User, UserOrganization


def _make_user_row(db, *, with_org: Organization | None = None, role: OrgMemberRole = OrgMemberRole.MEMBER) -> User:
    user = User(
        email=f"ghost{uuid.uuid4().hex[:8]}@buildmind.dev",
        full_name="Ghost User",
        password_hash=hash_password("Sup3rSecret!"),
    )
    db.add(user)
    db.flush()
    if with_org is not None:
        db.add(UserOrganization(user_id=user.id, organization_id=with_org.id, role=role))
    db.commit()
    return user


def _headers(user: User) -> dict:
    token = create_access_token(user_id=str(user.id), org_id=None)
    return {"Authorization": f"Bearer {token}"}


def test_bootstrap_status_and_first_user(client):
    r = client.get("/api/v1/auth/bootstrap-status")
    assert r.status_code == 200
    assert r.json() == {"bootstrapped": False, "user_count": 0}


def test_first_user_can_register_then_registration_is_invite_only(client, owner):
    r = client.get("/api/v1/auth/bootstrap-status")
    assert r.json()["user_count"] == 1

    fresh = client.__class__(client.app)
    r = fresh.post(
        "/api/v1/auth/register",
        json={"email": "late@buildmind.dev", "password": "Sup3rSecret!", "full_name": "Late", "organization_name": "X"},
    )
    assert r.status_code == 401


def test_login_and_me(client, owner):
    client.post("/api/v1/auth/logout")
    r = client.post("/api/v1/auth/login", json={"email": owner.email, "password": "Sup3rSecret!"})
    assert r.status_code == 200, r.text
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["email"] == owner.email
    assert len(me.json()["organizations"]) == 1


def test_wrong_password_rejected(client, owner):
    client.post("/api/v1/auth/logout")
    r = client.post("/api/v1/auth/login", json={"email": owner.email, "password": "wrong-password"})
    assert r.status_code == 401


def test_project_isolation_non_member_cannot_read(client, owner, db):
    outsider = _make_user_row(db)
    r = client.get(f"/api/v1/dashboard?project_id={owner.project_id}", headers=_headers(outsider))
    assert r.status_code == 403

    r = client.get(f"/api/v1/boq?project_id={owner.project_id}", headers=_headers(outsider))
    assert r.status_code == 403

    r = client.get(f"/api/v1/documents?project_id={owner.project_id}", headers=_headers(outsider))
    assert r.status_code == 403


def test_project_isolation_other_org_member_cannot_write(client, owner, db):
    org = db.execute(select(Organization).where(Organization.id == uuid.UUID(owner.org_id))).scalar_one()
    foreign = _make_user_row(db, with_org=org, role=OrgMemberRole.MEMBER)

    r = client.patch(
        f"/api/v1/projects/{owner.project_id}",
        json={"name": "Hijacked"},
        headers=_headers(foreign),
    )
    assert r.status_code == 403

    r = client.post(
        "/api/v1/boq",
        params={"project_id": owner.project_id},
        json={"item_code": "X-1", "description": "Nope", "unit": "m2", "original_quantity": "1", "rate": "1"},
        headers=_headers(foreign),
    )
    assert r.status_code == 403


def test_org_listing_only_shows_own_organizations(client, owner, db):
    outsider = _make_user_row(db)
    r = client.get("/api/v1/orgs", headers=_headers(outsider))
    assert r.status_code == 200
    assert r.json() == []


def test_project_listing_isolated(client, owner, db):
    outsider = _make_user_row(db)
    r = client.get("/api/v1/projects", headers=_headers(outsider))
    assert r.status_code == 200
    assert r.json() == []
