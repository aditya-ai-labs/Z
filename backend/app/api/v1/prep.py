import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import Conversation, ModuleType, User
from app.schemas.prep import (
    ExamGenerateRequest,
    ExamGenerateResponse,
    ExamSubmitRequest,
    ExamSubmitResponse,
    InterviewAnswerRequest,
    InterviewAnswerResponse,
    InterviewStartRequest,
    InterviewStartResponse,
)
from app.services.gemini_client import GeminiServiceError
from app.services.prep_service import (
    answer_interview,
    generate_exam,
    start_interview,
    submit_exam,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/prep", tags=["interview and exam prep"])


@router.post(
    "/interview/start",
    response_model=InterviewStartResponse,
    status_code=status.HTTP_201_CREATED,
)
async def interview_start(
    payload: InterviewStartRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewStartResponse:
    try:
        conversation, question = await start_interview(
            session,
            user_id=current_user.id,
            target_role=payload.target_role,
            subject_tag=payload.subject_tag,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except GeminiServiceError as exc:
        logger.warning("Interview generation failed for user %s: %s", current_user.id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    return InterviewStartResponse(conversation_id=conversation.id, question=question)


@router.post(
    "/interview/{conversation_id}/answer",
    response_model=InterviewAnswerResponse,
)
async def interview_answer(
    conversation_id: uuid.UUID,
    payload: InterviewAnswerRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewAnswerResponse:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
            Conversation.module_type == ModuleType.INTERVIEW,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interview not found.")
    try:
        return await answer_interview(session, conversation=conversation, answer=payload.answer)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except GeminiServiceError as exc:
        logger.warning("Interview evaluation failed for user %s: %s", current_user.id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc


@router.post(
    "/exam/generate",
    response_model=ExamGenerateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def exam_generate(
    payload: ExamGenerateRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExamGenerateResponse:
    try:
        conversation, questions = await generate_exam(
            session,
            user_id=current_user.id,
            subject_tag=payload.subject_tag,
            target_exam=payload.target_exam,
            question_count=payload.question_count,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except GeminiServiceError as exc:
        logger.warning("Exam generation failed for user %s: %s", current_user.id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    return ExamGenerateResponse(conversation_id=conversation.id, questions=questions)


@router.post("/exam/submit", response_model=ExamSubmitResponse)
async def exam_submit(
    payload: ExamSubmitRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExamSubmitResponse:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == payload.conversation_id,
            Conversation.user_id == current_user.id,
            Conversation.module_type == ModuleType.EXAM,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")
    try:
        evaluations, readiness = await submit_exam(
            session,
            conversation=conversation,
            answers=[
                {"question_id": answer.question_id, "answer": answer.answer}
                for answer in payload.answers
            ],
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except GeminiServiceError as exc:
        logger.warning("Exam scoring failed for user %s: %s", current_user.id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    return ExamSubmitResponse(
        conversation_id=conversation.id,
        topic_readiness_pct=readiness,
        evaluations=evaluations,
    )
