"""Add sidebar chat mode and activity timestamp.

Revision ID: bd23c10fa712
Revises: 74a09d35c1ef
Create Date: 2026-12-25 17:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "bd23c10fa712"
down_revision: Union[str, Sequence[str], None] = "74a09d35c1ef"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("conversations", sa.Column("mode", sa.String(length=30), nullable=True))
    op.add_column(
        "conversations",
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        """
        UPDATE conversations
        SET mode = CASE module_type
            WHEN 'interview' THEN 'mock_interview'
            WHEN 'exam' THEN 'exam_prep'
            ELSE 'ai_tutor'
        END,
        updated_at = created_at
        """
    )
    op.alter_column(
        "conversations",
        "mode",
        existing_type=sa.String(length=30),
        nullable=False,
        server_default="ai_tutor",
    )
    op.alter_column(
        "conversations",
        "updated_at",
        existing_type=sa.DateTime(timezone=True),
        nullable=False,
        server_default=sa.text("now()"),
    )
    op.create_index(
        "ix_conversations_user_updated_at",
        "conversations",
        ["user_id", "updated_at"],
        unique=False,
    )
    op.execute(
        """
        CREATE FUNCTION touch_conversation_updated_at() RETURNS trigger AS $$
        BEGIN
            UPDATE conversations SET updated_at = now() WHERE id = NEW.conversation_id;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER messages_touch_conversation_updated_at
        AFTER INSERT ON messages
        FOR EACH ROW EXECUTE FUNCTION touch_conversation_updated_at()
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER messages_touch_conversation_updated_at ON messages")
    op.execute("DROP FUNCTION touch_conversation_updated_at()")
    op.drop_index("ix_conversations_user_updated_at", table_name="conversations")
    op.drop_column("conversations", "updated_at")
    op.drop_column("conversations", "mode")
