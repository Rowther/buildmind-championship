"""Clean pre-submission reseed & deadline reset helper for BuildMind.

Run right before championship judging (e.g., Jan 3 or Jan 4 morning):
  1. Against local Postgres:
       .venv\\Scripts\\python.exe scripts\\reset_and_reseed_clean.py
  2. Against live Render Postgres (set DATABASE_URL env var in shell):
       $env:DATABASE_URL="postgresql://..."
       .venv\\Scripts\\python.exe scripts\\reset_and_reseed_clean.py

Guarantees:
  - CLM-001 notice_deadline = CURRENT_DATE + 3 days (reads "3D" during judging)
  - Owner = Aisha Al Mansoori (demo@buildmind.dev), QS = Omar Haddad (qs@buildmind.dev)
  - Removes stale test conversations, notifications, and duplicate C-201 approvals
  - Keeps frozen demo numbers: AED 70,400 / 220 m3 / CLM-001 AED 95,000 / VO-001 185,000 / VO-002 42,000
"""

from __future__ import annotations

import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from decimal import Decimal
from sqlalchemy import delete, select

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
    ProjectStatus,
    User,
)


def clean_demo_state() -> None:
    db = SessionLocal()
    try:
        mht = db.execute(select(Project).where(Project.code == "MHT-01")).scalar_one_or_none()
        if mht is None:
            print("MHT-01 not found — run scripts/seed_demo.py first.")
            return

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
        clm = db.execute(select(Claim).where(Claim.project_id == mht.id, Claim.claim_number == "CLM-001")).scalar_one_or_none()
        if clm:
            clm.notice_deadline = target_deadline
            print(f"CLM-001 notice_deadline reset -> {target_deadline.isoformat()} (3 days)")

        # 3. Clear polluted test threads, tasks & notifications
        db.execute(delete(ConversationMessage).where(ConversationMessage.project_id == mht.id))
        db.execute(delete(Conversation).where(Conversation.project_id == mht.id))
        db.execute(delete(Notification).where(Notification.project_id == mht.id))
        db.execute(delete(AgentTask).where(AgentTask.project_id == mht.id))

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

        db.commit()
        rem_aps = db.execute(
            select(ApprovalRequest).where(
                ApprovalRequest.project_id == mht.id,
                ApprovalRequest.status.in_([ApprovalStatus.SUBMITTED, ApprovalStatus.UNDER_REVIEW]),
            )
        ).scalars().all()
        print(f"CLEAN STATE READY: {len(rem_aps)} base approvals, 0 stale threads/notifications, CLM-001 = +3 days.")
    finally:
        db.close()


if __name__ == "__main__":
    clean_demo_state()
