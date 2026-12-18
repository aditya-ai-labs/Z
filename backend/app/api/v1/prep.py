import logging
import os
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import (
    Conversation,
    ExamAttempt,
    ExamPrepFile,
    InterviewPracticeSession,
    ModuleType,
    User,
)
from app.schemas.prep import (
    ExamAnswer,
    ExamAttemptRead,
    ExamGenerateRequest,
    ExamGenerateResponse,
    ExamQuestion,
    ExamQuestionEvaluation,
    ExamSourceFileRead,
    ExamSourceFileSnapshot,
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
MAX_EXAM_SOURCE_BYTES = 10 * 1024 * 1024
MAX_EXAM_SOURCE_FILES = 10
MAX_EXAM_SOURCE_TEXT_CHARS = 100_000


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


def _exam_attempt_read(attempt: ExamAttempt) -> ExamAttemptRead:
    return ExamAttemptRead(
        conversation_id=attempt.conversation_id,
        target_exam=attempt.target_exam,
        subject_tag=attempt.subject_tag,
        question_count=attempt.question_count,
        duration_seconds=attempt.duration_seconds,
        elapsed_seconds=attempt.elapsed_seconds,
        timed_out=attempt.timed_out,
        uploaded_question_count=attempt.uploaded_question_count,
        market_question_count=attempt.market_question_count,
        source_files=[
            ExamSourceFileSnapshot.model_validate(source_file)
            for source_file in (attempt.source_files or [])
        ],
        questions=[
            ExamQuestion.model_validate(question)
            for question in (attempt.questions or [])
        ],
        answers=[
            ExamAnswer.model_validate(answer)
            for answer in (attempt.answers or [])
        ],
        score_pct=attempt.score_pct,
        grade=attempt.grade,
        topic_readiness_pct=attempt.topic_readiness_pct or {},
        evaluations=[
            ExamQuestionEvaluation.model_validate(evaluation)
            for evaluation in (attempt.evaluations or [])
        ],
        weak_points=attempt.weak_points or [],
        focus_areas=attempt.focus_areas or [],
        created_at=attempt.created_at,
        completed_at=attempt.completed_at,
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
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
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


@router.delete(
    "/interview/mcq/source/{source_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_interview_source(
    source_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    source = await session.scalar(
        select(InterviewPracticeSession)
        .where(
            InterviewPracticeSession.id == source_id,
            InterviewPracticeSession.user_id == current_user.id,
        )
        .with_for_update()
    )
    if source is None:
        return
    if source.source_filename is None and source.source_text is None:
        return

    if source.questions or source.completed_at is not None:
        source.source_text = None
    else:
        await session.delete(source)
    await session.commit()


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
    await session.execute(
        delete(InterviewPracticeSession).where(
            InterviewPracticeSession.id == practice_id,
            InterviewPracticeSession.user_id == current_user.id,
        )
    )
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


@router.get("/exam/files", response_model=list[ExamSourceFileRead])
async def list_exam_source_files(
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ExamSourceFileRead]:
    files = list(
        (
            await session.scalars(
                select(ExamPrepFile)
                .where(ExamPrepFile.user_id == current_user.id)
                .order_by(ExamPrepFile.created_at.desc())
            )
        ).all()
    )
    return [
        ExamSourceFileRead(
            id=file.id,
            filename=file.filename,
            created_at=file.created_at,
        )
        for file in files
    ]


@router.post(
    "/exam/files",
    response_model=list[ExamSourceFileRead],
    status_code=status.HTTP_201_CREATED,
)
async def upload_exam_source_files(
    files: list[UploadFile] = File(...),
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ExamSourceFileRead]:
    try:
        if not files:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Select at least one exam prep file.",
            )
        if len(files) > MAX_EXAM_SOURCE_FILES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Upload no more than {MAX_EXAM_SOURCE_FILES} files at once.",
            )

        existing_files = list(
            (
                await session.scalars(
                    select(ExamPrepFile).where(ExamPrepFile.user_id == current_user.id)
                )
            ).all()
        )
        if len(existing_files) + len(files) > MAX_EXAM_SOURCE_FILES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Attach no more than {MAX_EXAM_SOURCE_FILES} exam prep files.",
            )

        pending_files: list[ExamPrepFile] = []
        total_chars = sum(len(file.extracted_text) for file in existing_files)
        for file in files:
            data = await file.read(MAX_EXAM_SOURCE_BYTES + 1)
            if len(data) > MAX_EXAM_SOURCE_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Each exam prep file must be 10 MiB or smaller.",
                )
            filename = os.path.basename((file.filename or "").replace("\\", "/"))[:255]
            if not filename:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Each exam prep file must have a name.",
                )
            try:
                extracted_text = extract_interview_document(filename, data)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"{filename}: {exc}",
                ) from exc
            total_chars += len(extracted_text)
            if total_chars > MAX_EXAM_SOURCE_TEXT_CHARS:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Combined exam prep text exceeds the 100,000-character limit.",
                )
            pending_files.append(
                ExamPrepFile(
                    user_id=current_user.id,
                    filename=filename,
                    extracted_text=extracted_text,
                )
            )
        session.add_all(pending_files)
        await session.commit()
        for file in pending_files:
            await session.refresh(file)
        return [
            ExamSourceFileRead(
                id=file.id,
                filename=file.filename,
                created_at=file.created_at,
            )
            for file in pending_files
        ]
    finally:
        for file in files:
            await file.close()


@router.delete(
    "/exam/files/{file_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_exam_source_file(
    file_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    await session.execute(
        delete(ExamPrepFile).where(
            ExamPrepFile.id == file_id,
            ExamPrepFile.user_id == current_user.id,
        )
    )
    await session.commit()


@router.post(
    "/exam/generate",
    response_model=ExamGenerateResponse,
)
async def exam_generate(
    payload: ExamGenerateRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExamGenerateResponse:
    try:
        conversation, questions, attempt = await generate_exam(
            session,
            user_id=current_user.id,
            subject_tag=payload.subject_tag,
            target_exam=payload.target_exam,
            question_count=payload.question_count,
            source_file_ids=payload.source_file_ids,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except GeminiServiceError as exc:
        logger.exception("Exam generation failed for user %s", current_user.id)
        raise HTTPException(
            status_code=exc.status_code,
            detail=(
                str(exc)
                if exc.status_code == status.HTTP_429_TOO_MANY_REQUESTS
                else "Exam question generation is temporarily unavailable. Please try again."
            ),
        ) from exc
    return ExamGenerateResponse(
        conversation_id=conversation.id,
        target_exam=attempt.target_exam,
        subject_tag=attempt.subject_tag,
        question_count=attempt.question_count,
        duration_seconds=attempt.duration_seconds,
        uploaded_question_count=attempt.uploaded_question_count,
        market_question_count=attempt.market_question_count,
        questions=questions,
        source_files=[
            ExamSourceFileRead.model_validate(source_file)
            for source_file in attempt.source_files
        ],
        created_at=attempt.created_at,
    )


@router.get("/exam/history", response_model=list[ExamAttemptRead])
async def list_exam_history(
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ExamAttemptRead]:
    attempts = list(
        (
            await session.scalars(
                select(ExamAttempt)
                .where(
                    ExamAttempt.user_id == current_user.id,
                    ExamAttempt.completed_at.is_not(None),
                )
                .order_by(ExamAttempt.completed_at.desc())
            )
        ).all()
    )
    return [_exam_attempt_read(attempt) for attempt in attempts]


@router.get("/exam/attempts/{attempt_id}", response_model=ExamAttemptRead)
async def get_exam_attempt(
    attempt_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExamAttemptRead:
    attempt = await session.scalar(
        select(ExamAttempt).where(
            ExamAttempt.conversation_id == attempt_id,
            ExamAttempt.user_id == current_user.id,
        )
    )
    if attempt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")
    return _exam_attempt_read(attempt)


@router.delete(
    "/exam/history/{attempt_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_exam_attempt(
    attempt_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    await session.execute(
        delete(Conversation).where(
            Conversation.id == attempt_id,
            Conversation.user_id == current_user.id,
            Conversation.module_type == ModuleType.EXAM,
        )
    )
    await session.commit()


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
    attempt = await session.scalar(
        select(ExamAttempt).where(
            ExamAttempt.conversation_id == conversation.id,
            ExamAttempt.user_id == current_user.id,
        )
    )
    if attempt is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Exam attempt not found.",
        )
    if attempt.completed_at is not None:
            return ExamSubmitResponse(**_exam_attempt_read(attempt).model_dump())
    try:
        await submit_exam(
            session,
            attempt=attempt,
            answers=[
                {"question_id": answer.question_id, "answer": answer.answer}
                for answer in payload.answers
            ],
            elapsed_seconds=payload.elapsed_seconds,
            timed_out=payload.timed_out,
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
    return ExamSubmitResponse(**_exam_attempt_read(attempt).model_dump())
