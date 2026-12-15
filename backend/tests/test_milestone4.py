import asyncio
import json
import unittest
import uuid
from unittest.mock import AsyncMock, Mock, patch

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete

from app.core.db import AsyncSessionLocal, engine
from app.main import app
from app.models import User
from app.schemas.telemetry import TelemetryEventCreate
from app.services.telemetry_service import (
    TELEMETRY_QUEUE,
    enqueue_events,
    flush_events,
)


class _FakeLock:
    async def acquire(self) -> bool:
        return True

    async def release(self) -> None:
        return None


class _FakeRedis:
    def __init__(self, items: list[str]) -> None:
        self.items = items

    def lock(
        self,
        name: str,
        *,
        timeout: int,
        blocking_timeout: int,
    ) -> _FakeLock:
        if name != "telemetry:flush_lock" or timeout <= 0 or blocking_timeout <= 0:
            raise AssertionError("Unexpected telemetry lock settings.")
        return _FakeLock()

    async def lrange(self, key: str, start: int, end: int) -> list[str]:
        if key != TELEMETRY_QUEUE:
            raise AssertionError(f"Unexpected Redis list: {key}")
        return self.items[start : end + 1]

    async def ltrim(self, key: str, start: int, end: int) -> None:
        if key != TELEMETRY_QUEUE:
            raise AssertionError(f"Unexpected Redis list: {key}")
        self.items = self.items[start : end + 1]


class Milestone4Tests(unittest.IsolatedAsyncioTestCase):
    def test_milestone4_routes_are_registered(self) -> None:
        paths = app.openapi()["paths"]

        self.assertIn("/api/v1/telemetry/events", paths)
        self.assertIn("/api/v1/chat/conversations/{conversation_id}", paths)
        self.assertIn("/api/v1/rag/documents/{document_id}", paths)
        self.assertIn("/api/v1/telemetry/flush", paths)
        self.assertIn("/api/v1/telemetry/summary", paths)
        self.assertIn("/api/v1/recommendations/generate/{conversation_id}", paths)
        self.assertIn("/api/v1/recommendations/{recommendation_id}/adopt", paths)
        self.assertIn("/api/v1/prep/interview/start", paths)
        self.assertIn("/api/v1/prep/interview/{conversation_id}/answer", paths)
        self.assertIn("/api/v1/prep/exam/generate", paths)
        self.assertIn("/api/v1/prep/exam/submit", paths)

    async def test_milestone4_routes_require_authentication(self) -> None:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            requests = [
                client.post(
                    "/api/v1/telemetry/events",
                    json={
                        "message_id": str(uuid.uuid4()),
                        "scroll_depth_pct": 40,
                        "dwell_time_ms": 2000,
                        "followup_clicked": False,
                    },
                ),
                client.post("/api/v1/telemetry/flush"),
                client.get("/api/v1/telemetry/summary"),
                client.post(
                    f"/api/v1/recommendations/generate/{uuid.uuid4()}",
                    json={"explicit_request": True},
                ),
                client.get("/api/v1/recommendations"),
                client.post(
                    "/api/v1/prep/interview/start",
                    json={"target_role": "Engineer", "subject_tag": "mathematics"},
                ),
                client.post(
                    "/api/v1/prep/exam/generate",
                    json={"subject_tag": "mathematics", "target_exam": "Mock"},
                ),
                client.post(
                    "/api/v1/prep/exam/submit",
                    json={"conversation_id": str(uuid.uuid4()), "answers": [{"question_id": "q1", "answer": "a"}]},
                ),
            ]
            responses = await asyncio.gather(*requests)

        self.assertEqual([response.status_code for response in responses], [401] * len(requests))

    async def test_enqueue_serializes_user_scoped_events(self) -> None:
        redis = AsyncMock()
        redis.llen.return_value = 1
        user_id = uuid.uuid4()
        message_id = uuid.uuid4()
        event = TelemetryEventCreate(
            message_id=message_id,
            scroll_depth_pct=42.5,
            dwell_time_ms=2300,
            followup_clicked=True,
        )

        queue_size = await enqueue_events(redis, user_id=user_id, events=[event])

        self.assertEqual(queue_size, 1)
        self.assertEqual(redis.rpush.call_args.args[0], TELEMETRY_QUEUE)
        queued = json.loads(redis.rpush.call_args.args[1])
        self.assertEqual(queued["user_id"], str(user_id))
        self.assertEqual(queued["message_id"], str(message_id))
        self.assertEqual(queued["scroll_depth_pct"], 42.5)
        self.assertTrue(queued["followup_clicked"])

    async def test_flush_commits_before_removing_events_from_redis(self) -> None:
        user_id = str(uuid.uuid4())
        message_id = str(uuid.uuid4())
        encoded = json.dumps(
            {
                "user_id": user_id,
                "message_id": message_id,
                "scroll_depth_pct": 75,
                "dwell_time_ms": 4000,
                "followup_clicked": False,
            }
        )
        redis = _FakeRedis([encoded])
        session = Mock()
        session.committed = False

        async def commit() -> None:
            session.committed = True

        session.commit = AsyncMock(side_effect=commit)
        session.rollback = AsyncMock()

        original_ltrim = redis.ltrim

        async def verify_commit_before_trim(key: str, start: int, end: int) -> None:
            self.assertTrue(session.committed)
            await original_ltrim(key, start, end)

        redis.ltrim = verify_commit_before_trim

        flushed = await flush_events(redis, session)

        self.assertEqual(flushed, 1)
        self.assertEqual(redis.items, [])
        self.assertEqual(session.add_all.call_count, 1)
        session.commit.assert_awaited_once()

    async def test_telemetry_recommendations_and_prep_workflow(self) -> None:
        await engine.dispose(close=False)
        email = f"milestone4-{uuid.uuid4()}@example.com"
        password = "Milestone4-Integration-Password"
        chunks = [
            {
                "chunk_id": uuid.uuid4(),
                "document_id": uuid.uuid4(),
                "title": "Data structures syllabus",
                "subject_tag": "computer-science",
                "chunk_index": 0,
                "chunk_text": "Hash maps use hash functions and collision handling.",
                "similarity": 0.9,
            }
        ]
        generated_responses = [
            {"question": "Explain how a hash map stores a key-value pair."},
            {
                "score": 8,
                "feedback": "Clear explanation with correct terminology.",
                "next_question": "How can a hash map handle collisions?",
            },
            {
                "questions": [
                    {
                        "id": "q1",
                        "topic": "hashing",
                        "question_type": "mcq",
                        "prompt": "What does a hash function produce?",
                        "options": ["An index", "A linked list"],
                    },
                    {
                        "id": "q2",
                        "topic": "hashing",
                        "question_type": "short_answer",
                        "prompt": "Describe a hash collision.",
                        "options": None,
                    },
                    {
                        "id": "q3",
                        "topic": "collision handling",
                        "question_type": "short_answer",
                        "prompt": "Name one collision-resolution strategy.",
                        "options": None,
                    },
                ]
            },
            {
                "evaluations": [
                    {"question_id": "q1", "score": 9, "feedback": "Correct."},
                    {"question_id": "q2", "score": 7, "feedback": "Mostly correct."},
                    {"question_id": "q3", "score": 8, "feedback": "Good example."},
                ]
            },
        ]
        headers: dict[str, str] = {}

        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            try:
                registration = await client.post(
                    "/api/v1/auth/register",
                    json={"email": email, "password": password},
                )
                self.assertEqual(registration.status_code, 201, registration.text)
                login = await client.post(
                    "/api/v1/auth/login",
                    json={"email": email, "password": password},
                )
                self.assertEqual(login.status_code, 200, login.text)
                headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

                with (
                    patch(
                        "app.services.prep_service.search_chunks",
                        new=AsyncMock(return_value=chunks),
                    ),
                    patch(
                        "app.services.prep_service.generate_json",
                        new=AsyncMock(side_effect=generated_responses),
                    ),
                ):
                    interview = await client.post(
                        "/api/v1/prep/interview/start",
                        headers=headers,
                        json={
                            "target_role": "Backend engineer",
                            "subject_tag": "computer-science",
                        },
                    )
                    self.assertEqual(interview.status_code, 201, interview.text)
                    conversation_id = interview.json()["conversation_id"]
                    evaluated = await client.post(
                        f"/api/v1/prep/interview/{conversation_id}/answer",
                        headers=headers,
                        json={"answer": "A hash map uses a hash function to select a bucket."},
                    )
                    self.assertEqual(evaluated.status_code, 200, evaluated.text)
                    self.assertEqual(evaluated.json()["score"], 8)

                    tree = await client.get(
                        f"/api/v1/chat/conversations/{conversation_id}/tree",
                        headers=headers,
                    )
                    latest_assistant = next(
                        item for item in reversed(tree.json()) if item["role"] == "assistant"
                    )
                    tracked = await client.post(
                        "/api/v1/telemetry/events",
                        headers=headers,
                        json={
                            "events": [
                                {
                                    "message_id": latest_assistant["id"],
                                    "scroll_depth_pct": 35,
                                    "dwell_time_ms": 1800,
                                    "followup_clicked": False,
                                }
                                for _ in range(10)
                            ]
                        },
                    )
                    self.assertEqual(tracked.status_code, 202, tracked.text)
                    self.assertEqual(tracked.json()["flushed"], 10)
                    flushed = await client.post("/api/v1/telemetry/flush", headers=headers)
                    self.assertEqual(flushed.status_code, 200, flushed.text)
                    summary = await client.get(
                        "/api/v1/telemetry/summary",
                        headers=headers,
                    )
                    self.assertEqual(summary.status_code, 200, summary.text)
                    self.assertEqual(summary.json()["total_messages_read"], 1)

                    with patch(
                        "app.services.adaptive_service.generate_json",
                        new=AsyncMock(
                            return_value={
                                "prompts": [
                                    "Explain collision handling with an example.",
                                    "Compare chaining and open addressing.",
                                ]
                            }
                        ),
                    ):
                        generated_recommendations = await client.post(
                            f"/api/v1/recommendations/generate/{conversation_id}",
                            headers=headers,
                            json={"explicit_request": True},
                        )
                    self.assertEqual(
                        generated_recommendations.status_code,
                        201,
                        generated_recommendations.text,
                    )
                    recommendation_id = generated_recommendations.json()[0]["id"]
                    adopted = await client.patch(
                        f"/api/v1/recommendations/{recommendation_id}/adopt",
                        headers=headers,
                    )
                    self.assertEqual(adopted.status_code, 200, adopted.text)
                    self.assertTrue(adopted.json()["is_adopted"])

                    exam = await client.post(
                        "/api/v1/prep/exam/generate",
                        headers=headers,
                        json={
                            "subject_tag": "computer-science",
                            "target_exam": "Backend screening",
                            "question_count": 3,
                        },
                    )
                    self.assertEqual(exam.status_code, 201, exam.text)
                    exam_answers = [
                        {"question_id": question["id"], "answer": "A hash-based solution."}
                        for question in exam.json()["questions"]
                    ]
                    scored = await client.post(
                        "/api/v1/prep/exam/submit",
                        headers=headers,
                        json={
                            "conversation_id": exam.json()["conversation_id"],
                            "answers": exam_answers,
                        },
                    )
                    self.assertEqual(scored.status_code, 200, scored.text)
                    self.assertEqual(
                        set(scored.json()["topic_readiness_pct"]),
                        {"hashing", "collision handling"},
                    )
            finally:
                if headers:
                    await client.post("/api/v1/telemetry/flush", headers=headers)
                async with AsyncSessionLocal() as session:
                    await session.execute(delete(User).where(User.email == email))
                    await session.commit()


if __name__ == "__main__":
    unittest.main()
