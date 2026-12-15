import logging
import uuid

from fastapi import APIRouter, Body, Depends, HTTPException, status
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.redis import get_redis
from app.core.security import get_current_user
from app.models import Conversation, Message, User
from app.schemas.telemetry import (
    TelemetryBatchCreate,
    TelemetryEventCreate,
    TelemetrySummary,
)
from app.services.telemetry_service import (
    TELEMETRY_BATCH_SIZE,
    enqueue_events,
    flush_events,
    get_user_summary,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/telemetry", tags=["telemetry"])
TelemetryPayload = TelemetryEventCreate | TelemetryBatchCreate | list[TelemetryEventCreate]


def _events_from_payload(payload: TelemetryPayload) -> list[TelemetryEventCreate]:
    if isinstance(payload, TelemetryEventCreate):
        return [payload]
    if isinstance(payload, TelemetryBatchCreate):
        return payload.events
    if not payload or len(payload) > 100:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide between 1 and 100 telemetry events.",
        )
    return payload


async def _validate_message_ownership(
    session: AsyncSession,
    *,
    events: list[TelemetryEventCreate],
    user_id: uuid.UUID,
) -> None:
    message_ids = {event.message_id for event in events}
    owned_ids = set(
        (
            await session.scalars(
                select(Message.id)
                .join(Conversation, Conversation.id == Message.conversation_id)
                .where(
                    Message.id.in_(message_ids),
                    Conversation.user_id == user_id,
                )
            )
        ).all()
    )
    if message_ids != owned_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more messages were not found in your conversations.",
        )


@router.post("/events", status_code=status.HTTP_202_ACCEPTED)
async def record_events(
    payload: TelemetryPayload = Body(...),
    session: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> dict[str, int | str]:
    events = _events_from_payload(payload)
    await _validate_message_ownership(session, events=events, user_id=current_user.id)
    try:
        queue_size = await enqueue_events(redis, user_id=current_user.id, events=events)
        flushed = 0
        if queue_size >= TELEMETRY_BATCH_SIZE:
            flushed = await flush_events(redis, session)
    except RedisError as exc:
        logger.exception("Redis telemetry operation failed for user %s", current_user.id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Telemetry queue is unavailable.",
        ) from exc
    except TimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    return {"accepted": len(events), "flushed": flushed, "queue_size": max(queue_size - flushed, 0)}


@router.post("/flush")
async def flush_telemetry(
    session: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    logger.debug("Telemetry flush requested by user %s", current_user.id)
    try:
        flushed = await flush_events(redis, session)
    except RedisError as exc:
        logger.exception("Redis telemetry flush failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Telemetry queue is unavailable.",
        ) from exc
    except TimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    return {"flushed": flushed}


@router.get("/summary", response_model=TelemetrySummary)
async def telemetry_summary(
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, object]:
    return await get_user_summary(session, user_id=current_user.id)
