import logging
import os
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import Conversation, InterviewPracticeSession, ModuleType, User
from app.schemas.prep import (
    ExamGenerateRequest,
    ExamGenerateResponse,
    ExamSubmitRequest,
    ExamSubmitResponse,
    InterviewMCQAnswerReview,
    InterviewMCQGenerateRequest,
    InterviewMCQGenerationResponse,
    InterviewMCQPracticeRead,
    InterviewMCQQuestion,
    InterviewMCQQuestionRead,
    InterviewMCQSubmitRequest,
    InterviewMCQUploadResponse,
    InterviewAnswerRequest,
    InterviewAnswerResponse,
    InterviewStartRequest,
    InterviewStartResponse,
)
from app.services.gemini_client import GeminiServiceError
from app.services.prep_service import (
    answer_interview,
    extract_interview_document,
    generate_exam,
    generate_interview_mcq,
    start_interview,
    submit_interview_mcq,
    submit_exam,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/prep", tags=["interview and exam prep"])
MAX_INTERVIEW_SOURCE_BYTES = 10 * 1024 * 1024


def _interview_mcq_question_reads(
    practice: InterviewPracticeSession,
) -> list[InterviewMCQQuestionRead]:
    questions = practice.questions or []
    completed = practice.completed_at is not None
    result: list[InterviewMCQQuestionRead] = []
    for raw_question in questions:
        question = InterviewMCQQuestion.model_validate(raw_question)
        result.append(
            InterviewMCQQuestionRead(
                id=question.id,
                topic=question.topic,
                prompt=question.prompt,
                options=question.options,
                correct_option=question.correct_option if completed else None,
                rationale=question.rationale if completed else None,
            )
        )
    return result


def _interview_mcq_practice_read(
    practice: InterviewPracticeSession,
) -> InterviewMCQPracticeRead:
    return InterviewMCQPracticeRead(
        id=practice.id,
        source_filename=practice.source_filename,
        target_role=practice.target_role,
        question_count=practice.question_count,
        questions=_interview_mcq_question_reads(practice),
        answers=[
            InterviewMCQAnswerReview.model_validate(answer)
            for answer in (practice.answers or [])
        ],
        score_pct=practice.score_pct,
        grade=practice.grade,
        weak_points=practice.weak_points or [],
        focus_areas=practice.focus_areas or [],
        created_at=practice.created_at,
        completed_at=practice.completed_at,
    )


@router.post(
    "/interview/mcq/source",
    response_model=InterviewMCQUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_interview_source(
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewMCQUploadResponse:
    try:
        data = await file.read(MAX_INTERVIEW_SOURCE_BYTES + 1)
    finally:
        await file.close()
    if len(data) > MAX_INTERVIEW_SOURCE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Interview prep file exceeds the 10 MiB upload limit.",
        )
    filename = os.path.basename((file.filename or "").replace("\\", "/"))[:255]
    if not filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded file must have a name.",
        )
    try:
        extracted_text = extract_interview_document(filename, data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    practice = InterviewPracticeSession(
        user_id=current_user.id,
        source_filename=filename,
        source_text=extracted_text,
        question_count=5,
    )
    session.add(practice)
    await session.commit()
    await session.refresh(practice)
    return InterviewMCQUploadResponse(
        id=practice.id,
        source_filename=filename,
    )


@router.post(
    "/interview/mcq/generate",
    response_model=InterviewMCQGenerationResponse,
    status_code=status.HTTP_201_CREATED,
)
async def generate_interview_mcq_set(
    payload: InterviewMCQGenerateRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewMCQGenerationResponse:
    try:
        practice = await generate_interview_mcq(
            session,
            user_id=current_user.id,
            target_role=payload.target_role,
            question_count=payload.question_count,
            source_session_id=payload.source_session_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except GeminiServiceError as exc:
        logger.warning(
            "Interview MCQ generation failed for user %s: %s", current_user.id, exc
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    return InterviewMCQGenerationResponse(
        id=practice.id,
        target_role=payload.target_role,
        source_filename=practice.source_filename,
        question_count=practice.question_count,
        questions=_interview_mcq_question_reads(practice),
        created_at=practice.created_at,
    )


@router.post(
    "/interview/mcq/{practice_id}/submit",
    response_model=InterviewMCQPracticeRead,
)
async def submit_interview_mcq_set(
    practice_id: uuid.UUID,
    payload: InterviewMCQSubmitRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewMCQPracticeRead:
    practice = await session.scalar(
        select(InterviewPracticeSession).where(
            InterviewPracticeSession.id == practice_id,
            InterviewPracticeSession.user_id == current_user.id,
        )
    )
    if practice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Practice set not found.")
    try:
        await submit_interview_mcq(
            session,
            practice=practice,
            answers=payload.answers,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return _interview_mcq_practice_read(practice)


@router.get(
    "/interview/mcq/history",
    response_model=list[InterviewMCQPracticeRead],
)
async def interview_mcq_history(
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[InterviewMCQPracticeRead]:
    practices = list(
        (
            await session.scalars(
                select(InterviewPracticeSession)
                .where(
                    InterviewPracticeSession.user_id == current_user.id,
                    InterviewPracticeSession.completed_at.is_not(None),
                )
                .order_by(InterviewPracticeSession.completed_at.desc())
                .limit(100)
            )
        ).all()
    )
    return [_interview_mcq_practice_read(practice) for practice in practices]


@router.get(
    "/interview/mcq/{practice_id}",
    response_model=InterviewMCQPracticeRead,
)
async def get_interview_mcq_practice(
    practice_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewMCQPracticeRead:
    practice = await session.scalar(
        select(InterviewPracticeSession).where(
            InterviewPracticeSession.id == practice_id,
            InterviewPracticeSession.user_id == current_user.id,
        )
    )
    if practice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Practice set not found.")
    return _interview_mcq_practice_read(practice)


@router.delete(
    "/interview/mcq/{practice_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_interview_mcq_practice(
    practice_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    practice = await session.scalar(
        select(InterviewPracticeSession).where(
            InterviewPracticeSession.id == practice_id,
            InterviewPracticeSession.user_id == current_user.id,
        )
    )
    if practice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Practice set not found.")
    await session.delete(practice)
    await session.commit()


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
