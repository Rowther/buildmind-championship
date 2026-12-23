from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    project_name: str = "BuildMind"
    environment: str = "development"
    debug: bool = False

    database_url: str = "postgresql+psycopg://buildmind:buildmind_dev_pw@127.0.0.1:5432/buildmind_dev"
    test_database_url: str = "postgresql+psycopg://buildmind:buildmind_dev_pw@127.0.0.1:5432/buildmind_test"

    jwt_secret: str = "dev-only-insecure-secret-change-me"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 12
    refresh_token_expire_days: int = 14
    cookie_secure: bool = False
    cookie_name: str = "buildmind_session"

    storage_backend: str = "local"  # local | s3
    storage_path: str = "./storage"
    s3_endpoint_url: str | None = None
    s3_bucket: str = "buildmind"
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    s3_region: str = "me-central-1"

    max_upload_size_mb: int = 50
    download_link_ttl_seconds: int = 120

    ai_provider: str = "openai_compatible"  # openai_compatible | none
    ai_base_url: str = "https://openrouter.ai/api/v1"
    ai_api_key: str | None = None
    ai_model: str = "anthropic/claude-3.7-sonnet"
    ai_fallback_models: str = ""
    ai_embedding_model: str = "openai/text-embedding-3-small"
    ai_request_timeout_seconds: int = 30

    worker_poll_interval_seconds: float = 1.0
    worker_enabled: bool = True
    agent_max_delegation_depth: int = 1
    agent_task_timeout_seconds: int = 180
    agent_max_retries: int = 2

    api_host: str = "127.0.0.1"
    api_port: int = 8010
    frontend_origin: str = "http://localhost:3000"

    tesseract_cmd: str | None = None

    @property
    def storage_root(self) -> Path:
        return Path(self.storage_path).resolve()

    @property
    def cookie_samesite(self) -> str:
        return "lax"


@lru_cache
def get_settings() -> Settings:
    return Settings()
