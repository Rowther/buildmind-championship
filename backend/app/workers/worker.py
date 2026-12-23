from __future__ import annotations

import logging
import os
import socket
import threading
import time
import uuid

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models import ProcessingJobStatus, TaskStatus
from app.services import agents as agents_service
from app.services import ingestion, queue

logger = logging.getLogger("buildmind.worker")


class Worker:
    def __init__(self) -> None:
        settings = get_settings()
        self.worker_id = f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"
        self.poll_interval = settings.worker_poll_interval_seconds
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None:
            return
        self._thread = threading.Thread(target=self._loop, name="buildmind-worker", daemon=True)
        self._thread.start()
        logger.info("Worker %s started", self.worker_id)

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)
            self._thread = None

    def _loop(self) -> None:
        while not self._stop.is_set():
            worked = False
            try:
                worked = self.process_once()
            except Exception:
                logger.exception("worker iteration failed")
            if not worked:
                self._stop.wait(self.poll_interval)

    def process_once(self) -> bool:
        did_work = False
        db = SessionLocal()
        try:
            job = queue.claim_processing_job(db, self.worker_id)
            if job is not None:
                did_work = True
                try:
                    ingestion.run_stage(db, job)
                    db.commit()
                    ingestion.mark_job_result(db, job, None)
                    db.commit()
                except Exception as exc:
                    db.rollback()
                    job = db.merge(job)
                    db.refresh(job)
                    ingestion.mark_job_result(db, job, str(exc))
                    db.commit()
                    logger.warning("processing job %s failed: %s", job.id, exc)
        finally:
            db.close()

        db = SessionLocal()
        try:
            task = queue.claim_agent_task(db, self.worker_id)
            if task is not None:
                did_work = True
                try:
                    result = agents_service.run_task(db, task.id)
                    db.commit()
                    if result.get("error"):
                        logger.warning("agent task %s error: %s", task.id, result["error"])
                except Exception as exc:
                    db.rollback()
                    logger.exception("agent task %s crashed", task.id)
        finally:
            db.close()

        db = SessionLocal()
        try:
            recovered = queue.release_stale_locks(db)
            if recovered:
                logger.info("recovered %s stale locks", recovered)
        finally:
            db.close()
        return did_work


def process_all_pending(max_iterations: int = 500) -> int:
    worker = Worker()
    count = 0
    for _ in range(max_iterations):
        if not worker.process_once():
            break
        count += 1
    return count


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    settings = get_settings()
    worker = Worker()
    worker.start()
    logger.info("BuildMind worker running (Ctrl+C to stop)")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        worker.stop()
