from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import project_ctx, require
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationAppError
from app.core.permissions import Cap
from app.db.base import utcnow
from app.models import (
    AgentExecution,
    AgentKind,
    AgentStatus,
    AgentTask,
    AgentTemplate,
    Conversation,
    ConversationMessage,
    MessageRole,
    Project,
    ProjectAgent,
    ProjectMember,
    ProjectEventKind,
    TaskStatus,
    TaskType,
    User,
)
from app.services import agents as agents_service
from app.services import events as events_service

router = APIRouter(prefix="/agents", tags=["agents"])


def _agent_out(db: Session, agent: ProjectAgent) -> dict:
    running = db.execute(
        select(AgentTask.id).where(
            AgentTask.agent_id == agent.id, AgentTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING])
        )
    ).scalars().all()
    last_task = db.execute(
        select(AgentTask).where(AgentTask.agent_id == agent.id).order_by(AgentTask.created_at.desc()).limit(1)
    ).scalar_one_or_none()
    owner_name = agent.owner_user.full_name if agent.owner_user else None
    return {
        "id": str(agent.id),
        "project_id": str(agent.project_id),
        "kind": agent.kind.value,
        "name": agent.name,
        "purpose": agent.purpose,
        "status": agent.status.value,
        "owner_user_id": str(agent.owner_user_id) if agent.owner_user_id else None,
        "owner_name": owner_name,
        "template_id": str(agent.template_id) if agent.template_id else None,
        "tool_permissions": agent.tool_permissions,
        "instructions": (agent.config or {}).get("instructions", ""),
        "model": agent.model,
        "slot_index": agent.slot_index,
        "running_tasks": len(running),
        "last_task_status": last_task.status.value if last_task else None,
        "last_task_at": last_task.created_at.isoformat() if last_task else None,
        "created_at": agent.created_at.isoformat(),
    }


@router.get("/templates")
def list_templates(ctx: dict = require(Cap.BRAIN_VIEW)) -> dict:
    db: Session = ctx["db"]
    rows = db.execute(select(AgentTemplate).where(AgentTemplate.is_active.is_(True)).order_by(AgentTemplate.category)).scalars()
    return {
        "templates": [
            {
                "id": str(t.id),
                "key": t.key,
                "name": t.name,
                "description": t.description,
                "category": t.category,
                "tool_permissions": t.tool_permissions,
                "output_schema": t.output_schema,
                "requires_approval_for": t.requires_approval_for,
                "is_system": t.is_system,
            }
            for t in rows
        ]
    }


@router.get("")
def list_agents(ctx: dict = require(Cap.BRAIN_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    rows = db.execute(select(ProjectAgent).where(ProjectAgent.project_id == project.id).order_by(ProjectAgent.created_at)).scalars()
    agents = []
    for agent in rows:
        if agent.kind == AgentKind.PERSONAL and agent.owner_user_id != user.id:
            if Cap.AGENTS_VIEW_ANY not in ctx["capabilities"]:
                continue
        agents.append(_agent_out(db, agent))
    return {"agents": agents}


@router.post("/specialists")
def create_specialist(payload: dict, ctx: dict = require(Cap.AGENTS_SPECIALIST_CREATE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    template_id = payload.get("template_id")
    template = None
    if template_id:
        template = db.get(AgentTemplate, uuid.UUID(str(template_id)))
        if template is None:
            raise NotFoundError("Agent template not found")
        existing = db.execute(
            select(ProjectAgent).where(
                ProjectAgent.project_id == project.id,
                ProjectAgent.template_id == template.id,
                ProjectAgent.status == AgentStatus.ACTIVE,
            )
        ).scalar_one_or_none()
        if existing is not None and not payload.get("allow_duplicate"):
            raise ConflictError("This specialist template is already instantiated in the project")
    elif not str(payload.get("name") or "").strip():
        raise ValidationAppError("Provide either a template_id or a custom agent name")

    custom_name = str(payload.get("name") or "").strip() or None
    custom_purpose = str(payload.get("purpose") or "").strip() or None
    instructions = str(payload.get("instructions") or "").strip() or None
    tool_permissions = payload.get("tool_permissions")
    if tool_permissions is not None and not isinstance(tool_permissions, list):
        raise ValidationAppError("tool_permissions must be a list")

    if template is not None:
        agent = agents_service.create_specialist_agent(
            db,
            project=project,
            template=template,
            actor=user,
            name=custom_name,
            tool_permissions=tool_permissions,
            model=str(payload.get("model") or "").strip() or None,
        )
        if custom_purpose:
            agent.purpose = custom_purpose[:2000]
        if instructions:
            agent.config = {**(agent.config or {}), "instructions": instructions[:6000]}
    else:
        next_slot = db.execute(
            select(ProjectAgent.id).where(ProjectAgent.project_id == project.id)
        ).scalars().all()
        agent = ProjectAgent(
            project_id=project.id,
            template_id=None,
            kind=AgentKind.SPECIALIST,
            name=custom_name[:160],
            purpose=(custom_purpose or "Custom project specialist agent.")[:2000],
            tool_permissions=tool_permissions if tool_permissions is not None else ["search_brain", "project_summary", "list_documents"],
            config={"instructions": instructions[:6000]} if instructions else {},
            model=str(payload.get("model") or "").strip() or None,
            slot_index=len(next_slot),
            created_by=user.id,
        )
        db.add(agent)
        db.flush()

    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.SETTINGS_CHANGED.value,
        summary=f"Specialist agent created: {agent.name}",
        actor_user_id=user.id,
        record_type="project_agent",
        record_id=str(agent.id),
        metadata={"template": template.key if template else "custom"},
    )
    db.commit()
    db.refresh(agent)
    return {"agent": _agent_out(db, agent)}


@router.patch("/{agent_id}")
def update_agent(agent_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.AGENTS_SPECIALIST_CONFIGURE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    agent = db.get(ProjectAgent, agent_id)
    if agent is None or agent.project_id != project.id:
        raise NotFoundError("Agent not found")
    if payload.get("name"):
        agent.name = str(payload["name"])[:160]
    if "tool_permissions" in payload and isinstance(payload["tool_permissions"], list):
        agent.tool_permissions = payload["tool_permissions"]
    if "model" in payload:
        agent.model = str(payload["model"]).strip() or None if payload["model"] else None
    if "purpose" in payload:
        agent.purpose = str(payload["purpose"])[:2000]
    if "instructions" in payload:
        cfg = dict(agent.config or {})
        text = str(payload["instructions"] or "").strip()
        if text:
            cfg["instructions"] = text[:6000]
        else:
            cfg.pop("instructions", None)
        agent.config = cfg
    if "task_limit_per_day" in payload:
        agent.task_limit_per_day = int(payload["task_limit_per_day"])
    if "concurrency_limit" in payload:
        agent.concurrency_limit = int(payload["concurrency_limit"])
    if "status" in payload:
        if Cap.AGENTS_SPECIALIST_DISABLE not in ctx["capabilities"]:
            raise ForbiddenError("Missing agents.specialist.disable capability")
        try:
            agent.status = AgentStatus(payload["status"])
        except ValueError as exc:
            raise ValidationAppError("Invalid agent status") from exc
    db.commit()
    db.refresh(agent)
    return {"agent": _agent_out(db, agent)}


@router.post("/{agent_id}/disable")
def disable_agent(agent_id: uuid.UUID, ctx: dict = require(Cap.AGENTS_SPECIALIST_DISABLE)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    agent = db.get(ProjectAgent, agent_id)
    if agent is None or agent.project_id != project.id:
        raise NotFoundError("Agent not found")
    agent.status = AgentStatus.DISABLED
    db.commit()
    return {"agent": _agent_out(db, agent)}


@router.get("/tasks")
def list_tasks(ctx: dict = require(Cap.TASKS_VIEW_OWN), status: str | None = None, mine: bool = True, limit: int = 100) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    stmt = select(AgentTask).where(AgentTask.project_id == project.id)
    if Cap.TASKS_VIEW_ALL not in ctx["capabilities"] or mine:
        stmt = stmt.where(AgentTask.created_by_user_id == user.id)
    if status:
        stmt = stmt.where(AgentTask.status == TaskStatus(status))
    rows = db.execute(stmt.order_by(AgentTask.created_at.desc()).limit(min(limit, 300))).scalars()
    return {"tasks": [_task_out(t) for t in rows]}


@router.get("/tasks/{task_id}")
def get_task(task_id: uuid.UUID, ctx: dict = require(Cap.TASKS_VIEW_OWN)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    task = db.get(AgentTask, task_id)
    if task is None or task.project_id != project.id:
        raise NotFoundError("Task not found")
    if task.created_by_user_id != user.id and Cap.TASKS_VIEW_ALL not in ctx["capabilities"]:
        raise ForbiddenError("You can only view your own tasks")
    executions = db.execute(select(AgentExecution).where(AgentExecution.task_id == task.id)).scalars()
    return {
        "task": _task_out(task),
        "executions": [
            {
                "id": str(e.id),
                "status": e.status.value,
                "steps": e.steps,
                "tool_calls": e.tool_calls,
                "usage": e.usage,
                "error": e.error,
                "started_at": e.started_at.isoformat(),
                "finished_at": e.finished_at.isoformat() if e.finished_at else None,
            }
            for e in executions
        ],
    }


@router.post("/tasks/{task_id}/cancel")
def cancel_task(task_id: uuid.UUID, ctx: dict = require(Cap.TASKS_CANCEL)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    task = db.get(AgentTask, task_id)
    if task is None or task.project_id != project.id:
        raise NotFoundError("Task not found")
    if task.status not in {TaskStatus.QUEUED, TaskStatus.WAITING_APPROVAL}:
        raise ConflictError("Only queued or waiting tasks can be cancelled")
    task.status = TaskStatus.CANCELLED
    task.finished_at = utcnow()
    db.commit()
    return {"task": _task_out(task)}


@router.get("/live-status")
def live_status(ctx: dict = require(Cap.BRAIN_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]

    active_tasks = list(
        db.execute(
            select(AgentTask)
            .where(
                AgentTask.project_id == project.id,
                AgentTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING]),
            )
            .order_by(AgentTask.created_at.desc())
        ).scalars()
    )
    agent_ids = {t.agent_id for t in active_tasks}
    agent_map = {
        a.id: a for a in db.execute(select(ProjectAgent).where(ProjectAgent.id.in_(agent_ids))).scalars()
    } if agent_ids else {}

    active_agents = []
    seen_agents = set()
    for t in active_tasks:
        a = agent_map.get(t.agent_id)
        if a is None or a.id in seen_agents:
            continue
        seen_agents.add(a.id)
        payload = t.payload or {}
        res = t.result if isinstance(t.result, dict) else {}
        active_agents.append(
            {
                "id": str(a.id),
                "name": a.name,
                "is_temporary": bool((a.config or {}).get("is_temporary")),
                "task_id": str(t.id),
                "status": t.status.value,
                "mission_title": str(payload.get("trigger") or payload.get("mode") or t.type.value).replace("_", " "),
                "goal": str(payload.get("goal") or payload.get("message") or payload.get("description") or "")[:140],
                "current_step": str(res.get("current_step") or ("Queued on worker…" if t.status == TaskStatus.QUEUED else "Reasoning & planning…"))[:120],
                "started_at": (t.started_at or t.created_at).isoformat(),
            }
        )

    mission_rows = list(
        db.execute(
            select(AgentTask)
            .where(
                AgentTask.project_id == project.id,
                AgentTask.type == TaskType.SCHEDULED,
            )
            .order_by(AgentTask.created_at.desc())
            .limit(12)
        ).scalars()
    )
    missions = []
    for t in mission_rows:
        payload = t.payload or {}
        res = t.result if isinstance(t.result, dict) else {}
        missions.append(
            {
                "id": str(t.id),
                "status": t.status.value,
                "mode": res.get("mode") or payload.get("mode") or "scheduled",
                "trigger": payload.get("trigger") or payload.get("mode") or "scheduled",
                "goal": str(payload.get("goal") or payload.get("description") or "")[:240],
                "current_step": res.get("current_step"),
                "summary": str(res.get("text") or "")[:1200],
                "agents_involved": res.get("agents_involved") or [],
                "tool_calls": res.get("tool_calls") or [],
                "actions_created": res.get("actions_created") or [],
                "drafts": res.get("drafts") or [],
                "citations": res.get("citations") or [],
                "findings": res.get("findings") or [],
                "created_at": t.created_at.isoformat(),
                "finished_at": t.finished_at.isoformat() if t.finished_at else None,
            }
        )

    return {
        "active_count": len(active_agents),
        "active_agents": active_agents,
        "missions": missions,
    }


@router.post("/missions/trigger")
def trigger_mission(payload: dict, ctx: dict = require(Cap.AGENTS_PERSONAL_CHAT)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    trigger = str(payload.get("trigger") or "manual_autopilot")[:60]
    goal = str(payload.get("goal") or "").strip()
    if not goal:
        goal = (
            "Conduct an autonomous commercial and risk sweep of this project: audit submitted IPCs against approved WIRs, "
            "check approaching FIDIC Clause 20.1 claim deadlines, inspect uploaded documents for embedded prompt-injection or anomalies, "
            "spawn temporary specialist agents for deep dives if helpful, raise security alerts on compromised docs, "
            "and draft any urgent formal notices or counter-certification memos for human approval."
        )
    task = agents_service.enqueue_autonomous_mission(
        db,
        project_id=project.id,
        trigger=trigger,
        goal=goal,
        actor_user_id=user.id,
        ref_id=str(uuid.uuid4())[:8],
    )
    if task is None:
        raise ConflictError("Could not start autonomous mission; check lead agent status.")
    db.commit()
    db.refresh(task)
    # Run synchronously only if requested (default: let worker run asynchronously so UI shows live progress!)
    if payload.get("sync"):
        result = agents_service.run_task(db, task.id)
        db.commit()
        db.refresh(task)
        return {"task": _task_out(task), "result": result}
    return {"task": _task_out(task), "queued": True}


@router.post("/watchdog")
def run_watchdog(ctx: dict = require(Cap.AGENTS_PERSONAL_CHAT)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    agent = agents_service.ensure_personal_agent(db, project, user)
    try:
        task = agents_service.create_task(
            db,
            project=project,
            agent=agent,
            task_type=TaskType.SCHEDULED,
            payload={"mode": "watchdog", "description": "Proactive project risk watchdog scan"},
            user=user,
            priority=3,
        )
        db.commit()
    except ValueError as exc:
        db.rollback()
        raise ConflictError(str(exc)) from exc
    result = agents_service.run_task(db, task.id)
    db.commit()
    db.refresh(task)
    return {"task": _task_out(task), "result": result}


@router.get("/{agent_id}")
def get_agent(agent_id: uuid.UUID, ctx: dict = require(Cap.BRAIN_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    agent = db.get(ProjectAgent, agent_id)
    if agent is None or agent.project_id != project.id:
        raise NotFoundError("Agent not found")
    if agent.kind == AgentKind.PERSONAL and agent.owner_user_id != user.id and Cap.AGENTS_VIEW_ANY not in ctx["capabilities"]:
        raise ForbiddenError("You cannot view another member's personal agent")
    tasks = db.execute(
        select(AgentTask).where(AgentTask.agent_id == agent.id).order_by(AgentTask.created_at.desc()).limit(50)
    ).scalars()
    return {
        "agent": _agent_out(db, agent),
        "tasks": [_task_out(t) for t in tasks],
    }


def _task_out(task: AgentTask) -> dict:
    from app.services.security_redaction import redact_injection_payload, redact_obj

    return {
        "id": str(task.id),
        "project_id": str(task.project_id),
        "agent_id": str(task.agent_id),
        "type": task.type.value,
        "status": task.status.value,
        "priority": task.priority,
        "depth": task.depth,
        "parent_task_id": str(task.parent_task_id) if task.parent_task_id else None,
        "attempts": task.attempts,
        "error": task.error,
        "payload": redact_obj(task.payload),
        "current_step": redact_injection_payload((task.result or {}).get("current_step")) if isinstance(task.result, dict) else None,
        "result_summary": redact_injection_payload((task.result or {}).get("text", "")[:500]) if isinstance(task.result, dict) else "",
        "created_at": task.created_at.isoformat(),
        "started_at": task.started_at.isoformat() if task.started_at else None,
        "finished_at": task.finished_at.isoformat() if task.finished_at else None,
    }


@router.get("/{agent_id}/conversations")
def list_conversations(agent_id: uuid.UUID, ctx: dict = require(Cap.AGENTS_PERSONAL_CHAT)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    agent = db.get(ProjectAgent, agent_id)
    if agent is None or agent.project_id != project.id:
        raise NotFoundError("Agent not found")
    if agent.kind == AgentKind.PERSONAL and agent.owner_user_id != user.id:
        raise ForbiddenError("You cannot view another member's conversations")
    rows = db.execute(
        select(Conversation).where(Conversation.agent_id == agent.id, Conversation.user_id == user.id).order_by(Conversation.updated_at.desc())
    ).scalars()
    return {
        "conversations": [
            {"id": str(c.id), "title": c.title, "created_at": c.created_at.isoformat(), "updated_at": c.updated_at.isoformat()}
            for c in rows
        ]
    }


@router.get("/conversations/{conversation_id}/messages")
def list_messages(conversation_id: uuid.UUID, ctx: dict = require(Cap.AGENTS_PERSONAL_CHAT)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.project_id != project.id or conversation.user_id != user.id:
        raise NotFoundError("Conversation not found")
    from app.services.security_redaction import redact_injection_payload, redact_obj

    rows = db.execute(
        select(ConversationMessage).where(ConversationMessage.conversation_id == conversation.id).order_by(ConversationMessage.created_at)
    ).scalars()
    return {
        "messages": [
            {
                "id": str(m.id),
                "role": m.role.value,
                "content": redact_injection_payload(m.content),
                "citations": m.citations,
                "structured": redact_obj(m.structured),
                "created_at": m.created_at.isoformat(),
            }
            for m in rows
        ]
    }


@router.post("/{agent_id}/chat")
def chat(agent_id: uuid.UUID, payload: dict, ctx: dict = require(Cap.AGENTS_PERSONAL_CHAT)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    message = str(payload.get("message", "")).strip()
    if not message:
        raise ValidationAppError("Message is required")
    agent = db.get(ProjectAgent, agent_id)
    if agent is None or agent.project_id != project.id:
        raise NotFoundError("Agent not found")
    if agent.kind == AgentKind.PERSONAL and agent.owner_user_id != user.id:
        raise ForbiddenError("This is not your personal agent")
    if agent.status != AgentStatus.ACTIVE:
        raise ConflictError("This agent is not active")

    conversation_id = payload.get("conversation_id")
    # P0-4: Idempotency guard — avoid duplicate queued/running hero threads on double-click or retry
    if not conversation_id:
        active_dup = db.execute(
            select(AgentTask)
            .where(
                AgentTask.project_id == project.id,
                AgentTask.agent_id == agent.id,
                AgentTask.created_by_user_id == user.id,
                AgentTask.type == TaskType.CHAT,
                AgentTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING]),
            )
            .order_by(AgentTask.created_at.desc())
        ).scalars().all()
        for existing_t in active_dup:
            if str((existing_t.payload or {}).get("message", "")).strip() == message and existing_t.conversation_id is not None:
                return {
                    "conversation_id": str(existing_t.conversation_id),
                    "task": _task_out(existing_t),
                    "queued": True,
                    "deduplicated": True,
                }
    if conversation_id:
        conversation = db.get(Conversation, uuid.UUID(str(conversation_id)))
        if conversation is None or conversation.project_id != project.id or conversation.user_id != user.id:
            raise NotFoundError("Conversation not found")
    else:
        title = message[:60] + ("…" if len(message) > 60 else "")
        conversation = agents_service.start_conversation(db, project=project, user=user, agent=agent, title=title)
    db.add(
        ConversationMessage(
            conversation_id=conversation.id,
            project_id=project.id,
            agent_id=agent.id,
            role=MessageRole.USER,
            content=message,
        )
    )
    conversation.updated_at = utcnow()
    db.flush()
    try:
        task = agents_service.create_task(
            db,
            project=project,
            agent=agent,
            task_type=TaskType.CHAT,
            payload={"message": message},
            user=user,
            conversation_id=conversation.id,
            priority=0,
        )
        db.commit()
    except ValueError as exc:
        db.rollback()
        raise ConflictError(str(exc)) from exc

    # Asynchronous mode avoids proxy/HTTP timeouts while worker persists the reply server-side
    if payload.get("async"):
        db.refresh(task)
        return {
            "conversation_id": str(conversation.id),
            "task": _task_out(task),
            "queued": True,
        }

    result = agents_service.run_task(db, task.id)
    db.commit()
    db.refresh(task)
    return {
        "conversation_id": str(conversation.id),
        "task": _task_out(task),
        "result": result,
    }


@router.get("/{agent_id}/executions")
def list_executions(agent_id: uuid.UUID, ctx: dict = require(Cap.BRAIN_VIEW), limit: int = 50) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    agent = db.get(ProjectAgent, agent_id)
    if agent is None or agent.project_id != project.id:
        raise NotFoundError("Agent not found")
    if agent.kind == AgentKind.PERSONAL and agent.owner_user_id != user.id and Cap.AGENTS_VIEW_ANY not in ctx["capabilities"]:
        raise ForbiddenError("You cannot view another member's personal agent executions")
    rows = db.execute(
        select(AgentExecution).where(AgentExecution.agent_id == agent.id).order_by(AgentExecution.started_at.desc()).limit(min(limit, 200))
    ).scalars()
    return {
        "executions": [
            {
                "id": str(e.id),
                "task_id": str(e.task_id),
                "status": e.status.value,
                "steps": e.steps,
                "tool_calls": e.tool_calls,
                "error": e.error,
                "started_at": e.started_at.isoformat(),
                "finished_at": e.finished_at.isoformat() if e.finished_at else None,
            }
            for e in rows
        ]
    }
