import json
import logging
import uuid
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import AsyncSessionLocal, get_db
from app.core.security import get_current_user
from app.models import Conversation, Message, User
from app.schemas.chat import (
    ChatStreamRequest,
    ConversationCreate,
    ConversationRead,
    ConversationTreeMessage,
)
from app.schemas.conversation import ConversationUpdate
from app.services.chat_service import (
    ConversationBranchError,
    generate_conversation_title,
    load_branch_history,
    stream_grounded_response,
)
from app.services.gemini_client import GeminiServiceError
from app.services.rag_service import search_chunks

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/chat", tags=["chat"])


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
    conversation = Conversation(
        user_id=current_user.id,
        module_type=payload.module_type,
        title=payload.title,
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
    return list(
        (
            await session.scalars(
                select(Conversation)
                .where(Conversation.user_id == current_user.id)
                .order_by(Conversation.created_at.desc())
            )
        ).all()
    )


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
) -> list[Message]:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    messages = await session.scalars(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at, Message.id)
    )
    return list(messages.all())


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

    try:
        retrieved_chunks = await search_chunks(
            session,
            conversation_id=conversation_id,
            query=payload.content,
            subject_tag=payload.subject_tag,
            top_k=5,
        )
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

    first_user_message = await session.scalar(
        select(Message.id)
        .where(
            Message.conversation_id == conversation_id,
            Message.role == "user",
        )
        .limit(1)
    )
    if first_user_message is None and (
        conversation.title is None
        or conversation.title.strip().casefold()
        in {"", "study dialogue", "new chat", "untitled"}
    ):
        conversation.title = await generate_conversation_title(payload.content)

    user_message = Message(
        conversation_id=conversation_id,
        parent_id=payload.parent_id,
        role="user",
        content=payload.content,
    )
    session.add(user_message)
    await session.commit()
    await session.refresh(user_message)
    user_message_id = user_message.id

    citations: list[dict[str, object]] = [
        {
            "chunk_id": str(chunk["chunk_id"]),
            "document_id": str(chunk["document_id"]),
            "title": chunk["title"],
            "subject_tag": chunk["subject_tag"],
            "chunk_index": chunk["chunk_index"],
            "similarity": chunk["similarity"],
        }
        for chunk in retrieved_chunks
    ]

    async def event_stream() -> AsyncIterator[str]:
        generated_parts: list[str] = []
        try:
            async for token in stream_grounded_response(
                history=history,
                user_content=payload.content,
                retrieved_chunks=retrieved_chunks,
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
