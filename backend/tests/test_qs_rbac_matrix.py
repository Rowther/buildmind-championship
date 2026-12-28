"""Round-2 RBAC Authorization Matrix Test — Owner vs QS vs Unauthenticated."""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_qs_denied_all_admin_and_owner_surfaces(client: TestClient, owner, make_user):
    pid = owner.project_id
    oid = owner.org_id

    # Owner MUST have access (200) to audit, all approvals, and roles
    assert client.get("/api/v1/audit", params={"project_id": pid}).status_code == 200
    assert client.get("/api/v1/approvals", params={"project_id": pid}).status_code == 200
    owner_agents = client.get("/api/v1/agents", params={"project_id": pid}).json()["agents"]
    owner_personal_id = next(a["id"] for a in owner_agents if a["kind"] == "personal")

    # Capture owner cookies, then register a real QS member via invitation
    owner_cookies = dict(client.cookies)
    inv = client.post(
        f"/api/v1/orgs/{oid}/invitations",
        json={"email": "omar.qs@buildmind.dev", "role": "member", "project_id": pid, "project_role": "qs"},
    )
    assert inv.status_code == 200, inv.text
    invite_token = inv.json()["invite_token"]

    client.cookies.clear()
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "omar.qs@buildmind.dev", "password": "Sup3rSecret!", "full_name": "Omar Haddad", "invite_token": invite_token},
    )
    assert reg.status_code == 200, reg.text
    qs_tok = reg.json()["access_token"]
    qh = {"Authorization": f"Bearer {qs_tok}"}
    client.cookies.clear()

    # Admin-only / restricted endpoints MUST return 403 for QS (Omar)
    qs_forbidden = [
        ("GET", "/api/v1/audit", {"params": {"project_id": pid}}),
        ("GET", "/api/v1/approvals", {"params": {"project_id": pid}}),
        ("PATCH", f"/api/v1/projects/{pid}", {"json": {"name": "Hacked Tower"}}),
        ("POST", f"/api/v1/orgs/{oid}/invitations", {"json": {"email": "evil@x.com", "role": "admin"}}),
        ("DELETE", f"/api/v1/projects/{pid}/members/{owner.user_id}", {}),
        ("PATCH", f"/api/v1/projects/{pid}/members/{owner.user_id}", {"json": {"user_id": owner.user_id, "role": "read_only_auditor"}}),
    ]
    for method, path, kwargs in qs_forbidden:
        r = client.request(method, path, headers=qh, **kwargs)
        assert r.status_code == 403, f"QS should be 403 on {method} {path}, got {r.status_code}: {r.text[:200]}"

    # Capabilities endpoint must confirm QS lacks admin caps
    roles_r = client.get(f"/api/v1/projects/{pid}/roles", headers=qh)
    assert roles_r.status_code == 200
    qs_caps = set(roles_r.json()["your_capabilities"])
    for forbidden_cap in ("team.manage", "project.manage", "audit.view", "supervisor.console", "approvals.configure"):
        assert forbidden_cap not in qs_caps

    # Owner's personal agent MUST be isolated from QS (403)
    assert client.get(f"/api/v1/agents/{owner_personal_id}/conversations", params={"project_id": pid}, headers=qh).status_code == 403

    # Allowed QS endpoints MUST return 200
    for ep in ("/api/v1/dashboard", "/api/v1/agents", "/api/v1/approvals/pending", "/api/v1/documents", "/api/v1/boq", "/api/v1/payments"):
        r = client.get(ep, params={"project_id": pid}, headers=qh)
        assert r.status_code == 200, f"QS should be 200 on GET {ep}, got {r.status_code}"

    # Unauthenticated MUST return 401
    assert client.get("/api/v1/dashboard", params={"project_id": pid}).status_code == 401
    client.cookies.update(owner_cookies)
