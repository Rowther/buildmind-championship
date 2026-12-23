from __future__ import annotations

import os
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://buildmind:buildmind_dev_pw@127.0.0.1:5432/buildmind_test"
)
os.environ["WORKER_ENABLED"] = "false"
os.environ["AI_PROVIDER"] = "none"
os.environ["AI_API_KEY"] = ""
os.environ["ENVIRONMENT"] = "test"
os.environ["STORAGE_PATH"] = str(BACKEND_ROOT / ".test_storage")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.core.config import get_settings  # noqa: E402

get_settings.cache_clear()
settings = get_settings()

from app.db.base import Base  # noqa: E402
from app.db.session import engine  # noqa: E402  (engine points at the test database)
import app.models  # noqa: E402,F401

TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

_SEED_TABLE = "agent_templates"


def _truncate_all() -> None:
    tables = [t.name for t in Base.metadata.sorted_tables if t.name != _SEED_TABLE]
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {', '.join(tables)} RESTART IDENTITY CASCADE"))


@pytest.fixture(scope="session", autouse=True)
def _schema() -> None:
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS unaccent"))
    Base.metadata.create_all(engine)
    db = TestingSessionLocal()
    try:
        from app.services.agents import seed_templates

        seed_templates(db)
    finally:
        db.close()
    yield
    _truncate_all()


@pytest.fixture(autouse=True)
def _clean_tables() -> None:
    _truncate_all()
    yield


@pytest.fixture()
def db():
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client():
    from app.main import app

    with TestClient(app) as c:
        yield c


class Session:
    """Helper wrapper bundling an authenticated client with org/project identifiers."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.user_id: str | None = None
        self.email: str | None = None
        self.org_id: str | None = None
        self.project_id: str | None = None

    def with_project(self):
        return {"project_id": self.project_id}


@pytest.fixture()
def owner(client) -> Session:
    return _bootstrap(client, "Marina Tower")


def _bootstrap(client: TestClient, project_name: str, org_name: str = "Emaar Contracting") -> Session:
    import uuid as _uuid

    s = Session(client)
    s.email = f"user{_uuid.uuid4().hex[:10]}@buildmind.dev"
    r = client.post(
        "/api/v1/auth/register",
        json={"email": s.email, "password": "Sup3rSecret!", "full_name": "Test Owner", "organization_name": org_name},
    )
    assert r.status_code == 200, r.text
    s.user_id = r.json()["user"]["id"]

    session = TestingSessionLocal()
    try:
        from app.models import User

        row = session.get(User, __import__("uuid").UUID(s.user_id))
        row.is_platform_admin = False
        session.commit()
    finally:
        session.close()

    r = client.post(
        "/api/v1/orgs",
        json={"name": org_name, "country": "AE", "currency": "AED", "company_type": "main_contractor"},
    )
    assert r.status_code == 200, r.text
    s.org_id = r.json()["id"]
    r = client.post(
        "/api/v1/projects",
        json={
            "name": project_name,
            "code": f"P-{_uuid.uuid4().hex[:5].upper()}",
            "organization_id": s.org_id,
            "client_name": "Emaar",
            "contractor_name": "BuildMind Contracting",
            "consultant_name": "Arctic Consultants",
            "location": "Dubai",
            "contract_value": "18500",
            "currency": "AED",
        },
    )
    assert r.status_code == 200, r.text
    s.project_id = r.json()["id"]
    return s


@pytest.fixture()
def make_user(client):
    def _make(project_name: str = "Second Tower", org_name: str | None = None, fresh_client: bool = False):
        target = TestClient(client.app) if fresh_client else client
        return _bootstrap(target, project_name, org_name or f"Org {project_name}")
    return _make
