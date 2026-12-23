from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import AgentTask, ProcessingJob, ProcessingJobStatus, TaskStatus

STALE_LOCK_SECONDS = 300


def claim_processing_job(db: Session, worker_id: str) -> ProcessingJob | None:
    now = utcnow()
    stale_before = now - timedelta(seconds=STALE_LOCK_SECONDS)
    stmt = (
        select(ProcessingJob)
        .where(
            ProcessingJob.status.in_(
                [ProcessingJobStatus.QUEUED, ProcessingJobStatus.RETRYING, ProcessingJobStatus.RUNNING]
            ),
            ProcessingJob.next_run_at <= now,
            (ProcessingJob.locked_at.is_(None)) | (ProcessingJob.locked_at < stale_before),
        )
        .order_by(ProcessingJob.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    job = db.execute(stmt).scalar_one_or_none()
    if job is None:
        return None
    job.status = ProcessingJobStatus.RUNNING
    job.locked_by = worker_id
    job.locked_at = now
    job.attempts += 1
    job.started_at = job.started_at or now
    db.commit()
    return job


def claim_agent_task(db: Session, worker_id: str) -> AgentTask | None:
    now = utcnow()
    stale_before = now - timedelta(seconds=STALE_LOCK_SECONDS)
    stmt = (
        select(AgentTask)
        .where(
            AgentTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING]),
            AgentTask.scheduled_for <= now,
            (AgentTask.locked_at.is_(None)) | (AgentTask.locked_at < stale_before),
        )
        .order_by(AgentTask.priority, AgentTask.scheduled_for)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    task = db.execute(stmt).scalar_one_or_none()
    if task is None:
        return None
    task.status = TaskStatus.RUNNING
    task.locked_by = worker_id
    task.locked_at = now
    task.attempts += 1
    task.started_at = task.started_at or now
    db.commit()
    return task


def release_stale_locks(db: Session) -> int:
    now = utcnow()
    stale_before = now - timedelta(seconds=STALE_LOCK_SECONDS)
    count = 0
    for job in db.execute(
        select(ProcessingJob).where(
            ProcessingJob.status == ProcessingJobStatus.RUNNING, ProcessingJob.locked_at < stale_before
        )
    ).scalars():
        job.status = ProcessingJobStatus.RETRYING
        job.locked_by = None
        job.locked_at = None
        job.next_run_at = now
        count += 1
    for task in db.execute(
        select(AgentTask).where(TaskStatus.RUNNING == AgentTask.status, AgentTask.locked_at < stale_before)
    ).scalars():
        task.status = TaskStatus.QUEUED
        task.locked_by = None
        task.locked_at = None
        task.scheduled_for = now
        count += 1
    db.commit()
    return count
