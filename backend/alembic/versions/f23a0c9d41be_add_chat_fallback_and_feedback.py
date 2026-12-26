"""Add chat title state, smart-search metadata, and message feedback.

Revision ID: f23a0c9d41be
Revises: bd23c10fa712
Create Date: 2026-12-25 21:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "f23a0c9d41be"
down_revision: Union[str, Sequence[str], None] = "bd23c10fa712"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "conversations",
        sa.Column(
            "title_is_custom",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    op.add_column(
        "messages",
        sa.Column(
            "needs_fallback_permission",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    op.add_column("messages", sa.Column("original_query", sa.Text(), nullable=True))
    op.add_column(
        "messages",
        sa.Column(
            "sources_used",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )
    op.add_column(
        "messages",
        sa.Column(
            "source_urls",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )
    op.create_table(
        "message_feedback",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), nullable=False),
        sa.Column("sentiment", sa.String(length=10), nullable=False),
        sa.Column("mode", sa.String(length=30), nullable=False),
        sa.Column("topic", sa.String(length=150), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "sentiment IN ('sad', 'neutral', 'happy')",
            name="ck_message_feedback_sentiment",
        ),
        sa.ForeignKeyConstraint(["conversation_id"], ["conversations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["message_id"], ["messages.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("message_id", "user_id", name="uq_message_feedback_message_user"),
    )
    op.create_index(
        "ix_message_feedback_user_created_at",
        "message_feedback",
        ["user_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_message_feedback_user_created_at",
        table_name="message_feedback",
    )
    op.drop_table("message_feedback")
    op.drop_column("messages", "source_urls")
    op.drop_column("messages", "sources_used")
    op.drop_column("messages", "original_query")
    op.drop_column("messages", "needs_fallback_permission")
    op.drop_column("conversations", "title_is_custom")
