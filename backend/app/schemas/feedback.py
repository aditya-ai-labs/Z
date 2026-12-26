import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


Sentiment = Literal["sad", "neutral", "happy"]


class MessageFeedbackCreate(BaseModel):
    sentiment: Sentiment


class MessageFeedbackRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    message_id: uuid.UUID
    conversation_id: uuid.UUID
    sentiment: Sentiment
    mode: str
    topic: str | None
    created_at: datetime
