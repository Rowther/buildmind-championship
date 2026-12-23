from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import agents, approvals, auth, commercial, documents, misc, orgs, projects, site_records
from app.core.config import get_settings
from app.core.errors import register_exception_handlers

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


def create_app() -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        from app.db.session import engine
        from app.services.agents import seed_templates

        with engine.begin() as conn:
            pass
        from app.db.session import SessionLocal

        db = SessionLocal()
        try:
            seed_templates(db)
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
