from __future__ import annotations

import hashlib
import hmac
import shutil
import time
import uuid
from abc import ABC, abstractmethod
from pathlib import Path

from app.core.config import get_settings


class ObjectStore(ABC):
    @abstractmethod
    def put(self, key: str, data: bytes, content_type: str) -> str: ...

    @abstractmethod
    def get(self, key: str) -> bytes: ...

    @abstractmethod
    def delete(self, key: str) -> None: ...

    @abstractmethod
    def exists(self, key: str) -> bool: ...


class LocalObjectStore(ObjectStore):
    def __init__(self, root: Path):
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)

    def _safe_path(self, key: str) -> Path:
        candidate = (self.root / key).resolve()
        if not str(candidate).startswith(str(self.root)):
            raise ValueError("Invalid storage key")
        return candidate

    def put(self, key: str, data: bytes, content_type: str) -> str:
        path = self._safe_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)
        return key

    def get(self, key: str) -> bytes:
        return self._safe_path(key).read_bytes()

    def delete(self, key: str) -> None:
        path = self._safe_path(key)
        if path.exists():
            path.unlink()

    def exists(self, key: str) -> bool:
        return self._safe_path(key).exists()


class S3ObjectStore(ObjectStore):
    def __init__(self) -> None:
        import boto3

        settings = get_settings()
        self.bucket = settings.s3_bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            region_name=settings.s3_region,
        )

    def _ensure_bucket(self) -> None:
        try:
            self.client.head_bucket(Bucket=self.bucket)
        except Exception:
            self.client.create_bucket(Bucket=self.bucket)

    def put(self, key: str, data: bytes, content_type: str) -> str:
        self._ensure_bucket()
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)
        return key

    def get(self, key: str) -> bytes:
        obj = self.client.get_object(Bucket=self.bucket, Key=key)
        return obj["Body"].read()

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)

    def exists(self, key: str) -> bool:
        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
            return True
        except Exception:
            return False


_store: ObjectStore | None = None


def get_store() -> ObjectStore:
    global _store
    if _store is None:
        settings = get_settings()
        if settings.storage_backend == "s3":
            _store = S3ObjectStore()
        else:
            _store = LocalObjectStore(settings.storage_root)
    return _store


def reset_store() -> None:
    global _store
    _store = None


def build_storage_key(organization_id: uuid.UUID, project_id: uuid.UUID, document_id: uuid.UUID, version: int, filename: str) -> str:
    safe = "".join(c for c in filename if c.isalnum() or c in "._- ").strip().replace(" ", "_")
    return f"orgs/{organization_id}/projects/{project_id}/documents/{document_id}/v{version}/{safe}"


def read_version_bytes(version) -> bytes:
    """Read document payload from object storage, falling back to Postgres content_bytes."""
    store = get_store()
    try:
        return store.get(version.storage_key)
    except Exception:
        data = getattr(version, "content_bytes", None)
        if data:
            try:
                store.put(version.storage_key, bytes(data), "application/octet-stream")
            except Exception:
                pass
            return bytes(data)
        raise FileNotFoundError("Source file is unavailable on this server. Please re-upload the document.")


def sign_download_token(*, document_id: uuid.UUID, version_id: uuid.UUID, user_id: uuid.UUID, ttl: int | None = None, purpose: str = "doc") -> str:
    settings = get_settings()
    expires = int(time.time()) + (ttl or settings.download_link_ttl_seconds)
    payload = f"{purpose}:{document_id}:{version_id}:{user_id}:{expires}"
    sig = hmac.new(settings.jwt_secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}:{sig}"


def verify_download_token(token: str) -> dict:
    settings = get_settings()
    try:
        purpose, document_id, version_id, user_id, expires, sig = token.split(":")
    except ValueError as exc:
        raise ValueError("Malformed token") from exc
    payload = f"{purpose}:{document_id}:{version_id}:{user_id}:{expires}"
    expected = hmac.new(settings.jwt_secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, sig):
        raise ValueError("Invalid token signature")
    if int(expires) < int(time.time()):
        raise ValueError("Token expired")
    return {
        "document_id": uuid.UUID(document_id),
        "version_id": uuid.UUID(version_id),
        "user_id": uuid.UUID(user_id),
        "purpose": purpose,
    }
