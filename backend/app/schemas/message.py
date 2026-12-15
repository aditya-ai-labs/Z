import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class MessageCreate(BaseModel):
    parent_id: uuid.UUID | None = None
    role: Literal["user", "assistant", "system"]
    content: str = Field(min_length=1)
    citations: list[dict[str, Any]] = Field(default_factory=list)


class MessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    parent_id: uuid.UUID | None
    role: Literal["user", "assistant", "system"]
    content: str
    citations: list[dict[str, Any]]
    created_at: datetime
