from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import get_current_user
from app.models import (
    Conversation,
    ExamAttempt,
    InterviewPracticeSession,
    Message,
    MessageFeedback,
    User,
)
from app.schemas.sidebar import (
    InsightsRead,
    InsightActivityRead,
    LowRatingRead,
    ResponseSentimentRead,
    SentimentCountRead,
    WeakTopicRead,
)
from app.services.title_service import ensure_conversation_titles


router = APIRouter(prefix="/insights", tags=["insights"])
MODES = ("ai_tutor", "mock_interview", "exam_prep")


def _utc_date(value: datetime) -> date:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).date()


def _streak_days(activity_dates: set[date], today: date) -> int:
    current_day = today if today in activity_dates else today - timedelta(days=1)
    streak = 0
    while current_day in activity_dates:
        streak += 1
        current_day -= timedelta(days=1)
    return streak


@router.get("", response_model=InsightsRead)
async def get_insights(
    session: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InsightsRead:
    user_id = current_user.id

    total_chats = await session.scalar(
        select(func.count(Conversation.id)).where(Conversation.user_id == user_id)
    )
    total_messages = await session.scalar(
        select(func.count(Message.id))
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(Conversation.user_id == user_id)
    )
    conversations = list(
        (
            await session.scalars(
                select(Conversation).where(Conversation.user_id == user_id)
            )
        ).all()
    )
    await ensure_conversation_titles(session, conversations)
    activity_by_mode = {mode: 0 for mode in MODES}
    for conversation in conversations:
        if conversation.mode in activity_by_mode:
            activity_by_mode[conversation.mode] += 1

    interview_sessions = list(
        (
            await session.scalars(
                select(InterviewPracticeSession).where(
                    InterviewPracticeSession.user_id == user_id,
                    InterviewPracticeSession.completed_at.is_not(None),
                )
            )
        ).all()
    )
    exam_attempts = list(
        (
            await session.scalars(
                select(ExamAttempt).where(
                    ExamAttempt.user_id == user_id,
                    ExamAttempt.completed_at.is_not(None),
                )
            )
        ).all()
    )
    for conversation in conversations:
        await session.refresh(conversation)
    activity_dates = {
        _utc_date(timestamp)
        for conversation in conversations
        for timestamp in (conversation.created_at, conversation.updated_at)
    }
    message_timestamps = await session.scalars(
        select(Message.created_at)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(Conversation.user_id == user_id)
    )
    activity_dates.update(_utc_date(timestamp) for timestamp in message_timestamps)
    activity_dates.update(
        _utc_date(practice.completed_at)
        for practice in interview_sessions
        if practice.completed_at is not None
    )
    activity_dates.update(
        _utc_date(attempt.completed_at)
        for attempt in exam_attempts
        if attempt.completed_at is not None
    )

    recent_activity: list[InsightActivityRead] = []
    for practice in interview_sessions:
        if practice.completed_at is not None:
            recent_activity.append(
                InsightActivityRead(
                    title=(
                        "Mock interview: "
                        f"{practice.target_role or practice.source_filename or 'Interview practice'}"
                    ),
                    mode="mock_interview",
                    score=practice.score_pct,
                    timestamp=practice.completed_at,
                )
            )
    for attempt in exam_attempts:
        if attempt.completed_at is not None:
            recent_activity.append(
                InsightActivityRead(
                    title=f"{attempt.target_exam}: {attempt.subject_tag}",
                    mode="exam_prep",
                    score=attempt.score_pct,
                    timestamp=attempt.completed_at,
                )
            )
    recent_activity.sort(key=lambda activity: activity.timestamp, reverse=True)

    topic_totals: dict[str, list[float]] = defaultdict(list)
    for attempt in exam_attempts:
        for topic, accuracy in (attempt.topic_readiness_pct or {}).items():
            if isinstance(accuracy, (int, float)):
                topic_totals[str(topic)].append(float(accuracy))
    for practice in interview_sessions:
        question_topics = {
            str(question.get("id")): str(question.get("topic", "")).strip()
            for question in (practice.questions or [])
            if isinstance(question, dict)
        }
        for answer in practice.answers or []:
            if not isinstance(answer, dict):
                continue
            topic = question_topics.get(str(answer.get("question_id", "")))
            if topic and isinstance(answer.get("is_correct"), bool):
                topic_totals[topic].append(100.0 if answer["is_correct"] else 0.0)
    weak_topics = [
        WeakTopicRead(
            topic=topic,
            accuracy_pct=round(sum(scores) / len(scores), 1),
            attempts=len(scores),
        )
        for topic, scores in topic_totals.items()
        if scores
    ]
    weak_topics.sort(key=lambda topic: (topic.accuracy_pct, topic.topic.casefold()))

    today = datetime.now(timezone.utc).date()
    mock_scores = [
        practice.score_pct
        for practice in interview_sessions
        if practice.score_pct is not None
    ]
    exam_scores = [
        attempt.score_pct
        for attempt in exam_attempts
        if attempt.score_pct is not None
    ]
    sentiment_rows = (
        await session.execute(
            select(MessageFeedback.sentiment, func.count(MessageFeedback.id))
            .where(MessageFeedback.user_id == user_id)
            .group_by(MessageFeedback.sentiment)
        )
    ).all()
    sentiment_counts = {sentiment: int(count) for sentiment, count in sentiment_rows}
    feedback_total = sum(sentiment_counts.values())

    def feedback_rate(count: int) -> float:
        return round(count / feedback_total * 100, 1) if feedback_total else 0.0

    mode_feedback_rows = (
        await session.execute(
            select(
                MessageFeedback.mode,
                func.count(MessageFeedback.id).label("total"),
                func.count(MessageFeedback.id)
                .filter(MessageFeedback.sentiment.in_(("sad", "neutral")))
                .label("low"),
            )
            .where(MessageFeedback.user_id == user_id)
            .group_by(MessageFeedback.mode)
        )
    ).all()
    topic_feedback_rows = (
        await session.execute(
            select(
                MessageFeedback.topic,
                func.count(MessageFeedback.id).label("total"),
                func.count(MessageFeedback.id)
                .filter(MessageFeedback.sentiment.in_(("sad", "neutral")))
                .label("low"),
            )
            .where(
                MessageFeedback.user_id == user_id,
                MessageFeedback.topic.is_not(None),
            )
            .group_by(MessageFeedback.topic)
        )
    ).all()

    def lower_ratings(rows) -> list[LowRatingRead]:
        ratings = [
            LowRatingRead(
                name=str(name),
                count=int(low),
                low_rating_percentage=round(int(low) / int(total) * 100, 1),
            )
            for name, total, low in rows
            if total
        ]
        ratings.sort(
            key=lambda rating: (
                -rating.low_rating_percentage,
                -rating.count,
                rating.name.casefold(),
            )
        )
        return ratings[:5]

    response_sentiment = ResponseSentimentRead(
        happy=SentimentCountRead(
            count=sentiment_counts.get("happy", 0),
            percentage=feedback_rate(sentiment_counts.get("happy", 0)),
        ),
        neutral=SentimentCountRead(
            count=sentiment_counts.get("neutral", 0),
            percentage=feedback_rate(sentiment_counts.get("neutral", 0)),
        ),
        sad=SentimentCountRead(
            count=sentiment_counts.get("sad", 0),
            percentage=feedback_rate(sentiment_counts.get("sad", 0)),
        ),
        lower_rated_modes=lower_ratings(mode_feedback_rows),
        lower_rated_topics=lower_ratings(topic_feedback_rows),
    )
    return InsightsRead(
        total_chats=total_chats or 0,
        total_messages=total_messages or 0,
        study_streak_days=_streak_days(activity_dates, today),
        mock_interviews_completed=len(interview_sessions),
        avg_mock_score=(
            round(sum(mock_scores) / len(mock_scores), 1) if mock_scores else 0
        ),
        exams_completed=len(exam_attempts),
        avg_exam_accuracy=(
            round(sum(exam_scores) / len(exam_scores), 1) if exam_scores else 0
        ),
        activity_by_mode=activity_by_mode,
        recent_activity=recent_activity[:5],
        weak_topics=weak_topics[:5],
        response_sentiment=response_sentiment,
    )
