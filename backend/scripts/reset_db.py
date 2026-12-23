from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import psycopg
from alembic import command
from alembic.config import Config

from app.core.config import get_settings


def reset() -> None:
    settings = get_settings()
    url = settings.database_url.replace("postgresql+psycopg://", "postgresql://")
    with psycopg.connect(url, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("DROP SCHEMA public CASCADE")
            cur.execute("CREATE SCHEMA public")
            cur.execute("GRANT ALL ON SCHEMA public TO buildmind")
            cur.execute("GRANT ALL ON SCHEMA public TO public")
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(cfg, "head")

    from app.db.session import SessionLocal
    from app.services.agents import seed_templates

    db = SessionLocal()
    try:
        seed_templates(db)
    finally:
        db.close()
    print("Database reset, migrated to head, and seeded.")


if __name__ == "__main__":
    reset()
