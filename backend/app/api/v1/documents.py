from __future__ import annotations

import uuid
from collections import Counter

from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import project_ctx, require
from app.core.config import get_settings
from app.core.errors import ForbiddenError, NotFoundError, ValidationAppError
from app.core.permissions import Cap
from app.core.security import sha256_hex
from app.db.base import utcnow
from app.db.session import get_db
from app.models import (
    BrainChunk,
    DocumentPage,
    DocumentStatus,
    DocumentTable,
    DocumentVersion,
    ExtractedEntity,
    ProcessingJob,
    Project,
    ProjectDocument,
    ProjectEventKind,
    RecordLink,
    User,
)
from app.models.documents import ProcessingJobStatus
from app.services import ingestion, retrieval
from app.services import events as events_service
from app.services.storage import build_storage_key, get_store, read_version_bytes, sign_download_token, verify_download_token

router = APIRouter(prefix="/documents", tags=["documents"])

ALLOWED_MIME = {
    "application/pdf",
    "text/csv",
    "text/plain",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/png",
    "image/jpeg",
    "image/tiff",
    "image/webp",
    "application/octet-stream",
}
ALLOWED_SUFFIX = {
    ".pdf", ".docx", ".xlsx", ".csv", ".txt", ".png", ".jpg", ".jpeg", ".tiff", ".webp",
    ".dwg", ".dxf", ".ifc", ".step", ".stp",
}


def _serialize_document(doc: ProjectDocument, db: Session) -> dict:
    pages = db.execute(select(func.count(DocumentPage.id)).where(DocumentPage.document_id == doc.id)).scalar_one()
    versions = db.execute(select(func.count(DocumentVersion.id)).where(DocumentVersion.document_id == doc.id)).scalar_one()
    jobs = db.execute(
        select(ProcessingJob.status, func.count(ProcessingJob.id))
        .where(ProcessingJob.document_id == doc.id)
        .group_by(ProcessingJob.status)
    ).all()
    return {
        "id": str(doc.id),
        "project_id": str(doc.project_id),
        "filename": doc.filename,
        "mime_type": doc.mime_type,
        "size_bytes": doc.size_bytes,
        "sha256": doc.sha256,
        "category": doc.category.value,
        "status": doc.status.value,
        "capability_notes": doc.capability_notes,
        "current_version": doc.current_version,
        "uploaded_by": str(doc.uploaded_by),
        "created_at": doc.created_at.isoformat(),
        "updated_at": doc.updated_at.isoformat(),
        "page_count": pages,
        "version_count": versions,
        "processing": {str(status.value): count for status, count in jobs},
        "meta": doc.meta or {},
    }


@router.get("")
def list_documents(ctx: dict = require(Cap.DOCUMENTS_VIEW), status: str | None = None, category: str | None = None, q: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    stmt = select(ProjectDocument).where(ProjectDocument.project_id == project.id)
    if status:
        stmt = stmt.where(ProjectDocument.status == DocumentStatus(status))
    if category:
        stmt = stmt.where(ProjectDocument.category == category)
    if q:
        stmt = stmt.where(ProjectDocument.filename.ilike(f"%{q}%"))
    rows = db.execute(stmt.order_by(ProjectDocument.created_at.desc())).scalars()
    return {"documents": [_serialize_document(d, db) for d in rows]}


@router.post("")
def upload_document(ctx: dict = require(Cap.DOCUMENTS_UPLOAD), file: UploadFile = File(...), category: str | None = Form(default=None)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    settings = get_settings()

    filename = (file.filename or "upload.bin").strip()
    suffix = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if suffix not in ALLOWED_SUFFIX:
        raise ValidationAppError(f"File type '{suffix or 'unknown'}' is not allowed", details={"allowed": sorted(ALLOWED_SUFFIX)})
    data = file.file.read()
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise ValidationAppError(f"File exceeds the {settings.max_upload_size_mb} MB limit")
    if len(data) == 0:
        raise ValidationAppError("Empty file")

    signature = data[:12]
    detected_mime = file.content_type or "application/octet-stream"
    if not _signature_matches(suffix, signature):
        raise ValidationAppError("File signature does not match the declared extension")

    digest = sha256_hex(data)
    existing = db.execute(
        select(ProjectDocument).where(
            ProjectDocument.project_id == project.id, ProjectDocument.sha256 == digest, ProjectDocument.status != DocumentStatus.FAILED
        )
    ).scalars().first()
    duplicate_of = str(existing.id) if existing else None

    from app.models import DocumentCategory

    meta: dict = {"duplicate_of": duplicate_of} if duplicate_of else {}
    chosen_category = DocumentCategory.OTHER
    if category:
        try:
            chosen_category = DocumentCategory(category.strip().lower())
            meta["category_locked"] = True
        except ValueError:
            raise ValidationAppError(f"Invalid document category: {category}")

    document = ProjectDocument(
        project_id=project.id,
        filename=filename,
        mime_type=detected_mime,
        size_bytes=len(data),
        sha256=digest,
        category=chosen_category,
        uploaded_by=user.id,
        status=DocumentStatus.PENDING,
        storage_key="",
        meta=meta,
    )
    db.add(document)
    db.flush()
    version = DocumentVersion(
        document_id=document.id,
        project_id=project.id,
        version_number=1,
        storage_key="",
        sha256=digest,
        size_bytes=len(data),
        content_bytes=data if len(data) <= 25 * 1024 * 1024 else None,
        uploaded_by=user.id,
        note="Initial upload",
    )
    db.add(version)
    db.flush()
    key = build_storage_key(project.organization_id, project.id, document.id, 1, filename)
    get_store().put(key, data, detected_mime)
    version.storage_key = key
    document.storage_key = key
    ingestion.enqueue_document_jobs(db, document, version)
    events_service.record_event(
        db,
        project_id=project.id,
        event_type=ProjectEventKind.DOCUMENT_UPLOADED.value,
        summary=f"Document uploaded: {filename}",
        actor_user_id=user.id,
        document_id=document.id,
        document_revision="v1",
        record_type="document",
        record_id=str(document.id),
        new_version="v1",
        evidence=[{"document_id": str(document.id), "filename": filename}],
        metadata={"duplicate_of": duplicate_of} if duplicate_of else {},
    )
    db.commit()
    db.refresh(document)
    return {"document": _serialize_document(document, db), "duplicate_of": duplicate_of}


def _signature_matches(suffix: str, signature: bytes) -> bool:
    checks = {
        ".pdf": signature.startswith(b"%PDF"),
        ".png": signature.startswith(b"\x89PNG"),
        ".jpg": signature.startswith(b"\xff\xd8\xff"),
        ".jpeg": signature.startswith(b"\xff\xd8\xff"),
        ".gif": signature.startswith(b"GIF8"),
        ".webp": signature[:4] == b"RIFF" and signature[8:12] == b"WEBP",
    }
    if suffix in checks:
        return checks[suffix]
    return True


@router.get("/search")
def search_documents(q: str, ctx: dict = require(Cap.BRAIN_SEARCH), limit: int = 8, category: str | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    hits = retrieval.search(db, project_id=project.id, query=q, limit=min(limit, 25), category=category)
    doc_ids = {uuid.UUID(h.document_id) for h in hits if h.document_id}
    flagged_ids = {
        d.id for d in db.execute(select(ProjectDocument).where(ProjectDocument.id.in_(doc_ids))).scalars()
        if (d.meta or {}).get("security_flags")
    } if doc_ids else set()
    from app.services.security_redaction import contains_injection_payload, redact_injection_payload

    return {
        "query": q,
        "hits": [
            {
                "chunk_id": h.chunk_id,
                "document_id": h.document_id,
                "filename": h.filename,
                "page_number": h.page_number,
                "category": h.category,
                "score": h.score,
                "keyword_score": h.keyword_score,
                "vector_score": h.vector_score,
                "identifier_score": h.identifier_score,
                "reasons": h.reasons,
                "security_flagged": (
                    (bool(h.document_id) and uuid.UUID(h.document_id) in flagged_ids)
                    or contains_injection_payload(h.content)
                ),
                "excerpt": (
                    ""
                    if (
                        (bool(h.document_id) and uuid.UUID(h.document_id) in flagged_ids)
                        or contains_injection_payload(h.content)
                    )
                    else redact_injection_payload(h.content[:800])
                ),
            }
            for h in hits
        ],
    }


@router.get("/brain/stats")
def brain_stats(ctx: dict = require(Cap.BRAIN_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    chunk_count = db.execute(select(func.count(BrainChunk.id)).where(BrainChunk.project_id == project.id)).scalar_one()
    doc_status = db.execute(
        select(ProjectDocument.status, func.count(ProjectDocument.id))
        .where(ProjectDocument.project_id == project.id)
        .group_by(ProjectDocument.status)
    ).all()
    categories = db.execute(
        select(ProjectDocument.category, func.count(ProjectDocument.id))
        .where(ProjectDocument.project_id == project.id)
        .group_by(ProjectDocument.category)
    ).all()
    entity_types = db.execute(
        select(ExtractedEntity.entity_type, func.count(ExtractedEntity.id))
        .where(ExtractedEntity.project_id == project.id)
        .group_by(ExtractedEntity.entity_type)
    ).all()
    failed_jobs = db.execute(
        select(func.count(ProcessingJob.id)).where(
            ProcessingJob.project_id == project.id, ProcessingJob.status == ProcessingJobStatus.FAILED
        )
    ).scalar_one()
    from app.services import embeddings

    settings = get_settings()
    ai_on = bool(settings.ai_api_key) and settings.ai_provider != "none"
    return {
        "chunks": chunk_count,
        "documents_by_status": {s.value: c for s, c in doc_status},
        "documents_by_category": {c.value: n for c, n in categories},
        "entities_by_type": {t: n for t, n in entity_types},
        "failed_processing_jobs": failed_jobs,
        "embedding_engine": embeddings.embedding_engine(),
        "ai_provider_configured": ai_on,
        "ai_model": settings.ai_model if ai_on else None,
    }


@router.get("/{document_id}")
def get_document(document_id: uuid.UUID, ctx: dict = require(Cap.DOCUMENTS_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    doc = db.get(ProjectDocument, document_id)
    if doc is None or doc.project_id != project.id:
        raise NotFoundError("Document not found")
    versions = db.execute(
        select(DocumentVersion).where(DocumentVersion.document_id == doc.id).order_by(DocumentVersion.version_number.desc())
    ).scalars()
    entities = db.execute(
        select(ExtractedEntity).where(ExtractedEntity.document_id == doc.id).order_by(ExtractedEntity.created_at.desc()).limit(300)
    ).scalars()
    links = db.execute(
        select(RecordLink).where(RecordLink.project_id == project.id).limit(0)
    ).scalars()
    related_docs = []
    if entities:
        values = list({e.normalized_value for e in entities if e.entity_type in {"drawing_no", "boq_ref", "wir_ref", "mir_ref", "clause_ref"}})[:20]
        for value in values:
            peers = db.execute(
                select(ExtractedEntity.document_id)
                .where(
                    ExtractedEntity.project_id == project.id,
                    ExtractedEntity.normalized_value == value,
                    ExtractedEntity.document_id != doc.id,
                )
                .limit(5)
            ).scalars()
            for peer in set(peers):
                if peer not in related_docs:
                    related_docs.append(str(peer))
    return {
        "document": _serialize_document(doc, db),
        "versions": [
            {
                "id": str(v.id),
                "version_number": v.version_number,
                "sha256": v.sha256,
                "size_bytes": v.size_bytes,
                "note": v.note,
                "created_at": v.created_at.isoformat(),
            }
            for v in versions
        ],
        "entities": [
            {
                "entity_type": e.entity_type,
                "value": e.value,
                "page_number": e.page_number,
                "confidence": e.confidence,
            }
            for e in entities
        ],
        "related_document_ids": related_docs[:20],
    }


@router.get("/{document_id}/pages")
def get_pages(document_id: uuid.UUID, ctx: dict = require(Cap.DOCUMENTS_VIEW)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    doc = db.get(ProjectDocument, document_id)
    if doc is None or doc.project_id != project.id:
        raise NotFoundError("Document not found")
    security_flags = (doc.meta or {}).get("security_flags") or []
    if security_flags:
        return {
            "quarantined": True,
            "quarantine_reason": "This document contains an embedded prompt-injection instruction and has been quarantined. Raw content is withheld server-side to protect users and AI agents.",
            "pages": [],
            "tables": [],
        }
    pages = db.execute(
        select(DocumentPage).where(DocumentPage.document_id == doc.id).order_by(DocumentPage.page_number)
    ).scalars()
    tables = db.execute(select(DocumentTable).where(DocumentTable.document_id == doc.id)).scalars()
    return {
        "quarantined": False,
        "pages": [{"page_number": p.page_number, "text": p.text} for p in pages],
        "tables": [
            {"page_number": t.page_number, "table_index": t.table_index, "headers": t.headers, "rows": t.rows[:200]}
            for t in tables
        ],
    }


@router.post("/{document_id}/download-link")
def create_download_link(document_id: uuid.UUID, ctx: dict = require(Cap.DOCUMENTS_VIEW), version_id: uuid.UUID | None = None) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    user: User = ctx["user"]
    doc = db.get(ProjectDocument, document_id)
    if doc is None or doc.project_id != project.id:
        raise NotFoundError("Document not found")
    if (doc.meta or {}).get("security_flags"):
        raise ForbiddenError("This document is quarantined due to an embedded prompt-injection instruction. Download is disabled for safety.")
    if version_id is None:
        version = db.execute(
            select(DocumentVersion).where(DocumentVersion.document_id == doc.id).order_by(DocumentVersion.version_number.desc()).limit(1)
        ).scalar_one()
    else:
        version = db.get(DocumentVersion, version_id)
        if version is None or version.document_id != doc.id:
            raise NotFoundError("Document version not found")
    token = sign_download_token(document_id=doc.id, version_id=version.id, user_id=user.id)
    return {"token": token, "expires_in_seconds": get_settings().download_link_ttl_seconds}


@router.get("/download/{token}")
def download(token: str, db: Session = Depends(get_db)) -> Response:
    try:
        parsed = verify_download_token(token)
    except ValueError as exc:
        raise ForbiddenError("Download link is invalid or expired") from exc
    version = db.get(DocumentVersion, parsed["version_id"])
    if version is None:
        raise NotFoundError("Document version not found")
    document = db.get(ProjectDocument, parsed["document_id"])
    if document is None or version.document_id != document.id:
        raise NotFoundError("Document not found")
    if (document.meta or {}).get("security_flags"):
        raise ForbiddenError("This document is quarantined due to an embedded prompt-injection instruction. Download is disabled for safety.")
    try:
        data = read_version_bytes(version)
    except FileNotFoundError as exc:
        raise NotFoundError(str(exc)) from exc
    return Response(
        content=data,
        media_type=document.mime_type,
        headers={"Content-Disposition": f'attachment; filename="{document.filename}"', "Cache-Control": "no-store"},
    )


@router.post("/{document_id}/reprocess")
def reprocess(document_id: uuid.UUID, ctx: dict = require(Cap.DOCUMENTS_UPLOAD)) -> dict:
    db: Session = ctx["db"]
    project: Project = ctx["project"]
    doc = db.get(ProjectDocument, document_id)
    if doc is None or doc.project_id != project.id:
        raise NotFoundError("Document not found")
    version = db.get(DocumentVersion, db.execute(
        select(DocumentVersion.id).where(DocumentVersion.document_id == doc.id).order_by(DocumentVersion.version_number.desc()).limit(1)
    ).scalar_one())
    db.execute(
        ProcessingJob.__table__.delete().where(
            ProcessingJob.document_id == doc.id,
            ProcessingJob.status.in_([ProcessingJobStatus.QUEUED, ProcessingJobStatus.RETRYING, ProcessingJobStatus.FAILED]),
        )
    )
    ingestion.enqueue_document_jobs(db, doc, version)
    doc.status = DocumentStatus.PENDING
    db.commit()
    return {"ok": True}
