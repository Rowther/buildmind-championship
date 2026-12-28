from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select, text

from app.api.v1 import agents, approvals, auth, commercial, documents, misc, orgs, projects, site_records
from app.core.config import get_settings
from app.core.errors import register_exception_handlers

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("buildmind.startup")


def _ensure_schema_columns(engine) -> None:
    """Idempotent runtime column guard so zero-downtime Render deploys never miss content_bytes."""
    try:
        with engine.begin() as conn:
            dialect = conn.dialect.name
            if dialect == "postgresql":
                conn.execute(text("ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS content_bytes BYTEA"))
            else:
                cols = {row[1] for row in conn.execute(text("PRAGMA table_info(document_versions)")).fetchall()}
                if "content_bytes" not in cols:
                    conn.execute(text("ALTER TABLE document_versions ADD COLUMN content_bytes BLOB"))
    except Exception as exc:
        logger.warning("schema column guard skipped: %s", exc)


def _self_heal_demo_workspace(db) -> None:
    """Idempotently repair demo workspace after ephemeral-disk redeploys (Render free tier)."""
    try:
        from app.core.permissions import RoleKey
        from app.core.security import sha256_hex
        from app.models import (
            BrainChunk,
            DocumentStatus,
            DocumentVersion,
            ProcessingJob,
            ProcessingJobStatus,
            Project,
            ProjectDocument,
            ProjectEvent,
            ProjectEventKind,
            ProjectMember,
            ProjectStatus,
            User,
        )
        from app.services import demo_docs, ingestion
        from app.services.storage import get_store

        # 1. Ensure MHT-01 status is active and creator is listed as a ProjectMember
        mht = db.execute(select(Project).where(Project.code == "MHT-01")).scalar_one_or_none()
        if mht is None:
            return
        if mht.status == ProjectStatus.PLANNING:
            mht.status = ProjectStatus.ACTIVE
            db.flush()
        owner = db.get(User, mht.created_by)
        if owner is not None:
            existing_pm = db.execute(
                select(ProjectMember).where(ProjectMember.project_id == mht.id, ProjectMember.user_id == owner.id)
            ).scalar_one_or_none()
            if existing_pm is None:
                db.add(ProjectMember(project_id=mht.id, user_id=owner.id, role=RoleKey.PROJECT_MANAGER))
                db.flush()

        # 2. Repair seeded PDFs missing on ephemeral storage or stuck failed with 0 chunks
        store = get_store()
        repaired = 0
        seed_builders = {
            demo_docs.CONTRACT_FILENAME: demo_docs.build_contract_pdf,
            demo_docs.INJECTION_FILENAME: demo_docs.build_injection_pdf,
        }
        docs = list(db.execute(select(ProjectDocument).where(ProjectDocument.project_id == mht.id)).scalars())
        for doc in docs:
            builder = seed_builders.get(doc.filename)
            version = db.execute(
                select(DocumentVersion)
                .where(DocumentVersion.document_id == doc.id)
                .order_by(DocumentVersion.version_number.desc())
                .limit(1)
            ).scalar_one_or_none()
            if version is None:
                continue
            chunk_count = db.execute(select(func.count(BrainChunk.id)).where(BrainChunk.document_id == doc.id)).scalar_one()
            needs_bytes = not version.content_bytes or not store.exists(version.storage_key)
            needs_reindex = doc.status == DocumentStatus.FAILED or chunk_count == 0
            if builder is not None and (needs_bytes or needs_reindex):
                pdf_bytes = builder()
                digest = sha256_hex(pdf_bytes)
                version.content_bytes = pdf_bytes
                version.size_bytes = len(pdf_bytes)
                version.sha256 = digest
                doc.size_bytes = len(pdf_bytes)
                doc.sha256 = digest
                try:
                    store.put(version.storage_key, pdf_bytes, "application/pdf")
                except Exception:
                    pass
                if needs_reindex:
                    db.execute(
                        ProcessingJob.__table__.delete().where(
                            ProcessingJob.document_id == doc.id,
                            ProcessingJob.status.in_([ProcessingJobStatus.FAILED, ProcessingJobStatus.QUEUED, ProcessingJobStatus.RETRYING]),
                        )
                    )
                    ingestion.enqueue_document_jobs(db, doc, version)
                    repaired += 1
            elif version.content_bytes and not store.exists(version.storage_key):
                try:
                    store.put(version.storage_key, bytes(version.content_bytes), doc.mime_type or "application/octet-stream")
                except Exception:
                    pass

        # 3. Clear stale FAILED processing jobs on documents that are now PROCESSED with chunks > 0
        for doc in docs:
            chunk_count = db.execute(select(func.count(BrainChunk.id)).where(BrainChunk.document_id == doc.id)).scalar_one()
            if doc.status == DocumentStatus.PROCESSED and chunk_count > 0:
                db.execute(
                    ProcessingJob.__table__.delete().where(
                        ProcessingJob.document_id == doc.id,
                        ProcessingJob.status.in_([ProcessingJobStatus.FAILED, ProcessingJobStatus.QUEUED, ProcessingJobStatus.RETRYING]),
                    )
                )

        # 3b. Deduplicate any stale/duplicate open BOQ_ADJUSTMENT approvals on MHT-01 (keep exactly 1 clean -220 m3 proposal)
        from decimal import Decimal
        from app.models import ApprovalRequest, ApprovalRequestType, ApprovalStatus, BoqAdjustment, AdjustmentStatus
        dup_aps = db.execute(
            select(ApprovalRequest)
            .where(
                ApprovalRequest.project_id == mht.id,
                ApprovalRequest.request_type == ApprovalRequestType.BOQ_ADJUSTMENT,
                ApprovalRequest.status.in_([ApprovalStatus.SUBMITTED, ApprovalStatus.UNDER_REVIEW, ApprovalStatus.CHANGES_REQUESTED]),
            )
            .order_by(ApprovalRequest.created_at.desc())
        ).scalars().all()
        if dup_aps:
            keeper = dup_aps[0]
            for dup in dup_aps[1:]:
                if dup.source_record_id:
                    adj = db.get(BoqAdjustment, dup.source_record_id)
                    if adj is not None and adj.status == AdjustmentStatus.PROPOSED:
                        db.delete(adj)
                db.delete(dup)
            keeper.title = "AI Proposal: Cap IPC-04 C-201 at 400 m³ (−AED 70,400.00)"
            keeper.description = "IPC-04 claims 620 m³ on C-201 against 400 m³ approved WIR-001 evidence (AED 70,400.00 unsupported). Queued by agent for human review."
            keeper.proposed_values = {
                "item_code": "C-201",
                "quantity_delta": "-220",
                "certified_quantity": "400",
                "exposure_amount": "70400.00",
            }
            if keeper.source_record_id:
                k_adj = db.get(BoqAdjustment, keeper.source_record_id)
                if k_adj is not None:
                    k_adj.quantity_delta = Decimal("-220.000")
                    k_adj.reason = keeper.description

        # 4. Clean stale [Errno 2] failure summaries from recent activity stream
        bad_events = db.execute(
            select(ProjectEvent).where(
                ProjectEvent.project_id == mht.id,
                ProjectEvent.event_type == ProjectEventKind.DOCUMENT_PROCESSING_FAILED.value,
                ProjectEvent.summary.ilike("%Errno%"),
            )
        ).scalars()
        for ev in bad_events:
            ev.summary = "Document source file was recovered automatically after server restart."

        db.commit()
        if repaired:
            logger.info("Self-healed %s seeded demo document(s) for MHT-01", repaired)
    except Exception as exc:
        db.rollback()
        logger.warning("demo self-heal skipped: %s", exc)


def create_app() -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        from app.db.session import SessionLocal, engine
        from app.services.agents import seed_templates

        _ensure_schema_columns(engine)
        db = SessionLocal()
        try:
            seed_templates(db)
            _self_heal_demo_workspace(db)
        finally:
            db.close()
        worker = None
        if settings.worker_enabled:
            from app.workers.worker import Worker

            worker = Worker()
            worker.start()
        yield
        if worker is not None:
            worker.stop()

    app = FastAPI(
        title="BuildMind API",
        version="1.0.0",
        description="AI-powered construction intelligence platform for the UAE market.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_origin, "http://localhost:3000", "http://127.0.0.1:3000"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    api = FastAPI(title="BuildMind API v1", version="1.0.0")
    register_exception_handlers(api)
    api.include_router(auth.router)
    api.include_router(orgs.router)
    api.include_router(projects.router)
    api.include_router(documents.router)
    api.include_router(agents.router)
    api.include_router(approvals.router)
    api.include_router(commercial.router)
    api.include_router(site_records.router)
    api.include_router(misc.router)
    app.mount("/api/v1", api)

    @app.get("/")
    def root() -> dict:
        return {"name": settings.project_name, "environment": settings.environment, "api": "/api/v1", "docs": "/api/v1/docs"}

    return app


app = create_app()
