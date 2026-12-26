import json
import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import and_, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import AsyncSessionLocal, get_db
from app.core.security import get_current_user
from app.models import Conversation, Message, MessageFeedback, User
from app.models.conversation import ModuleType, mode_for_module_type
from app.schemas.chat import (
    ChatStreamRequest,
    ConversationCreate,
    ConversationRead,
    ConversationTreeMessage,
)
from app.schemas.conversation import ConversationUpdate
from app.services.chat_service import (
    ConversationBranchError,
    load_branch_history,
    stream_grounded_response,
)
from app.services.gemini_client import GeminiServiceError
from app.services.rag_service import search_chunks
from app.services.smart_search_service import (
    generate_smart_search_answer,
    search_saved_conversation_snippets,
)
from app.services.title_service import (
    ensure_conversation_titles,
    generate_chat_title,
    title_needs_generation,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/chat", tags=["chat"])
FALLBACK_PERMISSION_PROMPT = (
    "I couldn't find relevant passages in the documents uploaded to this chat. "
    "Would you like me to search your past conversations and the web, then answer "
    "using general knowledge?"
)
SIMILARITY_THRESHOLD = 0.4


def _is_smart_search_confirmation(content: str) -> bool:
    normalized = re.sub(r"[^a-z0-9 ]", "", content.casefold()).strip()
    return normalized in {
        "yes",
        "yes please",
        "please do",
        "search everywhere",
        "search everywhere please",
        "go ahead",
        "do that",
    }


async def _recent_sad_feedback(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID,
    topic: str | None,
) -> bool:
    recent_since = datetime.now(timezone.utc) - timedelta(days=30)
    statement = select(MessageFeedback.id).where(
        MessageFeedback.user_id == user_id,
        MessageFeedback.sentiment == "sad",
        MessageFeedback.created_at >= recent_since,
    )
    topic_filter = [MessageFeedback.conversation_id == conversation_id]
    if topic:
        topic_filter.append(MessageFeedback.topic.ilike(topic))
    return (
        await session.scalar(
            statement.where(or_(*topic_filter)).limit(1)
        )
    ) is not None


def _sse(event: str, data: dict[str, object]) -> str:
    serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return f"event: {event}\ndata: {serialized}\n\n"


@router.post(
    "/conversations",
    response_model=ConversationRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_conversation(
    payload: ConversationCreate,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Conversation:
    module_type = ModuleType(payload.module_type)
    conversation = Conversation(
        user_id=current_user.id,
        module_type=module_type,
        mode=mode_for_module_type(module_type),
        title=payload.title,
        title_is_custom=bool(
            payload.title
            and payload.title.strip().casefold()
            not in {"", "new chat", "study dialogue", "untitled"}
        ),
    )
    session.add(conversation)
    await session.commit()
    await session.refresh(conversation)
    return conversation


@router.get("/conversations", response_model=list[ConversationRead])
async def list_conversations(
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[Conversation]:
    conversations = list(
        (
            await session.scalars(
                select(Conversation)
                .where(Conversation.user_id == current_user.id)
                .order_by(Conversation.created_at.desc())
            )
        ).all()
    )
    await ensure_conversation_titles(session, conversations)
    return conversations


@router.patch(
    "/conversations/{conversation_id}",
    response_model=ConversationRead,
)
async def update_conversation(
    conversation_id: uuid.UUID,
    payload: ConversationUpdate,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Conversation:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    title = payload.title.strip()
    if not title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Conversation title cannot be blank.",
        )
    conversation.title = title
    conversation.title_is_custom = True
    await session.commit()
    await session.refresh(conversation)
    return conversation


@router.get(
    "/conversations/{conversation_id}/tree",
    response_model=list[ConversationTreeMessage],
)
async def get_conversation_tree(
    conversation_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ConversationTreeMessage]:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    rows = (
        await session.execute(
        select(Message, MessageFeedback.sentiment)
        .outerjoin(
            MessageFeedback,
            and_(
                MessageFeedback.message_id == Message.id,
                MessageFeedback.user_id == current_user.id,
            ),
        )
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at, Message.id)
        )
    ).all()
    return [
        ConversationTreeMessage.model_validate(message).model_copy(
            update={"feedback_sentiment": sentiment}
        )
        for message, sentiment in rows
    ]


@router.post(
    "/conversations/{conversation_id}/stream",
    status_code=status.HTTP_200_OK,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def stream_chat(
    conversation_id: uuid.UUID,
    payload: ChatStreamRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> StreamingResponse:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    if payload.parent_id is not None:
        parent_exists = await session.scalar(
            select(Message.id).where(
                Message.id == payload.parent_id,
                Message.conversation_id == conversation_id,
            )
        )
        if parent_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Parent message not found in this conversation.",
            )

    try:
        history = await load_branch_history(
            session,
            conversation_id=conversation_id,
            parent_id=payload.parent_id,
        )
    except ConversationBranchError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    current_user_id = current_user.id
    latest_message = await session.scalar(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(1)
    )
    implicit_confirmation = (
        latest_message is not None
        and latest_message.role == "assistant"
        and latest_message.needs_fallback_permission
        and _is_smart_search_confirmation(payload.content)
    )
    allow_smart_search = payload.allow_smart_search or implicit_confirmation
    effective_query = (
        latest_message.original_query
        if implicit_confirmation and latest_message and latest_message.original_query
        else payload.content
    )

    try:
        retrieved_chunks = [
            chunk
            for chunk in await search_chunks(
                session,
                conversation_id=conversation_id,
                query=effective_query,
                subject_tag=payload.subject_tag,
                top_k=5,
            )
            if float(chunk["similarity"]) >= SIMILARITY_THRESHOLD
        ]
    except GeminiServiceError as exc:
        logger.warning(
            "Chat retrieval failed for user %s: %s",
            current_user_id,
            exc,
            exc_info=True,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    needs_fallback_permission = not retrieved_chunks and not allow_smart_search
    adaptation_needed = await _recent_sad_feedback(
        session,
        user_id=current_user_id,
        conversation_id=conversation_id,
        topic=payload.subject_tag,
    )

    user_message = Message(
        conversation_id=conversation_id,
        parent_id=payload.parent_id,
        role="user",
        content=payload.content,
    )
    session.add(user_message)
    await session.flush()
    recent_user_messages = list(
        (
            await session.scalars(
                select(Message.content)
                .where(
                    Message.conversation_id == conversation_id,
                    Message.role == "user",
                )
                .order_by(Message.created_at, Message.id)
                .limit(3)
            )
        ).all()
    )
    if (
        2 <= len(recent_user_messages) <= 3
        and title_needs_generation(conversation)
    ):
        conversation.title = await generate_chat_title(recent_user_messages)
    await session.commit()
    await session.refresh(user_message)
    user_message_id = user_message.id

    citations: list[dict[str, object]] = [
        {
            "chunk_id": str(chunk["chunk_id"]),
            "document_id": str(chunk["document_id"]),
            "title": str(chunk["title"]),
            "subject_tag": chunk["subject_tag"],
            "chunk_index": chunk["chunk_index"],
            "similarity": chunk["similarity"],
        }
        for chunk in retrieved_chunks
    ]
    sources_used: list[str] = []
    source_urls: list[dict[str, str]] = []
    generated_response = ""
    if needs_fallback_permission:
        generated_response = FALLBACK_PERMISSION_PROMPT
    elif allow_smart_search:
        try:
            past_snippets = await search_saved_conversation_snippets(
                session,
                user_id=current_user_id,
                current_conversation_id=conversation_id,
                query=effective_query,
            )
            if not history:
                history = list(
                    reversed(
                        (
                            await session.scalars(
                                select(Message)
                                .where(
                                    Message.conversation_id == conversation_id,
                                    Message.role.in_(("user", "assistant")),
                                )
                                .order_by(Message.created_at.desc(), Message.id.desc())
                                .limit(20)
                            )
                        ).all()
                    )
                )
            smart_answer = await generate_smart_search_answer(
                query=effective_query,
                snippets=past_snippets,
                history=history,
                adaptation_needed=adaptation_needed,
            )
        except GeminiServiceError as exc:
            logger.warning(
                "Smart search failed for user %s: %s",
                current_user_id,
                exc,
                exc_info=True,
            )
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        citations.extend(smart_answer.citations)
        source_urls = smart_answer.source_urls
        sources_used = smart_answer.sources_used
        generated_response = smart_answer.content

    async def event_stream() -> AsyncIterator[str]:
        generated_parts: list[str] = []
        try:
            if needs_fallback_permission or allow_smart_search:
                generated_parts.append(generated_response)
                yield _sse("token", {"text": generated_response})
            else:
                async for token in stream_grounded_response(
                    history=history,
                    user_content=effective_query,
                    retrieved_chunks=retrieved_chunks,
                    adaptation_needed=adaptation_needed,
                ):
                    if token:
                        generated_parts.append(token)
                        yield _sse("token", {"text": token})

            assistant_content = "".join(generated_parts)
            if not assistant_content.strip():
                yield _sse(
                    "error",
                    {"code": "empty_response", "detail": "The model returned no response."},
                )
                return

            async with AsyncSessionLocal() as stream_session:
                assistant_message = Message(
                    conversation_id=conversation_id,
                    parent_id=user_message_id,
                    role="assistant",
                    content=assistant_content,
                    citations=citations,
                    needs_fallback_permission=needs_fallback_permission,
                    original_query=effective_query if needs_fallback_permission else None,
                    sources_used=sources_used,
                    source_urls=source_urls,
                )
                stream_session.add(assistant_message)
                await stream_session.commit()
                assistant_message_id = assistant_message.id
        except GeminiServiceError as exc:
            logger.warning("Chat generation failed for user %s: %s", current_user_id, exc)
            yield _sse("error", {"code": "generation_failed", "detail": str(exc)})
            return
        except SQLAlchemyError:
            logger.exception(
                "Could not persist assistant response for user %s",
                current_user_id,
            )
            yield _sse(
                "error",
                {"code": "persistence_failed", "detail": "Could not save the assistant response."},
            )
            return

        yield _sse(
            "done",
            {
                "user_message_id": str(user_message_id),
                "assistant_message_id": str(assistant_message_id),
                "citations": citations,
                "needs_fallback_permission": needs_fallback_permission,
                "original_query": effective_query if needs_fallback_permission else None,
                "sources_used": sources_used,
                "source_urls": source_urls,
            },
        )

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
