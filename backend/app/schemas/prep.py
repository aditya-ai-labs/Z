import uuid
from typing import Literal

from datetime import datetime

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
    question_count: int = Field(default=5, ge=3, le=10)


class ExamQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    topic: str = Field(min_length=1, max_length=150)
    question_type: Literal["mcq", "short_answer"]
    prompt: str = Field(min_length=1, max_length=2000)
    options: list[str] | None = None


class ExamGenerateResponse(BaseModel):
    conversation_id: uuid.UUID
    questions: list[ExamQuestion]


class ExamAnswer(BaseModel):
    question_id: str = Field(min_length=1, max_length=40)
    answer: str = Field(min_length=1, max_length=5000)


class ExamSubmitRequest(BaseModel):
    conversation_id: uuid.UUID
    answers: list[ExamAnswer] = Field(min_length=1, max_length=10)


class ExamQuestionEvaluation(BaseModel):
    question_id: str
    topic: str
    score: float = Field(ge=0, le=10)
    feedback: str


class ExamSubmitResponse(BaseModel):
    conversation_id: uuid.UUID
    topic_readiness_pct: dict[str, float]
    evaluations: list[ExamQuestionEvaluation]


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
