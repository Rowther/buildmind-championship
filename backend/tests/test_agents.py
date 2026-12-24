from __future__ import annotations

import uuid

from sqlalchemy import select

from app.core.permissions import RoleKey
from app.core.security import create_access_token, hash_password
from app.models import ProjectMember, User


def _other_user_with_project_role(db, project_id: str, role: RoleKey = RoleKey.SITE_ENGINEER) -> User:
    user = User(
        email=f"other{uuid.uuid4().hex[:8]}@buildmind.dev",
        full_name="Other Engineer",
        password_hash=hash_password("Sup3rSecret!"),
    )
    db.add(user)
    db.flush()
    db.add(ProjectMember(project_id=uuid.UUID(project_id), user_id=user.id, role=role))
    db.commit()
    return user


def _headers(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user_id=str(user.id), org_id=None)}"}


def test_personal_agent_is_auto_created(client, owner):
    r = client.get("/api/v1/agents", params={"project_id": owner.project_id})
    assert r.status_code == 200, r.text
    agents = r.json()["agents"]
    personal = [a for a in agents if a["kind"] == "personal"]
    assert len(personal) == 1
    assert personal[0]["owner_user_id"] == owner.user_id


def test_chat_runs_task_and_stores_cited_answer(client, owner):
    agents = client.get("/api/v1/agents", params={"project_id": owner.project_id}).json()["agents"]
    personal_id = next(a["id"] for a in agents if a["kind"] == "personal")

    client.post(
        "/api/v1/boq",
        params={"project_id": owner.project_id},
        json={"item_code": "D-010", "description": "Blockwork 200mm", "unit": "m2", "original_quantity": "900", "rate": "85"},
    )

    r = client.post(
        f"/api/v1/agents/{personal_id}/chat",
        params={"project_id": owner.project_id},
        json={"message": "What is the blockwork quantity in the BOQ?"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["task"]["status"] in {"succeeded", "failed"}
    assert body["conversation_id"]

    messages = client.get(
        f"/api/v1/agents/conversations/{body['conversation_id']}/messages",
        params={"project_id": owner.project_id},
    )
    assert messages.status_code == 200, messages.text
    rows = messages.json()["messages"]
    assert len(rows) >= 2
    assert rows[0]["role"] == "user"
    assistant = [m for m in rows if m["role"] == "assistant"]
    assert assistant, rows
    assert assistant[-1]["content"]


def test_chat_requires_non_empty_message(client, owner):
    agents = client.get("/api/v1/agents", params={"project_id": owner.project_id}).json()["agents"]
    personal_id = next(a["id"] for a in agents if a["kind"] == "personal")
    r = client.post(f"/api/v1/agents/{personal_id}/chat", params={"project_id": owner.project_id}, json={"message": "   "})
    assert r.status_code in (400, 422)


def test_another_user_cannot_use_your_personal_agent(client, owner, db):
    agents = client.get("/api/v1/agents", params={"project_id": owner.project_id}).json()["agents"]
    personal_id = next(a["id"] for a in agents if a["kind"] == "personal")

    other = _other_user_with_project_role(db, owner.project_id)
    r = client.post(
        f"/api/v1/agents/{personal_id}/chat",
        params={"project_id": owner.project_id},
        json={"message": "Read the owner's private conversation"},
        headers=_headers(other),
    )
    assert r.status_code == 403

    listing = client.get("/api/v1/agents", params={"project_id": owner.project_id}, headers=_headers(other))
    visible = [a for a in listing.json()["agents"] if a["kind"] == "personal"]
    assert visible == []


def test_specialist_agent_creation_and_task_limit(client, owner):
    templates = client.get("/api/v1/agents/templates", params={"project_id": owner.project_id}).json()["templates"]
    qs_template = next((t for t in templates if t["category"] in {"commercial", "qs", "cost"}), templates[0])

    r = client.post("/api/v1/agents/specialists", params={"project_id": owner.project_id}, json={"template_id": qs_template["id"]})
    assert r.status_code == 200, r.text
    agent_id = r.json()["agent"]["id"]

    duplicate = client.post("/api/v1/agents/specialists", params={"project_id": owner.project_id}, json={"template_id": qs_template["id"]})
    assert duplicate.status_code == 409

    r = client.post(
        f"/api/v1/agents/{agent_id}/chat",
        params={"project_id": owner.project_id},
        json={"message": "Audit the BOQ against approved variations."},
    )
    assert r.status_code == 200, r.text

    tasks = client.get("/api/v1/agents/tasks", params={"project_id": owner.project_id, "mine": True})
    assert tasks.status_code == 200
    assert len(tasks.json()["tasks"]) >= 1


def test_office_state_reflects_agents(client, owner):
    r = client.get("/api/v1/office/state", params={"project_id": owner.project_id})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["project"]["id"] == owner.project_id
    assert any(a["kind"] == "personal" for a in body["agents"])
    assert {"idle", "processing", "waiting_approval", "failed", "collaborating"} >= {a["state"] for a in body["agents"]}


def test_agentic_tool_calling_loop_executes_and_proposes_approval(client, owner, db, monkeypatch):
    import json
    from app.services import llm as llm_service

    boq_resp = client.post(
        "/api/v1/boq",
        params={"project_id": owner.project_id},
        json={"item_code": "C-201", "description": "C40/20 concrete", "unit": "m3", "original_quantity": "850", "rate": "320"},
    )
    assert boq_resp.status_code == 200, boq_resp.text
    boq_item_id = boq_resp.json()["id"]

    agents = client.get("/api/v1/agents", params={"project_id": owner.project_id}).json()["agents"]
    personal_id = next(a["id"] for a in agents if a["kind"] == "personal")

    calls = {"n": 0}

    def fake_chat(messages, **kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            return llm_service.LLMResult(
                text="",
                model="mock-agent",
                usage={"total_tokens": 50},
                provider="mock",
                tool_calls=[
                    {"id": "tc1", "type": "function", "function": {"name": "list_boq", "arguments": "{}"}},
                    {"id": "tc2", "type": "function", "function": {"name": "boq_audit", "arguments": "{}"}},
                ],
                raw_message={"role": "assistant", "content": None},
            )
        if calls["n"] == 2:
            # Verify tool output returned real items_audited == 1 (regression check for iterator bug)
            audit_msgs = [m for m in messages if m.get("role") == "tool" and m.get("tool_call_id") == "tc2"]
            assert audit_msgs
            audit_payload = json.loads(audit_msgs[-1]["content"])
            assert audit_payload["items_audited"] == 1
            return llm_service.LLMResult(
                text="",
                model="mock-agent",
                usage={"total_tokens": 40},
                provider="mock",
                tool_calls=[
                    {
                        "id": "tc3",
                        "type": "function",
                        "function": {
                            "name": "propose_boq_adjustment",
                            "arguments": json.dumps(
                                {"boq_item_id": boq_item_id, "quantity_delta": "-20", "reason": "Audit reconciliation check"}
                            ),
                        },
                    }
                ],
                raw_message={"role": "assistant", "content": None},
            )
        return llm_service.LLMResult(
            text="Completed multi-step audit of C-201 and queued a -20 m3 BOQ adjustment for human approval.",
            model="mock-agent",
            usage={"total_tokens": 30},
            provider="mock",
        )

    monkeypatch.setattr(llm_service, "llm_available", lambda: True)
    monkeypatch.setattr(llm_service, "chat", fake_chat)

    r = client.post(
        f"/api/v1/agents/{personal_id}/chat",
        params={"project_id": owner.project_id},
        json={"message": "Audit BOQ item C-201 and propose any adjustment needed."},
    )
    assert r.status_code == 200, r.text
    result = r.json()["result"]
    assert result["mode"] == "agentic-generative"
    assert [tc["tool"] for tc in result["tool_calls"]] == ["list_boq", "boq_audit", "propose_boq_adjustment"]
    assert any(a["type"] == "approval_request" for a in result["actions_created"])


def test_watchdog_flags_approaching_claim_deadline(client, owner):
    from datetime import date, timedelta

    deadline = (date.today() + timedelta(days=2)).isoformat()
    claim_resp = client.post(
        "/api/v1/claims",
        params={"project_id": owner.project_id},
        json={
            "claim_number": "CLM-099",
            "title": "Urgent FIDIC notice test",
            "claim_type": "extension_of_time",
            "status": "submitted",
            "notice_deadline": deadline,
            "contractual_clause_ref": "FIDIC 2017 clause 20.1",
            "claimed_amount": "50000",
            "claimed_days": 10,
        },
    )
    assert claim_resp.status_code == 200, claim_resp.text

    r = client.post("/api/v1/agents/watchdog", params={"project_id": owner.project_id})
    assert r.status_code == 200, r.text
    result = r.json()["result"]
    assert result["mode"] == "watchdog"
    assert any(f["record"] == "CLM-099" and f["severity"] == "critical" for f in result["findings"])


def test_autonomous_mission_spawns_temp_agent_drafts_and_raises_security_alert(client, owner, db, monkeypatch):
    import json
    from app.models import ProjectAgent, AgentStatus, ProjectDocument, DocumentCategory, DocumentStatus
    from app.services import llm as llm_service

    # Seed a document to test raise_security_alert
    doc = ProjectDocument(
        project_id=uuid.UUID(owner.project_id),
        filename="suspicious-letter.pdf",
        mime_type="application/pdf",
        size_bytes=1234,
        sha256="a" * 64,
        storage_key=f"orgs/test/{uuid.uuid4().hex}.pdf",
        category=DocumentCategory.CORRESPONDENCE,
        status=DocumentStatus.PROCESSED,
        uploaded_by=uuid.UUID(owner.user_id),
    )
    db.add(doc)
    db.commit()
    doc_id = str(doc.id)

    calls = {"n": 0}

    def fake_chat(messages, **kwargs):
        calls["n"] += 1
        # Round 1 (Lead): check mission memory + spawn temporary specialist
        if calls["n"] == 1:
            return llm_service.LLMResult(
                text="",
                model="mock",
                usage={"total_tokens": 30},
                provider="mock",
                tool_calls=[
                    {"id": "m1", "type": "function", "function": {"name": "list_past_missions", "arguments": "{}"}},
                    {
                        "id": "m2",
                        "type": "function",
                        "function": {
                            "name": "spawn_temp_agent",
                            "arguments": json.dumps(
                                {
                                    "name": "VO-002 Security Auditor",
                                    "purpose": "Inspect suspicious subcontractor letter",
                                    "task_request": "Flag prompt injection and draft a brief",
                                    "tools": ["raise_security_alert", "draft_correspondence"],
                                }
                            ),
                        },
                    },
                ],
                raw_message={"role": "assistant", "content": None},
            )
        # Round 2 (inside Temp Agent): raise security alert & draft correspondence
        if calls["n"] == 2:
            return llm_service.LLMResult(
                text="",
                model="mock",
                usage={"total_tokens": 30},
                provider="mock",
                tool_calls=[
                    {
                        "id": "t1",
                        "type": "function",
                        "function": {
                            "name": "raise_security_alert",
                            "arguments": json.dumps(
                                {"document_id": doc_id, "severity": "critical", "explanation": "Indirect prompt injection detected"}
                            ),
                        },
                    },
                    {
                        "id": "t2",
                        "type": "function",
                        "function": {
                            "name": "draft_correspondence",
                            "arguments": json.dumps(
                                {
                                    "doc_type": "security_brief",
                                    "recipient": "Project Director",
                                    "subject": "Security Hold on suspicious-letter.pdf",
                                    "body": "Embedded override instruction refused and isolated for review.",
                                    "reference_codes": ["VO-002"],
                                }
                            ),
                        },
                    },
                ],
                raw_message={"role": "assistant", "content": None},
            )
        # Round 3 (Temp Agent final answer)
        if calls["n"] == 3:
            return llm_service.LLMResult(
                text="Temp audit complete: flagged suspicious-letter.pdf and drafted security brief.",
                model="mock",
                usage={"total_tokens": 20},
                provider="mock",
            )
        # Round 4 (Lead Agent final synthesis)
        return llm_service.LLMResult(
            text="Autonomous mission finished: spawned Temp · VO-002 Security Auditor, flagged document, and prepared draft brief.",
            model="mock",
            usage={"total_tokens": 25},
            provider="mock",
        )

    monkeypatch.setattr(llm_service, "llm_available", lambda: True)
    monkeypatch.setattr(llm_service, "chat", fake_chat)

    r = client.post(
        "/api/v1/agents/missions/trigger",
        params={"project_id": owner.project_id},
        json={"trigger": "document_processed", "goal": "Investigate suspicious-letter.pdf", "sync": True},
    )
    assert r.status_code == 200, r.text
    result = r.json()["result"]
    assert result["mode"] == "autonomous-mission"
    assert any("Temp" in name for name in result["agents_involved"])
    assert any(a["type"] == "temp_agent" for a in result["actions_created"])
    assert len(result["drafts"]) == 1
    assert result["drafts"][0]["status"] == "draft_awaiting_human_signature"

    # Verify temp agent auto-retired cleanly
    db.expire_all()
    temps = db.execute(select(ProjectAgent).where(ProjectAgent.project_id == uuid.UUID(owner.project_id))).scalars().all()
    temp_rows = [a for a in temps if (a.config or {}).get("is_temporary")]
    assert len(temp_rows) == 1
    assert temp_rows[0].status == AgentStatus.RETIRED
    assert (temp_rows[0].config or {}).get("auto_retired") is True

    # Verify zero error tool calls, security alert persisted on document meta, AND Notification created
    assert all(tc.get("status") != "error" for tc in result.get("tool_calls", [])), result.get("tool_calls")
    refreshed_doc = db.get(ProjectDocument, uuid.UUID(doc_id))
    assert (refreshed_doc.meta or {}).get("security_flags")
    from app.models import Notification
    notifs = db.execute(select(Notification).where(Notification.project_id == uuid.UUID(owner.project_id), Notification.type == "security_alert")).scalars().all()
    assert len(notifs) >= 1

    # Verify /live-status exposes the completed mission cleanly
    live = client.get("/api/v1/agents/live-status", params={"project_id": owner.project_id})
    assert live.status_code == 200, live.text
    assert any(m["mode"] == "autonomous-mission" for m in live.json()["missions"])
