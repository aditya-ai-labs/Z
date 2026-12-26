import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


ChatMode = Literal["ai_tutor", "mock_interview", "exam_prep"]
ChatGroup = Literal["Today", "Yesterday", "Previous 7 Days", "Older"]


class ChatCreate(BaseModel):
    title: str = Field(default="New Chat", min_length=1, max_length=120)
    mode: ChatMode = "ai_tutor"

    @field_validator("title", mode="before")
    @classmethod
    def trim_title(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        title = value.strip()
        if not title:
            raise ValueError("Chat title cannot be blank.")
        return title


class ChatRename(BaseModel):
    title: str = Field(min_length=1, max_length=120)

    @field_validator("title", mode="before")
    @classmethod
    def trim_title(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        title = value.strip()
        if not title:
            raise ValueError("Chat title cannot be blank.")
        return title


class ChatRead(BaseModel):
    id: uuid.UUID
    title: str
    mode: ChatMode
    updated_at: datetime
    group: ChatGroup | None = None


class InsightActivityRead(BaseModel):
    title: str
    mode: ChatMode
    score: float | None
    timestamp: datetime


class WeakTopicRead(BaseModel):
    topic: str
    accuracy_pct: float
    attempts: int


class SentimentCountRead(BaseModel):
    count: int
    percentage: float


class LowRatingRead(BaseModel):
    name: str
    count: int
    low_rating_percentage: float


class ResponseSentimentRead(BaseModel):
    happy: SentimentCountRead
    neutral: SentimentCountRead
    sad: SentimentCountRead
    lower_rated_modes: list[LowRatingRead]
    lower_rated_topics: list[LowRatingRead]


class InsightsRead(BaseModel):
    total_chats: int
    total_messages: int
    study_streak_days: int
    mock_interviews_completed: int
    avg_mock_score: float
    exams_completed: int
    avg_exam_accuracy: float
    activity_by_mode: dict[ChatMode, int]
    recent_activity: list[InsightActivityRead]
    weak_topics: list[WeakTopicRead]
    response_sentiment: ResponseSentimentRead
