import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.config import settings


class DocumentCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    subject_tag: str | None = Field(default=None, max_length=100)


class DocumentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    subject_tag: str | None
    created_at: datetime


class DocChunkCreate(BaseModel):
    chunk_index: int = Field(ge=0)
    chunk_text: str = Field(min_length=1)
    embedding: list[float] | None = None

    @field_validator("embedding")
    @classmethod
    def validate_embedding_dimension(
        cls, embedding: list[float] | None
    ) -> list[float] | None:
        if embedding is not None and len(embedding) != settings.embedding_dimension:
            raise ValueError(
                f"Embedding must contain {settings.embedding_dimension} values"
            )
        return embedding


class DocChunkRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    chunk_index: int
    chunk_text: str
    embedding: list[float] | None
