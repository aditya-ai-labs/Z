import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import Conversation, ModuleType, User
from app.models.conversation import mode_for_module_type
from app.schemas.sidebar import ChatCreate, ChatMode, ChatRead, ChatRename
from app.services.title_service import ensure_conversation_titles


router = APIRouter(prefix="/chats", tags=["chats"])

MODULE_TYPE_BY_MODE = {
    "ai_tutor": ModuleType.TUTOR,
    "mock_interview": ModuleType.INTERVIEW,
    "exam_prep": ModuleType.EXAM,
}


def _chat_read(conversation: Conversation) -> ChatRead:
    today = datetime.now(timezone.utc).date()
    return ChatRead(
        id=conversation.id,
        title=conversation.title or "New Chat",
        mode=conversation.mode,
        updated_at=conversation.updated_at,
        group=_activity_group(conversation.updated_at, today),
    )


def _activity_group(updated_at: datetime, today: date) -> str:
    activity_day = updated_at.astimezone(timezone.utc).date()
    if activity_day == today:
        return "Today"
    if activity_day == today - timedelta(days=1):
        return "Yesterday"
    if activity_day >= today - timedelta(days=7):
        return "Previous 7 Days"
    return "Older"


@router.get("", response_model=list[ChatRead])
async def list_chats(
    search: str | None = Query(default=None, max_length=120),
    mode: ChatMode | None = None,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ChatRead]:
    statement = select(Conversation).where(Conversation.user_id == current_user.id)
    if mode is not None:
        statement = statement.where(Conversation.mode == mode)

    conversations = list(
        (
            await session.scalars(
                statement.order_by(Conversation.updated_at.desc(), Conversation.id)
            )
        ).all()
    )
    await ensure_conversation_titles(session, conversations)
    if search:
        normalized_search = search.casefold()
        conversations = [
            conversation
            for conversation in conversations
            if normalized_search in (conversation.title or "").casefold()
        ]
        for conversation in conversations:
            await session.refresh(conversation)
        return [_chat_read(conversation) for conversation in conversations]


@router.post("", response_model=ChatRead, status_code=status.HTTP_201_CREATED)
async def create_chat(
    payload: ChatCreate,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChatRead:
    module_type = MODULE_TYPE_BY_MODE[payload.mode]
    conversation = Conversation(
        user_id=current_user.id,
        title=payload.title,
        title_is_custom=payload.title.casefold() != "new chat",
        mode=payload.mode,
        module_type=module_type,
    )
    session.add(conversation)
    await session.commit()
    await session.refresh(conversation)
    return _chat_read(conversation)


@router.patch("/{chat_id}", response_model=ChatRead)
async def rename_chat(
    chat_id: uuid.UUID,
    payload: ChatRename,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChatRead:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == chat_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chat not found.",
        )

    conversation.title = payload.title
    conversation.title_is_custom = True
    await session.commit()
    await session.refresh(conversation)
    return _chat_read(conversation)


@router.delete("/{chat_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_chat(
    chat_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == chat_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chat not found.",
        )

    await session.delete(conversation)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
