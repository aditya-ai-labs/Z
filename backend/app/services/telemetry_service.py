import json
import uuid

from redis.asyncio import Redis
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Conversation, Message, TelemetryEvent
from app.schemas.telemetry import TelemetryEventCreate
from app.services.title_service import ensure_conversation_titles

TELEMETRY_QUEUE = "telemetry:queue"
TELEMETRY_BATCH_SIZE = 10
REDIS_LOCK_TIMEOUT_SECONDS = 30


async def enqueue_events(
    redis: Redis,
    *,
    user_id: uuid.UUID,
    events: list[TelemetryEventCreate],
) -> int:
    if events:
        await redis.rpush(
            TELEMETRY_QUEUE,
            *[
                json.dumps(
                    {"user_id": str(user_id), **event.model_dump(mode="json")},
                    separators=(",", ":"),
                )
                for event in events
            ],
        )
    return int(await redis.llen(TELEMETRY_QUEUE))


async def flush_events(
    redis: Redis,
    session: AsyncSession,
) -> int:
    lock = redis.lock(
        "telemetry:flush_lock",
        timeout=REDIS_LOCK_TIMEOUT_SECONDS,
        blocking_timeout=5,
    )
    acquired = await lock.acquire()
    if not acquired:
        raise TimeoutError("Timed out waiting for the telemetry flush lock.")

    flushed_count = 0
    try:
        while True:
            encoded_events = await redis.lrange(TELEMETRY_QUEUE, 0, 99)
            if not encoded_events:
                break

            events = [json.loads(encoded) for encoded in encoded_events]
            session.add_all(
                [
                    TelemetryEvent(
                        user_id=uuid.UUID(event["user_id"]),
                        message_id=uuid.UUID(event["message_id"]),
                        scroll_depth_pct=event["scroll_depth_pct"],
                        dwell_time_ms=event["dwell_time_ms"],
                        followup_clicked=event["followup_clicked"],
                    )
                    for event in events
                ]
            )
            await session.commit()
            await redis.ltrim(TELEMETRY_QUEUE, len(encoded_events), -1)
            flushed_count += len(encoded_events)
        return flushed_count
    except SQLAlchemyError:
        await session.rollback()
        raise
    finally:
        await lock.release()


async def get_user_summary(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
) -> dict[str, object]:
    conversations = list(
        (
            await session.scalars(
                select(Conversation).where(Conversation.user_id == user_id)
            )
        ).all()
    )
    await ensure_conversation_titles(session, conversations)
    total_messages = func.count(func.distinct(TelemetryEvent.message_id))
    average_scroll = func.avg(TelemetryEvent.scroll_depth_pct)
    total_dwell = func.coalesce(func.sum(TelemetryEvent.dwell_time_ms), 0)
    event_count = func.count(TelemetryEvent.id)
    clicked_count = func.count(TelemetryEvent.id).filter(
        TelemetryEvent.followup_clicked.is_(True)
    )
    summary_row = (
        await session.execute(
            select(
                total_messages.label("total_messages_read"),
                average_scroll.label("average_scroll_depth_pct"),
                total_dwell.label("total_dwell_time_ms"),
                event_count.label("event_count"),
                clicked_count.label("clicked_count"),
            ).where(TelemetryEvent.user_id == user_id)
        )
    ).one()
    conversation_rows = (
        await session.execute(
            select(
                Conversation.id.label("conversation_id"),
                Conversation.title.label("title"),
                func.count(func.distinct(TelemetryEvent.message_id)).label(
                    "total_messages_read"
                ),
                func.avg(TelemetryEvent.scroll_depth_pct).label(
                    "average_scroll_depth_pct"
                ),
                func.coalesce(func.sum(TelemetryEvent.dwell_time_ms), 0).label(
                    "total_dwell_time_ms"
                ),
                func.count(TelemetryEvent.id).label("event_count"),
                func.count(TelemetryEvent.id)
                .filter(TelemetryEvent.followup_clicked.is_(True))
                .label("clicked_count"),
            )
            .join(Message, Message.id == TelemetryEvent.message_id)
            .join(Conversation, Conversation.id == Message.conversation_id)
            .where(TelemetryEvent.user_id == user_id)
            .group_by(Conversation.id)
            .order_by(Conversation.id)
        )
    ).all()

    def rate(clicked: int, count: int) -> float:
        return clicked / count if count else 0.0

    return {
        "total_messages_read": int(summary_row.total_messages_read or 0),
        "average_scroll_depth_pct": (
            float(summary_row.average_scroll_depth_pct)
            if summary_row.average_scroll_depth_pct is not None
            else None
        ),
        "total_dwell_time_ms": int(summary_row.total_dwell_time_ms or 0),
        "followup_click_rate": rate(summary_row.clicked_count, summary_row.event_count),
        "conversations": [
            {
                "conversation_id": row.conversation_id,
                "title": row.title or "New Chat",
                "total_messages_read": int(row.total_messages_read or 0),
                "average_scroll_depth_pct": (
                    float(row.average_scroll_depth_pct)
                    if row.average_scroll_depth_pct is not None
                    else None
                ),
                "total_dwell_time_ms": int(row.total_dwell_time_ms or 0),
                "followup_click_rate": rate(row.clicked_count, row.event_count),
            }
            for row in conversation_rows
        ],
    }
