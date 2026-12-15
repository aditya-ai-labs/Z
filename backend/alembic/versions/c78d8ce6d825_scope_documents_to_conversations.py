"""Scope syllabus documents to conversations.

Revision ID: c78d8ce6d825
Revises: 921eff8563f2
Create Date: 2026-12-15 14:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c78d8ce6d825"
down_revision: Union[str, Sequence[str], None] = "921eff8563f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column("conversation_id", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        "fk_documents_conversation_id_conversations",
        "documents",
        "conversations",
        ["conversation_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_documents_conversation_id",
        "documents",
        ["conversation_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_documents_conversation_id", table_name="documents")
    op.drop_constraint(
        "fk_documents_conversation_id_conversations",
        "documents",
        type_="foreignkey",
    )
    op.drop_column("documents", "conversation_id")
