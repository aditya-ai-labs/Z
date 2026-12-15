import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class AdaptiveRecommendationCreate(BaseModel):
    source_message_id: uuid.UUID
    suggested_prompt: str = Field(min_length=1)
    gap_reason: str = Field(min_length=1)


class AdaptiveRecommendationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    source_message_id: uuid.UUID
    suggested_prompt: str
    gap_reason: str
    is_adopted: bool
    created_at: datetime


class RecommendationGenerateRequest(BaseModel):
    explicit_request: bool = False
