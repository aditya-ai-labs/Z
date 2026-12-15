import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.conversation import ConversationCreate, ConversationRead


class ChatStreamRequest(BaseModel):
    content: str = Field(min_length=1, max_length=20_000)
    parent_id: uuid.UUID | None = None
    subject_tag: str | None = Field(default=None, max_length=100)


class ConversationTreeMessage(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    parent_id: uuid.UUID | None
    role: Literal["user", "assistant", "system"]
    content: str
    citations: list[dict[str, Any]]
    created_at: datetime


__all__ = [
    "ChatStreamRequest",
    "ConversationCreate",
    "ConversationRead",
    "ConversationTreeMessage",
]
