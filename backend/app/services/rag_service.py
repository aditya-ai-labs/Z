from collections.abc import Sequence
from typing import Literal
import uuid

from google.genai.errors import APIError
from google.genai.types import EmbedContentConfig
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import DocChunk, Document
from app.services.gemini_client import GeminiServiceError, create_gemini_client

EMBEDDING_BATCH_SIZE = 100


def split_text(text: str, chunk_size: int = 800, overlap: int = 150) -> list[str]:
    if chunk_size <= 0 or overlap < 0 or overlap >= chunk_size:
        raise ValueError("chunk_size must be positive and overlap smaller than chunk_size")

    normalized_text = " ".join(text.split())
    if not normalized_text:
        return []

    step = chunk_size - overlap
    chunks: list[str] = []
    for start in range(0, len(normalized_text), step):
        chunk = normalized_text[start : start + chunk_size]
        if chunk:
            chunks.append(chunk)
        if start + chunk_size >= len(normalized_text):
            break
    return chunks


async def embed_texts(
    texts: Sequence[str],
    task_type: Literal["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"],
) -> list[list[float]]:
    if not texts:
        return []

    client = create_gemini_client()
    vectors: list[list[float]] = []
    try:
        for start in range(0, len(texts), EMBEDDING_BATCH_SIZE):
            batch = texts[start : start + EMBEDDING_BATCH_SIZE]
            response = await client.aio.models.embed_content(
                model=settings.gemini_embedding_model,
                contents=list(batch),
                config=EmbedContentConfig(
                    output_dimensionality=settings.embedding_dimension,
                    task_type=task_type,
                ),
            )
            embeddings = response.embeddings
            if embeddings is None or len(embeddings) != len(batch):
                raise GeminiServiceError("Gemini returned an incomplete embedding response.")

            for embedding in embeddings:
                values = embedding.values
                if values is None or len(values) != settings.embedding_dimension:
                    raise GeminiServiceError(
                        "Gemini returned an embedding with an unexpected dimension."
                    )
                vectors.append([float(value) for value in values])
    except APIError as exc:
        raise GeminiServiceError("Gemini embedding request failed.") from exc
    finally:
        await client.aio.aclose()
    return vectors


async def create_document_with_chunks(
    session: AsyncSession,
    *,
    conversation_id: uuid.UUID,
    title: str,
    subject_tag: str | None,
    text: str,
) -> tuple[Document, int]:
    chunks = split_text(text)
    if not chunks:
        raise ValueError("PDF contains no extractable text.")

    embeddings = await embed_texts(chunks, task_type="RETRIEVAL_DOCUMENT")
    document = Document(
        conversation_id=conversation_id,
        title=title,
        subject_tag=subject_tag,
    )
    session.add(document)
    await session.flush()

    session.add_all(
        [
            DocChunk(
                document_id=document.id,
                chunk_index=index,
                chunk_text=chunk,
                embedding=embedding,
            )
            for index, (chunk, embedding) in enumerate(zip(chunks, embeddings, strict=True))
        ]
    )
    await session.commit()
    await session.refresh(document)
    return document, len(chunks)


async def search_chunks(
    session: AsyncSession,
    *,
    conversation_id: uuid.UUID | None = None,
    query: str,
    subject_tag: str | None,
    top_k: int,
) -> list[dict[str, object]]:
    available_chunks = (
        select(DocChunk.id)
        .join(Document, Document.id == DocChunk.document_id)
        .where(DocChunk.embedding.is_not(None))
        .where(Document.conversation_id == conversation_id)
    )
    if subject_tag is not None:
        available_chunks = available_chunks.where(Document.subject_tag == subject_tag)
    if await session.scalar(available_chunks.limit(1)) is None:
        return []

    query_embedding = (
        await embed_texts([query], task_type="RETRIEVAL_QUERY")
    )[0]
    distance = DocChunk.embedding.cosine_distance(query_embedding)
    statement = (
        select(
            DocChunk,
            Document.title,
            Document.subject_tag,
            (1 - distance).label("similarity"),
        )
        .join(Document, Document.id == DocChunk.document_id)
        .where(DocChunk.embedding.is_not(None))
        .where(Document.conversation_id == conversation_id)
        .order_by(distance)
        .limit(top_k)
    )
    if subject_tag is not None:
        statement = statement.where(Document.subject_tag == subject_tag)

    rows = (await session.execute(statement)).all()
    return [
        {
            "chunk_id": chunk.id,
            "document_id": chunk.document_id,
            "title": title,
            "subject_tag": document_subject_tag,
            "chunk_index": chunk.chunk_index,
            "chunk_text": chunk.chunk_text,
            "similarity": float(similarity),
        }
        for chunk, title, document_subject_tag, similarity in rows
    ]
