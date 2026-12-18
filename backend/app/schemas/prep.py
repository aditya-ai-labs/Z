import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class InterviewStartRequest(BaseModel):
    target_role: str = Field(min_length=2, max_length=150)
    subject_tag: str = Field(min_length=1, max_length=100)


class InterviewStartResponse(BaseModel):
    conversation_id: uuid.UUID
    question: str


class InterviewAnswerRequest(BaseModel):
    answer: str = Field(min_length=1, max_length=20_000)


class InterviewAnswerResponse(BaseModel):
    score: float = Field(ge=0, le=10)
    feedback: str
    next_question: str


class ExamGenerateRequest(BaseModel):
    subject_tag: str = Field(min_length=1, max_length=100)
    target_exam: str = Field(min_length=1, max_length=100)
    question_count: int = Field(default=5, ge=3, le=50)
    source_file_ids: list[uuid.UUID] = Field(default_factory=list, max_length=10)


class ExamSourceFileRead(BaseModel):
    id: uuid.UUID
    filename: str
    created_at: datetime


class ExamSourceFileSnapshot(BaseModel):
    id: uuid.UUID
    filename: str
    created_at: datetime


class ExamQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    topic: str = Field(min_length=1, max_length=150)
    skill_tag: str = Field(default="", max_length=150)
    question_type: Literal["mcq", "short_answer"]
    prompt: str = Field(min_length=1, max_length=2000)
    options: list[str] | None = None
    source_origin: Literal[
        "Uploaded Material (70%)",
        "Current Market & Trends (30%)",
        "Current Market & Trends (100%)",
    ] = "Current Market & Trends (100%)"


class ExamGenerateResponse(BaseModel):
    conversation_id: uuid.UUID
    target_exam: str
    subject_tag: str
    question_count: int
    duration_seconds: int
    uploaded_question_count: int
    market_question_count: int
    questions: list[ExamQuestion]
    source_files: list[ExamSourceFileRead]
    created_at: datetime


class ExamAnswer(BaseModel):
    question_id: str = Field(min_length=1, max_length=40)
    answer: str = Field(min_length=0, max_length=5000)


class ExamSubmitRequest(BaseModel):
    conversation_id: uuid.UUID
    answers: list[ExamAnswer] = Field(min_length=1, max_length=50)
    elapsed_seconds: int = Field(default=0, ge=0, le=4_500)
    timed_out: bool = False


class ExamQuestionEvaluation(BaseModel):
    question_id: str
    topic: str
    score: float = Field(ge=0, le=10)
    feedback: str


class ExamAttemptRead(BaseModel):
    conversation_id: uuid.UUID
    target_exam: str
    subject_tag: str
    question_count: int
    duration_seconds: int
    elapsed_seconds: int | None
    timed_out: bool
    uploaded_question_count: int
    market_question_count: int
    source_files: list[ExamSourceFileSnapshot]
    questions: list[ExamQuestion]
    answers: list[ExamAnswer]
    score_pct: float | None
    grade: str | None
    topic_readiness_pct: dict[str, float]
    evaluations: list[ExamQuestionEvaluation]
    weak_points: list[str]
    focus_areas: list[str]
    created_at: datetime
    completed_at: datetime | None


class ExamSubmitResponse(ExamAttemptRead):
    pass


class InterviewMCQUploadResponse(BaseModel):
    id: uuid.UUID
    source_filename: str


class InterviewMCQGenerateRequest(BaseModel):
    target_role: str = Field(min_length=2, max_length=150)
    question_count: int = Field(default=5, ge=3, le=20)
    source_session_id: uuid.UUID | None = None


class InterviewMCQQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    topic: str = Field(min_length=1, max_length=150)
    prompt: str = Field(min_length=1, max_length=2000)
    options: tuple[str, str, str, str]
    correct_option: int = Field(ge=0, le=3)
    rationale: str = Field(min_length=1, max_length=1000)


class InterviewMCQQuestionRead(BaseModel):
    id: str
    topic: str
    prompt: str
    options: tuple[str, str, str, str]
    correct_option: int | None = None
    rationale: str | None = None


class InterviewMCQGenerationResponse(BaseModel):
    id: uuid.UUID
    target_role: str
    source_filename: str | None
    question_count: int
    questions: list[InterviewMCQQuestionRead]
    created_at: datetime


class InterviewMCQAnswer(BaseModel):
    question_id: str = Field(min_length=1, max_length=40)
    selected_option: int = Field(ge=0, le=3)
    confidence: Literal["low", "medium", "high"] = "medium"


class InterviewMCQSubmitRequest(BaseModel):
    answers: list[InterviewMCQAnswer] = Field(min_length=3, max_length=20)


class InterviewMCQAnswerReview(BaseModel):
    question_id: str
    selected_option: int
    confidence: Literal["low", "medium", "high"]
    is_correct: bool
    feedback: str


class InterviewMCQPracticeRead(BaseModel):
    id: uuid.UUID
    source_filename: str | None
    target_role: str | None
    question_count: int
    questions: list[InterviewMCQQuestionRead]
    answers: list[InterviewMCQAnswerReview]
    score_pct: float | None
    grade: str | None
    weak_points: list[str]
    focus_areas: list[str]
    created_at: datetime
    completed_at: datetime | None
