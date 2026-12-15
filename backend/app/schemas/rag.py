import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.document import DocumentRead


class DocumentUploadResponse(DocumentRead):
    chunk_count: int


class RAGSearchRequest(BaseModel):
    conversation_id: uuid.UUID
    query: str = Field(min_length=1, max_length=10_000)
    subject_tag: str | None = Field(default=None, max_length=100)
    top_k: int = Field(default=5, ge=1, le=20)


class RAGSearchResult(BaseModel):
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    title: str
    subject_tag: str | None
    chunk_index: int
    chunk_text: str
    similarity: float


class RAGDocumentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    subject_tag: str | None
    created_at: datetime
    chunk_count: int
