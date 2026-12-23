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
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import pg_enum,  Base, UUIDPrimaryKeyMixin, utcnow


class ReviewStatus(str, enum.Enum):
    DRAFT = "draft"
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    CHANGES_REQUESTED = "changes_requested"


class AdjustmentStatus(str, enum.Enum):
    PROPOSED = "proposed"
    SUBMITTED = "submitted"
    APPROVED = "approved"
    REJECTED = "rejected"
    IMPLEMENTED = "implemented"


class VariationStatus(str, enum.Enum):
    POTENTIAL = "potential"
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    IMPLEMENTED = "implemented"


class ClaimStatus(str, enum.Enum):
    DRAFT = "draft"
    NOTIFIED = "notified"
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    PARTIALLY_APPROVED = "partially_approved"
    REJECTED = "rejected"
    CLOSED = "closed"


class PaymentStatus(str, enum.Enum):
    DRAFT = "draft"
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    CERTIFIED = "certified"


class BoqItem(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "boq_items"
    __table_args__ = (UniqueConstraint("project_id", "item_code", name="uq_boq_item_code"),)

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    item_code: Mapped[str] = mapped_column(String(60), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    unit: Mapped[str] = mapped_column(String(30), nullable=False)
    original_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), nullable=False, default=Decimal("0"))
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    category: Mapped[str | None] = mapped_column(String(120))
    discipline: Mapped[str | None] = mapped_column(String(60))
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_documents.id", ondelete="SET NULL"))
    revision: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class BoqAdjustment(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "boq_adjustments"
    __table_args__ = (Index("ix_boq_adjustments_item_status", "boq_item_id", "status"),)

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    boq_item_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("boq_items.id", ondelete="CASCADE"), index=True)
    variation_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("variations.id", ondelete="SET NULL"), index=True)
    quantity_delta: Mapped[Decimal] = mapped_column(Numeric(18, 3), nullable=False, default=Decimal("0"))
    rate_override: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[AdjustmentStatus] = mapped_column(pg_enum(AdjustmentStatus, name="adjustment_status"), default=AdjustmentStatus.PROPOSED, nullable=False)
    requested_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    requested_by_agent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_agents.id", ondelete="SET NULL"))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    approval_request_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("approval_requests.id", ondelete="SET NULL"))
    effective_date: Mapped[date | None] = mapped_column(Date)
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Drawing(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "drawings"
    __table_args__ = (UniqueConstraint("project_id", "drawing_number", "revision", name="uq_drawing_rev"),)

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    drawing_number: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(250), default="", nullable=False)
    discipline: Mapped[str | None] = mapped_column(String(60))
    revision: Mapped[str] = mapped_column(String(20), nullable=False)
    issue_date: Mapped[date | None] = mapped_column(Date)
    approval_status: Mapped[ReviewStatus] = mapped_column(pg_enum(ReviewStatus, name="review_status"), default=ReviewStatus.SUBMITTED, nullable=False)
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_documents.id", ondelete="SET NULL"))
    superseded_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("drawings.id", ondelete="SET NULL"))
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class DrawingComparison(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "drawing_comparisons"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    base_drawing_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("drawings.id", ondelete="CASCADE"), index=True)
    target_drawing_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("drawings.id", ondelete="CASCADE"), index=True)
    method: Mapped[str] = mapped_column(String(60), default="text_diff", nullable=False)
    changed_regions: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    affected_boq: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    quantity_impact: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    cost_impact: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    confidence: Mapped[float] = mapped_column(Numeric(4, 3), default=Decimal("0.3"), nullable=False)
    limitations: Mapped[str] = mapped_column(Text, default="", nullable=False)
    report: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    review_status: Mapped[ReviewStatus] = mapped_column(pg_enum(ReviewStatus, name="review_status"), default=ReviewStatus.DRAFT, nullable=False)
    reviewer_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Wir(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "wirs"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    wir_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    activity: Mapped[str] = mapped_column(String(250), nullable=False)
    location: Mapped[str | None] = mapped_column(String(250))
    boq_item_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("boq_items.id", ondelete="SET NULL"), index=True)
    unit: Mapped[str | None] = mapped_column(String(30))
    submitted_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    inspected_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    approved_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    status: Mapped[ReviewStatus] = mapped_column(pg_enum(ReviewStatus, name="review_status"), default=ReviewStatus.DRAFT, nullable=False)
    inspection_date: Mapped[date | None] = mapped_column(Date)
    inspector_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    reviewer_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    remarks: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_documents.id", ondelete="SET NULL"))
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class WirLine(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "wir_lines"

    wir_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("wirs.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    unit: Mapped[str | None] = mapped_column(String(30))
    submitted_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    inspected_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    approved_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    remarks: Mapped[str] = mapped_column(Text, default="", nullable=False)


class Mir(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "mirs"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    mir_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    material_name: Mapped[str] = mapped_column(String(250), nullable=False)
    supplier: Mapped[str | None] = mapped_column(String(250))
    batch_lot: Mapped[str | None] = mapped_column(String(120))
    delivered_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    unit: Mapped[str | None] = mapped_column(String(30))
    grade_spec: Mapped[str | None] = mapped_column(String(250))
    status: Mapped[ReviewStatus] = mapped_column(pg_enum(ReviewStatus, name="review_status"), default=ReviewStatus.DRAFT, nullable=False)
    inspection_date: Mapped[date | None] = mapped_column(Date)
    reviewer_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    boq_item_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("boq_items.id", ondelete="SET NULL"), index=True)
    remarks: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_documents.id", ondelete="SET NULL"))
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class MirLine(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "mir_lines"

    mir_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("mirs.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    unit: Mapped[str | None] = mapped_column(String(30))
    outcome: Mapped[str] = mapped_column(String(60), default="pending", nullable=False)
    remarks: Mapped[str] = mapped_column(Text, default="", nullable=False)


class Variation(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "variations"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    variation_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(250), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    instruction_ref: Mapped[str | None] = mapped_column(String(120))
    status: Mapped[VariationStatus] = mapped_column(pg_enum(VariationStatus, name="variation_status"), default=VariationStatus.POTENTIAL, nullable=False)
    proposed_cost: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    approved_cost: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    proposed_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    approved_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    requested_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    approval_request_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("approval_requests.id", ondelete="SET NULL"))
    drawing_comparison_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("drawing_comparisons.id", ondelete="SET NULL"))
    notice_date: Mapped[date | None] = mapped_column(Date)
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class VariationItem(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "variation_items"

    variation_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("variations.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    boq_item_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("boq_items.id", ondelete="SET NULL"), index=True)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    quantity_delta: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 4), default=Decimal("0"), nullable=False)
    cost_impact: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    status: Mapped[AdjustmentStatus] = mapped_column(pg_enum(AdjustmentStatus, name="adjustment_status"), default=AdjustmentStatus.PROPOSED, nullable=False)


class Claim(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "claims"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    claim_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(250), nullable=False)
    claim_type: Mapped[str] = mapped_column(String(30), default="cost", nullable=False)
    status: Mapped[ClaimStatus] = mapped_column(pg_enum(ClaimStatus, name="claim_status"), default=ClaimStatus.DRAFT, nullable=False)
    notice_date: Mapped[date | None] = mapped_column(Date)
    notice_deadline: Mapped[date | None] = mapped_column(Date)
    notice_deadline_basis: Mapped[str | None] = mapped_column(String(250))
    grounds: Mapped[str] = mapped_column(Text, default="", nullable=False)
    contractual_clause_ref: Mapped[str | None] = mapped_column(String(120))
    claimed_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    claimed_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    approved_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    approved_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    decision: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    approval_request_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("approval_requests.id", ondelete="SET NULL"))
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ClaimEvent(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "claim_events"

    claim_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("claims.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    event_date: Mapped[date | None] = mapped_column(Date)
    event_type: Mapped[str] = mapped_column(String(60), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    delay_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cost_impact: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    correspondence_ref: Mapped[str | None] = mapped_column(String(120))
    evidence: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)


class ContractClause(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "contract_clauses"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    clause_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(250), default="", nullable=False)
    text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    category: Mapped[str] = mapped_column(String(60), default="general", nullable=False)
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_documents.id", ondelete="SET NULL"))
    page_number: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PaymentCertificate(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "payment_certificates"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    certificate_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    period_start: Mapped[date | None] = mapped_column(Date)
    period_end: Mapped[date | None] = mapped_column(Date)
    status: Mapped[PaymentStatus] = mapped_column(pg_enum(PaymentStatus, name="payment_status"), default=PaymentStatus.DRAFT, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="AED", nullable=False)
    retention_percent: Mapped[Decimal] = mapped_column(Numeric(6, 3), default=Decimal("5"), nullable=False)
    vat_percent: Mapped[Decimal] = mapped_column(Numeric(6, 3), default=Decimal("5"), nullable=False)
    advance_recovery: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    other_deductions: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    gross_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    retention_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    vat_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    net_payable: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    total_certified_to_date: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    computation: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    flags: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    approval_request_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("approval_requests.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class PaymentLine(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "payment_lines"

    certificate_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("payment_certificates.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    boq_item_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("boq_items.id", ondelete="SET NULL"), index=True)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    unit: Mapped[str | None] = mapped_column(String(30))
    original_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    approved_variation_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    revised_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    previous_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    claimed_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    wir_supported_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    eligible_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), default=Decimal("0"), nullable=False)
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 4), default=Decimal("0"), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)
    flags: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    variance_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class EvidenceRef(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "evidence_refs"

    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    source_type: Mapped[str] = mapped_column(String(60), nullable=False)
    source_id: Mapped[str] = mapped_column(String(60), nullable=False)
    document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("project_documents.id", ondelete="SET NULL"))
    page_number: Mapped[int | None] = mapped_column(Integer)
    locator: Mapped[str | None] = mapped_column(String(250))
    quote: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
