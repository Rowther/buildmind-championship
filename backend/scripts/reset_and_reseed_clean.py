"""Clean pre-submission reseed & deadline reset helper for BuildMind.

Run right before championship judging (e.g., Jan 3 or Jan 4 morning):
  1. Dry-run (inspect counts without modifying anything):
       .venv\\Scripts\\python.exe scripts\\reset_and_reseed_clean.py --dry-run
  2. Against local Postgres:
       .venv\\Scripts\\python.exe scripts\\reset_and_reseed_clean.py
  3. Against live Render Postgres (set DATABASE_URL env var in shell):
       $env:DATABASE_URL="postgresql://..."
       .venv\\Scripts\\python.exe scripts\\reset_and_reseed_clean.py

Guarantees:
  - CLM-001 notice_deadline = CURRENT_DATE + 3 days (reads "3D" during judging)
  - Owner = Aisha Al Mansoori (demo@buildmind.dev), QS = Omar Haddad (qs@buildmind.dev)
  - Removes stale test conversations, messages, tasks, notifications, chat security alerts, and AI BOQ approvals
  - Keeps clean baseline: 3 approvals (VO-001, IPC-04, VO-002), 2 seeded PDFs (VO-002 quarantined), frozen demo numbers
  - Rollback safety: wraps all mutations in one transaction; pass --dry-run to preview first.
"""

from __future__ import annotations

import argparse
import sys
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import delete, func, select

from app.db.session import SessionLocal
from app.models import (
    AdjustmentStatus,
    AgentTask,
    ApprovalRequest,
    ApprovalRequestType,
    ApprovalStatus,
    BoqAdjustment,
    Claim,
    Conversation,
    ConversationMessage,
    Notification,
    Project,
    ProjectDocument,
    ProjectEvent,
    ProjectStatus,
    User,
)


def _snapshot(db, project_id) -> dict[str, int | str]:
    clm = db.execute(
        select(Claim).where(Claim.project_id == project_id, Claim.claim_number == "CLM-001")
    ).scalar_one_or_none()
    return {
        "conversations": db.execute(
            select(func.count(Conversation.id)).where(Conversation.project_id == project_id)
        ).scalar_one(),
        "messages": db.execute(
            select(func.count(ConversationMessage.id)).where(ConversationMessage.project_id == project_id)
        ).scalar_one(),
        "agent_tasks": db.execute(
            select(func.count(AgentTask.id)).where(AgentTask.project_id == project_id)
        ).scalar_one(),
        "notifications": db.execute(
            select(func.count(Notification.id)).where(Notification.project_id == project_id)
        ).scalar_one(),
        "unread_notifications": db.execute(
            select(func.count(Notification.id)).where(
                Notification.project_id == project_id, Notification.read_at.is_(None)
            )
        ).scalar_one(),
        "open_approvals": db.execute(
            select(func.count(ApprovalRequest.id)).where(
                ApprovalRequest.project_id == project_id,
                ApprovalRequest.status.in_([ApprovalStatus.SUBMITTED, ApprovalStatus.UNDER_REVIEW, ApprovalStatus.CHANGES_REQUESTED]),
            )
        ).scalar_one(),
        "security_alert_events": db.execute(
            select(func.count(ProjectEvent.id)).where(
                ProjectEvent.project_id == project_id, ProjectEvent.event_type == "agent.security_alert"
            )
        ).scalar_one(),
        "clm_001_deadline": clm.notice_deadline.isoformat() if (clm and clm.notice_deadline) else "none",
    }


def clean_demo_state(*, dry_run: bool = False) -> dict[str, dict]:
    db = SessionLocal()
    try:
        mht = db.execute(select(Project).where(Project.code == "MHT-01")).scalar_one_or_none()
        if mht is None:
            print("MHT-01 not found — run scripts/seed_demo.py first.")
            return {}

        before = _snapshot(db, mht.id)
        print("BEFORE:", before)
        if dry_run:
            print("DRY RUN — no changes written.")
            return {"before": before, "after": before}

        # 1. Lock stable identities & active status
        mht.status = ProjectStatus.ACTIVE
        mht.retention_percent = Decimal("5.000")
        owner = db.execute(select(User).where(User.email == "demo@buildmind.dev")).scalar_one_or_none()
        if owner:
            owner.full_name = "Aisha Al Mansoori"
        qs = db.execute(select(User).where(User.email == "qs@buildmind.dev")).scalar_one_or_none()
        if qs:
            qs.full_name = "Omar Haddad"

        # 2. Reset CLM-001 notice deadline to today + 3 days
        target_deadline = date.today() + timedelta(days=3)
        clm = db.execute(
            select(Claim).where(Claim.project_id == mht.id, Claim.claim_number == "CLM-001")
        ).scalar_one_or_none()
        if clm:
            clm.notice_deadline = target_deadline

        # 3. Clear polluted test threads, messages, tasks, notifications & chat security alert events
        db.execute(delete(ConversationMessage).where(ConversationMessage.project_id == mht.id))
        db.execute(delete(Conversation).where(Conversation.project_id == mht.id))
        db.execute(delete(Notification).where(Notification.project_id == mht.id))
        db.execute(delete(AgentTask).where(AgentTask.project_id == mht.id))
        db.execute(
            delete(ProjectEvent).where(
                ProjectEvent.project_id == mht.id,
                ProjectEvent.event_type == "agent.security_alert",
                ProjectEvent.record_type != "project_document",
            )
        )

        # Dedupe document security flags down to 1 canonical quarantined entry per flagged doc
        flagged_docs = [
            d for d in db.execute(select(ProjectDocument).where(ProjectDocument.project_id == mht.id)).scalars()
            if (d.meta or {}).get("security_flags")
        ]
        for d in flagged_docs:
            meta = dict(d.meta or {})
            flags = list(meta.get("security_flags") or [])
            if len(flags) > 1:
                meta["security_flags"] = [flags[-1]]
                d.meta = meta

        # 4. Keep clean baseline 3 approvals (VO-001, IPC-04, VO-002) — hero run queues C-201 on demand
        ai_aps = db.execute(
            select(ApprovalRequest).where(
                ApprovalRequest.project_id == mht.id,
                ApprovalRequest.request_type == ApprovalRequestType.BOQ_ADJUSTMENT,
            )
        ).scalars().all()
        for ap in ai_aps:
            if ap.source_record_id:
                adj = db.get(BoqAdjustment, ap.source_record_id)
                if adj and adj.status == AdjustmentStatus.PROPOSED:
                    db.delete(adj)
            db.delete(ap)

        # Dedupe document agent.security_alert events down to 1 per doc
        doc_sec_events = list(
            db.execute(
                select(ProjectEvent).where(
                    ProjectEvent.project_id == mht.id,
                    ProjectEvent.event_type == "agent.security_alert",
                    ProjectEvent.record_type == "project_document",
                ).order_by(ProjectEvent.occurred_at.asc())
            ).scalars()
        )
        seen_doc_ids: set[str] = set()
        for ev in doc_sec_events:
            rid = str(ev.record_id or "")
            if rid in seen_doc_ids:
                db.delete(ev)
            else:
                seen_doc_ids.add(rid)

        db.commit()
        after = _snapshot(db, mht.id)
        print("AFTER: ", after)
        print(
            f"CLEAN STATE READY: {after['open_approvals']} base approvals, "
            f"{after['conversations']} threads, {after['notifications']} notifications, "
            f"CLM-001 = {after['clm_001_deadline']} (+3 days)."
        )
        return {"before": before, "after": after}
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Clean BuildMind MHT-01 demo state for judging.")
    parser.add_argument("--dry-run", action="store_true", help="Print counts without modifying the database.")
    args = parser.parse_args()
    clean_demo_state(dry_run=args.dry_run)
