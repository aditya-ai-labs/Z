import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class TelemetryEventCreate(BaseModel):
    message_id: uuid.UUID
    scroll_depth_pct: float | None = Field(default=None, ge=0, le=100)
    dwell_time_ms: int | None = Field(default=None, ge=0)
    followup_clicked: bool = False


class TelemetryEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    message_id: uuid.UUID
    scroll_depth_pct: float | None
    dwell_time_ms: int | None
    followup_clicked: bool
    recorded_at: datetime


class TelemetryBatchCreate(BaseModel):
    events: list[TelemetryEventCreate] = Field(min_length=1, max_length=100)


class ConversationEngagement(BaseModel):
    conversation_id: uuid.UUID
    title: str
    total_messages_read: int
    average_scroll_depth_pct: float | None
    total_dwell_time_ms: int
    followup_click_rate: float


class TelemetrySummary(BaseModel):
    total_messages_read: int
    average_scroll_depth_pct: float | None
    total_dwell_time_ms: int
    followup_click_rate: float
    conversations: list[ConversationEngagement]
