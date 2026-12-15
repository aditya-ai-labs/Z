import logging
import uuid
from io import BytesIO

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import Conversation, DocChunk, Document, User
from app.schemas.rag import (
    DocumentUploadResponse,
    RAGDocumentRead,
    RAGSearchRequest,
    RAGSearchResult,
)
from app.services.gemini_client import GeminiServiceError
from app.services.rag_service import create_document_with_chunks, search_chunks

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/rag", tags=["syllabus RAG"])

MAX_PDF_BYTES = 15 * 1024 * 1024
MAX_EXTRACTED_TEXT_CHARS = 500_000


@router.post(
    "/upload",
    response_model=DocumentUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_pdf(
    file: UploadFile = File(...),
    conversation_id: uuid.UUID = Form(...),
    subject_tag: str | None = Form(default=None, max_length=100),
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DocumentUploadResponse:
    conversation = await session.scalar(
        select(Conversation.id).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    try:
        data = await file.read(MAX_PDF_BYTES + 1)
    finally:
        await file.close()

    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="PDF exceeds the 15 MiB upload limit.",
        )
    if b"%PDF-" not in data[:1024]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload must be a valid PDF file.",
        )

    try:
        reader = PdfReader(BytesIO(data), strict=False)
        extracted_parts: list[str] = []
        total_chars = 0
        for page in reader.pages:
            page_text = page.extract_text() or ""
            total_chars += len(page_text)
            if total_chars > MAX_EXTRACTED_TEXT_CHARS:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail="Extracted PDF text exceeds the 500,000-character limit.",
                )
            extracted_parts.append(page_text)
    except (PdfReadError, ValueError, OSError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to read the uploaded PDF.",
        ) from exc

    extracted_text = "\n".join(extracted_parts).strip()
    if not extracted_text:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PDF contains no extractable text.",
        )

    filename = (file.filename or "syllabus.pdf").replace("\\", "/").rsplit("/", 1)[-1]
    title = filename[:300] or "syllabus.pdf"
    try:
        document, chunk_count = await create_document_with_chunks(
            session,
            conversation_id=conversation_id,
            title=title,
            subject_tag=subject_tag,
            text=extracted_text,
        )
    except GeminiServiceError as exc:
        logger.warning("PDF embedding failed for user %s: %s", current_user.id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    return DocumentUploadResponse.model_validate(
        {
            "id": document.id,
            "title": document.title,
            "subject_tag": document.subject_tag,
            "created_at": document.created_at,
            "chunk_count": chunk_count,
        }
    )


@router.get("/documents", response_model=list[RAGDocumentRead])
async def list_documents(
    conversation_id: uuid.UUID = Query(...),
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[RAGDocumentRead]:
    conversation = await session.scalar(
        select(Conversation.id).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    chunk_count = (
        select(func.count(DocChunk.id))
        .where(DocChunk.document_id == Document.id)
        .scalar_subquery()
    )
    rows = (
        await session.execute(
            select(Document, chunk_count.label("chunk_count"))
            .where(Document.conversation_id == conversation_id)
            .order_by(Document.created_at.desc())
        )
    ).all()
    return [
        RAGDocumentRead.model_validate(
            {
                "id": document.id,
                "title": document.title,
                "subject_tag": document.subject_tag,
                "created_at": document.created_at,
                "chunk_count": count,
            }
        )
        for document, count in rows
    ]


@router.delete(
    "/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_document(
    document_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    document = await session.scalar(
        select(Document)
        .join(Conversation, Conversation.id == Document.conversation_id)
        .where(
            Document.id == document_id,
            Conversation.user_id == current_user.id,
        )
    )
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    await session.delete(document)
    await session.commit()


@router.post("/search", response_model=list[RAGSearchResult])
async def search_syllabus(
    payload: RAGSearchRequest,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[RAGSearchResult]:
    conversation = await session.scalar(
        select(Conversation.id).where(
            Conversation.id == payload.conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    try:
        results = await search_chunks(
            session,
            conversation_id=payload.conversation_id,
            query=payload.query,
            subject_tag=payload.subject_tag,
            top_k=payload.top_k,
        )
    except GeminiServiceError as exc:
        logger.warning("RAG search failed for user %s: %s", current_user.id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    return [RAGSearchResult.model_validate(result) for result in results]
