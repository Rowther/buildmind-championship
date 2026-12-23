from __future__ import annotations

import enum
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.permissions import RoleKey
from app.db.base import pg_enum,  Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow


class ProjectStatus(str, enum.Enum):
    PLANNING = "planning"
    ACTIVE = "active"
    ON_HOLD = "on_hold"
    COMPLETED = "completed"
    CLOSED = "closed"


class Project(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "projects"
    __table_args__ = (UniqueConstraint("organization_id", "code", name="uq_project_org_code"),)

    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(250), nullable=False)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[ProjectStatus] = mapped_column(
        pg_enum(ProjectStatus, name="project_status"), default=ProjectStatus.PLANNING, nullable=False
    )
    contract_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    currency: Mapped[str] = mapped_column(String(3), default="AED", nullable=False)
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    client_name: Mapped[str | None] = mapped_column(String(250))
    contractor_name: Mapped[str | None] = mapped_column(String(250))
    consultant_name: Mapped[str | None] = mapped_column(String(250))
    location: Mapped[str | None] = mapped_column(String(250))
    contract_type: Mapped[str | None] = mapped_column(String(120))
    retention_percent: Mapped[Decimal] = mapped_column(Numeric(6, 3), default=Decimal("5"), nullable=False)
    vat_percent: Mapped[Decimal] = mapped_column(Numeric(6, 3), default=Decimal("5"), nullable=False)
    advance_recovery_percent: Mapped[Decimal] = mapped_column(Numeric(6, 3), default=Decimal("0"), nullable=False)
    settings: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)

    members: Mapped[list["ProjectMember"]] = relationship(back_populates="project", lazy="selectin")


class ProjectMember(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "project_members"
    __table_args__ = (UniqueConstraint("project_id", "user_id", name="uq_project_user"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    role: Mapped[RoleKey] = mapped_column(pg_enum(RoleKey, name="role_key"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    project: Mapped[Project] = relationship(back_populates="members")
    user: Mapped["User"] = relationship(lazy="selectin", foreign_keys=[user_id])  # noqa: F821


class ProjectEventKind(str, enum.Enum):
    DOCUMENT_UPLOADED = "document.uploaded"
    DOCUMENT_PROCESSED = "document.processed"
    DOCUMENT_PROCESSING_FAILED = "document.processing_failed"
    ENTITY_EXTRACTED = "entity.extracted"
    BOQ_CREATED = "boq.created"
    BOQ_ADJUSTMENT_PROPOSED = "boq.adjustment_proposed"
    BOQ_ADJUSTMENT_APPROVED = "boq.adjustment_approved"
    BOQ_ADJUSTMENT_REJECTED = "boq.adjustment_rejected"
    DRAWING_UPLOADED = "drawing.uploaded"
    DRAWING_COMPARED = "drawing.compared"
    DRAWING_REVISION_APPROVED = "drawing.revision_approved"
    WIR_CREATED = "wir.created"
    WIR_APPROVED = "wir.approved"
    WIR_REJECTED = "wir.rejected"
    MIR_CREATED = "mir.created"
    MIR_APPROVED = "mir.approved"
    MIR_REJECTED = "mir.rejected"
    VARIATION_PROPOSED = "variation.proposed"
    VARIATION_APPROVED = "variation.approved"
    VARIATION_REJECTED = "variation.rejected"
    VARIATION_IMPLEMENTED = "variation.implemented"
    CLAIM_CREATED = "claim.created"
    CLAIM_NOTICE = "claim.notice"
    CLAIM_DECIDED = "claim.decided"
    PAYMENT_CERTIFICATE_CREATED = "payment.created"
    PAYMENT_CERTIFICATE_CERTIFIED = "payment.certified"
    PAYMENT_CERTIFICATE_REJECTED = "payment.rejected"
    APPROVAL_SUBMITTED = "approval.submitted"
    APPROVAL_DECIDED = "approval.decided"
    AGENT_TASK_CREATED = "agent.task_created"
    AGENT_TASK_FINISHED = "agent.task_finished"
    AGENT_EXECUTION_FAILED = "agent.execution_failed"
    MEMBER_JOINED = "member.joined"
    MEMBER_ROLE_CHANGED = "member.role_changed"
    SETTINGS_CHANGED = "settings.changed"
    NOTE_ADDED = "note.added"


class ProjectEvent(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "project_events"
    __table_args__ = (Index("ix_project_events_project_time", "project_id", "occurred_at"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    event_type: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    actor_agent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_agents.id", ondelete="SET NULL"))
    task_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("agent_tasks.id", ondelete="SET NULL"))
    document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_documents.id", ondelete="SET NULL"))
    document_revision: Mapped[str | None] = mapped_column(String(40))
    record_type: Mapped[str | None] = mapped_column(String(60))
    record_id: Mapped[uuid.UUID | None] = mapped_column(String(60))
    prev_version: Mapped[str | None] = mapped_column(String(40))
    new_version: Mapped[str | None] = mapped_column(String(40))
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    discipline: Mapped[str | None] = mapped_column(String(60), index=True)
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    approval_status: Mapped[str | None] = mapped_column(String(40))
    causal_predecessor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("project_events.id", ondelete="SET NULL"), index=True
    )
    branch_key: Mapped[str | None] = mapped_column(String(80), index=True)
    event_metadata: Mapped[dict] = mapped_column("metadata", JSONB, default=dict, nullable=False)


class AuditLog(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_logs_project_time", "project_id", "created_at"),)

    organization_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    resource_type: Mapped[str] = mapped_column(String(60), nullable=False)
    resource_id: Mapped[str | None] = mapped_column(String(60))
    before: Mapped[dict | None] = mapped_column(JSONB)
    after: Mapped[dict | None] = mapped_column(JSONB)
    ip_address: Mapped[str | None] = mapped_column(String(60))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Notification(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notifications_user_read", "user_id", "read_at"),)

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(String(60), nullable=False)
    title: Mapped[str] = mapped_column(String(250), nullable=False)
    body: Mapped[str] = mapped_column(Text, default="", nullable=False)
    link: Mapped[str | None] = mapped_column(String(400))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
