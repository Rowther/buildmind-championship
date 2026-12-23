from __future__ import annotations

import uuid

import pytest

from app.core import security
from app.services import storage


def test_password_hash_and_verify():
    h = security.hash_password("Sup3rSecret!")
    assert h != "Sup3rSecret!"
    assert security.verify_password(h, "Sup3rSecret!")
    assert not security.verify_password(h, "wrong")


def test_access_token_roundtrip():
    token = security.create_access_token(user_id=str(uuid.uuid4()), org_id=None)
    payload = security.decode_token(token)
    assert payload["typ"] == "access"


def test_local_store_roundtrip(tmp_path):
    from pathlib import Path

    store = storage.LocalObjectStore(Path(tmp_path))
    key = "orgs/o/projects/p/documents/d/v1/file.txt"
    store.put(key, b"hello world", "text/plain")
    assert store.exists(key)
    assert store.get(key) == b"hello world"


def _token(ttl: int = 60) -> str:
    return storage.sign_download_token(
        document_id=uuid.uuid4(), version_id=uuid.uuid4(), user_id=uuid.uuid4(), ttl=ttl
    )


def test_signed_download_token_roundtrip():
    payload = storage.verify_download_token(_token())
    assert payload["purpose"] == "doc"


def test_signed_download_token_rejects_tampering():
    token = _token()
    tampered = token[:-3] + "abc"
    with pytest.raises(ValueError):
        storage.verify_download_token(tampered)


def test_signed_download_token_expires():
    with pytest.raises(ValueError):
        storage.verify_download_token(_token(ttl=-1))


def test_storage_key_is_namespaced():
    key = storage.build_storage_key(uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), 2, "drawing.pdf")
    assert key.endswith("drawing.pdf")
    assert "/v2/" in key
