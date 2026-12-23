"""add fulltext and trigram indexes

Revision ID: fts001
Revises: cdf0096e3c32
Create Date: 2026-10-20
"""
from __future__ import annotations

from alembic import op

revision = "fts001"
down_revision = "cdf0096e3c32"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_brain_chunks_content_fts ON brain_chunks "
        "USING gin (to_tsvector('english', content))"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_brain_chunks_content_trgm ON brain_chunks USING gin (content gin_trgm_ops)"
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_brain_chunks_embedding_ops ON brain_chunks USING gin (embedding)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_brain_chunks_embedding_ops")
    op.execute("DROP INDEX IF EXISTS ix_brain_chunks_content_trgm")
    op.execute("DROP INDEX IF EXISTS ix_brain_chunks_content_fts")
