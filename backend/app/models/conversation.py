import uuid
from datetime import datetime
from enum import Enum

from sqlalchemy import Boolean, DateTime, Enum as SqlEnum, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.core.db import Base


class ModuleType(str, Enum):
    TUTOR = "tutor"
    INTERVIEW = "interview"
    EXAM = "exam"


def mode_for_module_type(module_type: ModuleType) -> str:
    return {
        ModuleType.TUTOR: "ai_tutor",
        ModuleType.INTERVIEW: "mock_interview",
        ModuleType.EXAM: "exam_prep",
    }[module_type]


class Conversation(Base):
    __tablename__ = "conversations"
    __table_args__ = (
        Index("ix_conversations_user_updated_at", "user_id", "updated_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    module_type: Mapped[ModuleType] = mapped_column(
        SqlEnum(
            ModuleType,
            name="module_type",
            values_callable=lambda enum: [item.value for item in enum],
        ),
        nullable=False,
    )
    title: Mapped[str | None] = mapped_column(String(250))
    title_is_custom: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    mode: Mapped[str] = mapped_column(
        String(30), nullable=False, default="ai_tutor", server_default="ai_tutor"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
