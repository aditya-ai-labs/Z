import logging
import uuid

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import AdaptiveRecommendation, Conversation, User
from app.schemas.recommendation import (
    AdaptiveRecommendationRead,
    RecommendationGenerateRequest,
)
from app.services.adaptive_service import create_adaptive_recommendations
from app.services.gemini_client import GeminiServiceError

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/recommendations", tags=["adaptive recommendations"])


@router.post(
    "/generate/{conversation_id}",
    response_model=list[AdaptiveRecommendationRead],
    status_code=status.HTTP_201_CREATED,
)
async def generate_recommendations(
    conversation_id: uuid.UUID,
    payload: RecommendationGenerateRequest | None = Body(default=None),
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[AdaptiveRecommendation]:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    try:
        return await create_adaptive_recommendations(
            session,
            conversation=conversation,
            user_id=current_user.id,
            explicit_request=payload.explicit_request if payload else False,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except GeminiServiceError as exc:
        logger.warning(
            "Recommendation generation failed for user %s: %s", current_user.id, exc
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc


@router.get("", response_model=list[AdaptiveRecommendationRead])
async def list_recommendations(
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[AdaptiveRecommendation]:
    return list(
        (
            await session.scalars(
                select(AdaptiveRecommendation)
                .where(AdaptiveRecommendation.user_id == current_user.id)
                .order_by(AdaptiveRecommendation.created_at.desc())
            )
        ).all()
    )


@router.patch(
    "/{recommendation_id}/adopt",
    response_model=AdaptiveRecommendationRead,
)
async def adopt_recommendation(
    recommendation_id: uuid.UUID,
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AdaptiveRecommendation:
    recommendation = await session.scalar(
        select(AdaptiveRecommendation).where(
            AdaptiveRecommendation.id == recommendation_id,
            AdaptiveRecommendation.user_id == current_user.id,
        )
    )
    if recommendation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recommendation not found.",
        )
    recommendation.is_adopted = True
    await session.commit()
    await session.refresh(recommendation)
    return recommendation
