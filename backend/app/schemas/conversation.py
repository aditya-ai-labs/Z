import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ConversationCreate(BaseModel):
    module_type: Literal["tutor", "interview", "exam"]
    title: str | None = Field(default=None, max_length=250)


class ConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=250)


class ConversationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    module_type: Literal["tutor", "interview", "exam"]
    title: str | None
    mode: Literal["ai_tutor", "mock_interview", "exam_prep"]
    created_at: datetime
    updated_at: datetime
