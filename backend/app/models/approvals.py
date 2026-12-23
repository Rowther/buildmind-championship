from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import pg_enum,  Base, UUIDPrimaryKeyMixin, utcnow


class ApprovalStatus(str, enum.Enum):
    DRAFT = "draft"
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    CHANGES_REQUESTED = "changes_requested"
    CANCELLED = "cancelled"


class ApprovalRequestType(str, enum.Enum):
    BOQ_ADJUSTMENT = "boq_adjustment"
    VARIATION = "variation"
    PAYMENT_CERTIFICATE = "payment_certificate"
    DRAWING_REVISION = "drawing_revision"
    CLAIM = "claim"
    AGENT_PROPOSAL = "agent_proposal"
    CONFIG_CHANGE = "config_change"
    DOCUMENT_DELETE = "document_delete"


class DecisionOutcome(str, enum.Enum):
    APPROVE = "approve"
    REJECT = "reject"
    REQUEST_CHANGES = "request_changes"


class ApprovalRequest(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "approval_requests"
    __table_args__ = (Index("ix_approval_requests_project_status", "project_id", "status"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    request_type: Mapped[ApprovalRequestType] = mapped_column(
        pg_enum(ApprovalRequestType, name="approval_request_type"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(250), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[ApprovalStatus] = mapped_column(
        pg_enum(ApprovalStatus, name="approval_status"), default=ApprovalStatus.DRAFT, nullable=False, index=True
    )
    chain_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("approval_chains.id", ondelete="SET NULL"))
    current_step: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    requester_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    requester_agent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_agents.id", ondelete="SET NULL"))
    source_record_type: Mapped[str | None] = mapped_column(String(60))
    source_record_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    previous_values: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    proposed_values: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    record_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ApprovalDecision(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "approval_decisions"

    request_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("approval_requests.id", ondelete="CASCADE"), index=True, nullable=False
    )
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    step_order: Mapped[int] = mapped_column(Integer, nullable=False)
    reviewer_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    reviewer_role: Mapped[str] = mapped_column(String(60), nullable=False)
    outcome: Mapped[DecisionOutcome] = mapped_column(pg_enum(DecisionOutcome, name="decision_outcome"), nullable=False)
    comment: Mapped[str] = mapped_column(Text, default="", nullable=False)
    record_version_seen: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
