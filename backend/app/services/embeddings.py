from __future__ import annotations

import hashlib
import math
import re

import httpx

from app.core.config import get_settings

LOCAL_DIM = 384
_TOKEN_RE = re.compile(r"[a-z0-9]+(?:[.\-/][a-z0-9]+)*")

_engine_state = {"engine": None}


def embedding_engine() -> str:
    if _engine_state["engine"] is not None:
        return _engine_state["engine"]
    settings = get_settings()
    if settings.ai_provider != "none" and settings.ai_api_key:
        return f"remote:{settings.ai_embedding_model}"
    return "local-hashing"


def _local_embed(text: str) -> list[float]:
    vec = [0.0] * LOCAL_DIM
    tokens = _TOKEN_RE.findall((text or "").lower())
    if not tokens:
        return vec
    for token in tokens:
        digest = hashlib.blake2b(token.encode(), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "big") % LOCAL_DIM
        sign = 1.0 if digest[4] % 2 == 0 else -1.0
        vec[idx] += sign
        for gram in (token[i : i + 4] for i in range(max(1, len(token) - 3))):
            d2 = hashlib.blake2b(gram.encode(), digest_size=8).digest()
            idx2 = int.from_bytes(d2[:4], "big") % LOCAL_DIM
            vec[idx2] += 0.5 if d2[4] % 2 == 0 else -0.5
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0:
        return vec
    return [v / norm for v in vec]


def _remote_embed(texts: list[str]) -> list[list[float]] | None:
    settings = get_settings()
    if settings.ai_provider == "none" or not settings.ai_api_key:
        return None
    try:
        resp = httpx.post(
            f"{settings.ai_base_url.rstrip('/')}/embeddings",
            headers={"Authorization": f"Bearer {settings.ai_api_key}"},
            json={"model": settings.ai_embedding_model, "input": texts},
            timeout=settings.ai_request_timeout_seconds,
        )
        resp.raise_for_status()
        payload = resp.json()
        data = sorted(payload.get("data", []), key=lambda d: d.get("index", 0))
        _engine_state["engine"] = f"remote:{settings.ai_embedding_model}"
        return [item["embedding"] for item in data]
    except Exception:
        return None


def embed_texts(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    remote = _remote_embed(texts)
    if remote is not None and len(remote) == len(texts):
        return remote
    _engine_state["engine"] = "local-hashing"
    return [_local_embed(t) for t in texts]


def embed_text(text: str) -> list[float]:
    return embed_texts([text])[0]


def cosine(a: list[float] | None, b: list[float] | None) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    na = 0.0
    nb = 0.0
    for x, y in zip(a, b, strict=False):
        dot += x * y
        na += x * x
        nb += y * y
    if na == 0 or nb == 0:
        return 0.0
    return dot / (math.sqrt(na) * math.sqrt(nb))
