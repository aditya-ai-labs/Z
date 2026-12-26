import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import Conversation, Message, MessageFeedback, User
from app.schemas.feedback import MessageFeedbackCreate, MessageFeedbackRead

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/messages", tags=["message feedback"])


def _message_topic(citations: list[dict[str, object]]) -> str | None:
    for citation in citations:
        for key in ("subject_tag", "topic"):
            value = citation.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:150]
    return None


@router.post(
    "/{message_id}/feedback",
    response_model=MessageFeedbackRead,
)
async def upsert_message_feedback(
    message_id: uuid.UUID,
    payload: MessageFeedbackCreate,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageFeedback:
    row = (
        await session.execute(
            select(Message, Conversation)
            .join(Conversation, Conversation.id == Message.conversation_id)
            .where(
                Message.id == message_id,
                Message.role == "assistant",
                Conversation.user_id == current_user.id,
            )
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assistant message not found.",
        )
    message, conversation = row
    statement = (
        insert(MessageFeedback)
        .values(
            message_id=message.id,
            user_id=current_user.id,
            conversation_id=conversation.id,
            sentiment=payload.sentiment,
            mode=conversation.mode,
            topic=_message_topic(message.citations),
        )
        .on_conflict_do_update(
            constraint="uq_message_feedback_message_user",
            set_={
                "sentiment": payload.sentiment,
                "mode": conversation.mode,
                "topic": _message_topic(message.citations),
            },
        )
        .returning(MessageFeedback)
    )
    feedback = await session.scalar(statement)
    if feedback is None:
        logger.error("Feedback upsert returned no row for message %s", message_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save message feedback.",
        )
    await session.commit()
    await session.refresh(feedback)
    return feedback
