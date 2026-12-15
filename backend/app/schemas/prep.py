import uuid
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
