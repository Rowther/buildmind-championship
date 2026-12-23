from __future__ import annotations

import uuid

from sqlalchemy import select

from app.core.permissions import RoleKey
from app.core.security import create_access_token, hash_password
from app.models import BoqAdjustment, BoqItem, ProjectMember, User


def add_member(db, *, project_id: str, role: RoleKey) -> User:
    user = User(
        email=f"member{uuid.uuid4().hex[:8]}@buildmind.dev",
        full_name=f"{role.value.title()} Reviewer",
        password_hash=hash_password("Sup3rSecret!"),
    )
    db.add(user)
    db.flush()
    db.add(ProjectMember(project_id=uuid.UUID(project_id), user_id=user.id, role=role))
    db.commit()
    return user


def headers_for(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user_id=str(user.id), org_id=None)}"}


def _create_boq(client, project_id: str, code: str = "B-001") -> str:
    r = client.post(
        "/api/v1/boq",
        params={"project_id": project_id},
        json={"item_code": code, "description": "Concrete", "unit": "m3", "original_quantity": "100", "rate": "500"},
    )
    assert r.status_code == 200, r.text
    return r.json()["id"]


def test_boq_adjustment_requires_full_chain_then_applies(client, owner, db):
    project_id = owner.project_id
    item_id = _create_boq(client, project_id)

    r = client.post(
        f"/api/v1/boq/{item_id}/adjustments",
        params={"project_id": project_id},
        json={"quantity_delta": "25", "reason": "Site instruction SI-14 added volume"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "submitted"
    assert body["approval_request_id"]

    request_id = body["approval_request_id"]

    requester_self = client.post(
        f"/api/v1/approvals/{request_id}/decision",
        params={"project_id": project_id},
        json={"outcome": "approve"},
    )
    assert requester_self.status_code == 403

    qs = add_member(db, project_id=project_id, role=RoleKey.QS)
    senior_qs = add_member(db, project_id=project_id, role=RoleKey.SENIOR_QS)
    resident = add_member(db, project_id=project_id, role=RoleKey.RESIDENT_ENGINEER)

    for reviewer in (qs, senior_qs, resident):
        pending = client.get("/api/v1/approvals/pending", params={"project_id": project_id}, headers=headers_for(reviewer))
        assert pending.status_code == 200

        view = client.get(f"/api/v1/approvals/{request_id}", params={"project_id": project_id}, headers=headers_for(reviewer))
        assert view.status_code == 200, view.text
        assert view.json()["request"]["can_review"] is True

        stale = client.post(
            f"/api/v1/approvals/{request_id}/decision",
            params={"project_id": project_id},
            json={"outcome": "approve", "record_version": 999},
            headers=headers_for(reviewer),
        )
        assert stale.status_code == 409

        decision = client.post(
            f"/api/v1/approvals/{request_id}/decision",
            params={"project_id": project_id},
            json={"outcome": "approve", "comment": f"{reviewer.full_name} approved"},
            headers=headers_for(reviewer),
        )
        assert decision.status_code == 200, decision.text

    final = client.get(f"/api/v1/approvals/{request_id}", params={"project_id": project_id})
    assert final.json()["request"]["status"] == "approved"

    applied = client.post(f"/api/v1/approvals/{request_id}/apply", params={"project_id": project_id})
    assert applied.status_code == 200, applied.text
    assert applied.json()["revised_quantity"] == "125.000"

    adjustment = db.execute(select(BoqAdjustment).where(BoqAdjustment.boq_item_id == uuid.UUID(item_id))).scalars().one()
    assert adjustment.status.value == "implemented"

    detail = client.get(f"/api/v1/boq/{item_id}", params={"project_id": project_id})
    assert detail.status_code == 200
    assert detail.json()["item"]["revised_quantity"] == "125.000"


def test_rejection_closes_request(client, owner, db):
    project_id = owner.project_id
    item_id = _create_boq(client, project_id, code="B-002")
    r = client.post(
        f"/api/v1/boq/{item_id}/adjustments",
        params={"project_id": project_id},
        json={"quantity_delta": "10", "reason": "Doubtful claim"},
    )
    request_id = r.json()["approval_request_id"]
    qs = add_member(db, project_id=project_id, role=RoleKey.QS)

    r = client.post(
        f"/api/v1/approvals/{request_id}/decision",
        params={"project_id": project_id},
        json={"outcome": "reject", "comment": "Insufficient evidence"},
        headers=headers_for(qs),
    )
    assert r.status_code == 200, r.text
    assert r.json()["request"]["status"] == "rejected"

    apply_attempt = client.post(f"/api/v1/approvals/{request_id}/apply", params={"project_id": project_id})
    assert apply_attempt.status_code in (400, 422)

    item = db.execute(select(BoqItem).where(BoqItem.id == uuid.UUID(item_id))).scalars().one()
    assert str(item.original_quantity) == "100.000"


def test_default_chains_are_seeded_for_project(client, owner):
    r = client.get("/api/v1/approvals/chains/config", params={"project_id": owner.project_id})
    assert r.status_code == 200, r.text
    chains = r.json()["chains"]
    assert len(chains) >= 8
    types = {c["request_type"] for c in chains}
    assert "boq_adjustment" in types
    assert all(c["steps"] for c in chains)
