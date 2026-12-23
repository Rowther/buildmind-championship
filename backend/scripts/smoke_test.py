from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx


def main(base: str = "http://127.0.0.1:8010/api/v1") -> int:
    import uuid

    c = httpx.Client(base_url=base, timeout=120)
    failures: list[str] = []

    def check(tag, r, ok=(200,)):
        status = r.status_code
        mark = "OK " if status in ok else "FAIL"
        if status not in ok:
            failures.append(f"{tag}: {status} {r.text[:200]}")
        body = None
        try:
            body = r.json()
        except Exception:
            body = r.text[:200]
        print(f"[{mark}] {tag} -> {status} {str(body)[:200]}")
        return body

    check("health", c.get("/health"))
    check("bootstrap-status", c.get("/auth/bootstrap-status"))

    email = f"owner{uuid.uuid4().hex[:8]}@buildmind.dev"
    check(
        "register",
        c.post(
            "/auth/register",
            json={"email": email, "password": "Sup3rSecret!", "full_name": "Smoke Owner", "organization_name": "Smoke Org"},
        ),
    )
    check("me", c.get("/auth/me"))
    org = check("create org", c.post("/orgs", json={"name": "Smoke Org", "country": "AE", "currency": "AED", "company_type": "main_contractor"}))
    project = check(
        "create project",
        c.post(
            "/projects",
            json={
                "name": "Marina Tower",
                "code": f"MT-{uuid.uuid4().hex[:4]}",
                "organization_id": org["id"],
                "client_name": "Emaar",
                "contractor_name": "BuildMind Contracting",
                "consultant_name": "Arctic Consultants",
                "location": "Dubai Marina",
                "contract_value": "150000000",
                "currency": "AED",
            },
        ),
    )
    pid = project["id"]
    q = {"project_id": pid}

    check("templates", c.get("/agents/templates", params=q))
    agents = check("agents list (auto personal agent)", c.get("/agents", params=q))
    personal = next((a for a in agents["agents"] if a["kind"] == "personal"), None)
    templates = c.get("/agents/templates", params=q).json()["templates"]
    specialist_template = next((t for t in templates if t["category"] in {"commercial", "qs"}), templates[0])
    check("create specialist", c.post("/agents/specialists", params=q, json={"template_id": specialist_template["id"]}))
    check(
        "agent chat",
        c.post(
            f"/agents/{personal['id']}/chat",
            params=q,
            json={"message": "Summarise the project scope and key commercial risks."},
        ),
    )
    check("agents list", c.get("/agents", params=q))
    check("dashboard", c.get("/dashboard", params=q))
    check("timeline", c.get("/timeline", params=q))
    check("office", c.get("/office/state", params=q))
    check("boq list", c.get("/boq", params=q))
    check("boq create", c.post("/boq", params=q, json={"item_code": "A-001", "description": "Excavation", "unit": "m3", "original_quantity": "1200", "rate": "18.50"}))
    check("wir list", c.get("/wir", params=q))
    check("mir list", c.get("/mir", params=q))
    check("claims list", c.get("/claims", params=q))
    check("drawings list", c.get("/drawings", params=q))
    check("variations list", c.get("/variations", params=q))
    check("payments list", c.get("/payments", params=q))
    check("approvals", c.get("/approvals", params=q))
    check("notifications", c.get("/notifications", params=q))
    check("audit", c.get("/audit", params=q))
    check("documents list", c.get("/documents", params=q))
    check("brain stats", c.get("/documents/brain/stats", params=q))

    print()
    if failures:
        print(f"{len(failures)} FAILURES")
        for f in failures:
            print(" -", f)
        return 1
    print("All smoke checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8010/api/v1"))
