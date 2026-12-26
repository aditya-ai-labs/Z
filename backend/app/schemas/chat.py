import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.conversation import ConversationCreate, ConversationRead


class ChatStreamRequest(BaseModel):
    content: str = Field(min_length=1, max_length=20_000)
    parent_id: uuid.UUID | None = None
    subject_tag: str | None = Field(default=None, max_length=100)
    allow_smart_search: bool = False


class ConversationTreeMessage(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    parent_id: uuid.UUID | None
    role: Literal["user", "assistant", "system"]
    content: str
    citations: list[dict[str, Any]]
    created_at: datetime
    needs_fallback_permission: bool = False
    original_query: str | None = None
    sources_used: list[str] = Field(default_factory=list)
    source_urls: list[dict[str, str]] = Field(default_factory=list)
    feedback_sentiment: Literal["sad", "neutral", "happy"] | None = None


__all__ = [
    "ChatStreamRequest",
    "ConversationCreate",
    "ConversationRead",
    "ConversationTreeMessage",
]
