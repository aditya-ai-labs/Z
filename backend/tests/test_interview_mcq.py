import asyncio
import unittest
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete

from app.core.db import AsyncSessionLocal, engine
from app.main import app
from app.models import InterviewPracticeSession, User


class InterviewMCQTests(unittest.IsolatedAsyncioTestCase):
    async def test_file_grounded_mcq_history_submit_and_delete(self) -> None:
        await engine.dispose(close=False)
        email = f"mcq-{uuid.uuid4()}@example.com"
        password = "Interview-MCQ-Integration-Password"
        headers: dict[str, str] = {}
        generated = {
            "questions": [
                {
                    "id": "q1",
                    "topic": "API design",
                    "prompt": "Which approach is described in the prep notes?",
                    "options": [
                        "Versioned endpoints",
                        "Shared mutable state",
                        "No validation",
                        "Global documents",
                    ],
                    "correct_option": 0,
                    "rationale": "The notes recommend versioned endpoints.",
                },
                {
                    "id": "q2",
                    "topic": "Testing",
                    "prompt": "What do the notes prioritize?",
                    "options": [
                        "Manual production checks",
                        "Automated tests",
                        "Skipping test cases",
                        "Unrelated benchmarks",
                    ],
                    "correct_option": 1,
                    "rationale": "The notes emphasize automated tests.",
                },
                {
                    "id": "q3",
                    "topic": "API design",
                    "prompt": "What should API errors include?",
                    "options": [
                        "Clear status codes",
                        "No response body",
                        "Random retries",
                        "Unrelated content",
                    ],
                    "correct_option": 0,
                    "rationale": "The notes recommend clear status codes.",
                },
            ]
        }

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
                user_id = uuid.UUID(registration.json()["id"])

                uploaded = await client.post(
                    "/api/v1/prep/interview/mcq/source",
                    headers=headers,
                    files={
                        "file": (
                            "prep-notes.txt",
                            b"API design: use versioned endpoints and clear status codes. "
                            b"Testing: prioritize automated tests.",
                            "text/plain",
                        )
                    },
                )
                self.assertEqual(uploaded.status_code, 201, uploaded.text)
                source_id = uploaded.json()["id"]

                with patch(
                    "app.services.prep_service.generate_json",
                    new=AsyncMock(return_value=generated),
                ) as generation, patch(
                    "app.services.prep_service.search_chunks",
                    new=AsyncMock(side_effect=AssertionError("MCQ generation must not search global docs")),
                ):
                    response = await client.post(
                        "/api/v1/prep/interview/mcq/generate",
                        headers=headers,
                        json={
                            "target_role": "Backend engineer",
                            "question_count": 3,
                            "source_session_id": source_id,
                        },
                    )
                self.assertEqual(response.status_code, 201, response.text)
                prompt = generation.await_args.kwargs["prompt"]
                self.assertIn("only allowed source", prompt)
                self.assertIn("versioned endpoints", prompt)
                practice_id = response.json()["id"]
                self.assertNotEqual(practice_id, source_id)
                self.assertEqual(len(response.json()["questions"]), 3)
                self.assertIsNone(response.json()["questions"][0]["correct_option"])

                removed_source = await client.delete(
                    f"/api/v1/prep/interview/mcq/source/{source_id}",
                    headers=headers,
                )
                self.assertEqual(removed_source.status_code, 204)
                removed_source_again = await client.delete(
                    f"/api/v1/prep/interview/mcq/source/{source_id}",
                    headers=headers,
                )
                self.assertEqual(removed_source_again.status_code, 204)
                source_after_removal = await client.get(
                    f"/api/v1/prep/interview/mcq/{source_id}",
                    headers=headers,
                )
                self.assertEqual(source_after_removal.status_code, 404)

                legacy_id = uuid.uuid4()
                async with AsyncSessionLocal() as session:
                    session.add(
                        InterviewPracticeSession(
                            id=legacy_id,
                            user_id=user_id,
                            source_filename="legacy-notes.txt",
                            source_text="Legacy saved source content",
                            target_role="Legacy backend engineer",
                            question_count=3,
                            questions=generated["questions"],
                            answers=[],
                            score_pct=100,
                            grade="A",
                            weak_points=[],
                            focus_areas=[],
                            completed_at=datetime.now(timezone.utc),
                        )
                    )
                    await session.commit()

                detached_legacy_source = await client.delete(
                    f"/api/v1/prep/interview/mcq/source/{legacy_id}",
                    headers=headers,
                )
                self.assertEqual(detached_legacy_source.status_code, 204)
                legacy_practice = await client.get(
                    f"/api/v1/prep/interview/mcq/{legacy_id}",
                    headers=headers,
                )
                self.assertEqual(legacy_practice.status_code, 200)
                self.assertEqual(
                    legacy_practice.json()["source_filename"],
                    "legacy-notes.txt",
                )

                submitted = await client.post(
                    f"/api/v1/prep/interview/mcq/{practice_id}/submit",
                    headers=headers,
                    json={
                        "answers": [
                            {"question_id": "q1", "selected_option": 0, "confidence": "high"},
                            {"question_id": "q2", "selected_option": 0, "confidence": "medium"},
                            {"question_id": "q3", "selected_option": 0, "confidence": "low"},
                        ]
                    },
                )
                self.assertEqual(submitted.status_code, 200, submitted.text)
                self.assertEqual(submitted.json()["score_pct"], 66.7)
                self.assertEqual(submitted.json()["grade"], "D")
                self.assertEqual(len(submitted.json()["weak_points"]), 2)
                self.assertEqual(submitted.json()["questions"][0]["correct_option"], 0)
                self.assertEqual(submitted.json()["target_role"], "Backend engineer")
                self.assertEqual(submitted.json()["source_filename"], "prep-notes.txt")
                self.assertIsNotNone(submitted.json()["completed_at"])

                with patch(
                    "app.services.prep_service.generate_json",
                    new=AsyncMock(return_value=generated),
                ):
                    second_response = await client.post(
                        "/api/v1/prep/interview/mcq/generate",
                        headers=headers,
                        json={
                            "target_role": "Frontend engineer",
                            "question_count": 3,
                        },
                    )
                self.assertEqual(second_response.status_code, 201, second_response.text)
                second_practice_id = second_response.json()["id"]
                self.assertNotEqual(second_practice_id, practice_id)
                second_submitted = await client.post(
                    f"/api/v1/prep/interview/mcq/{second_practice_id}/submit",
                    headers=headers,
                    json={
                        "answers": [
                            {"question_id": "q1", "selected_option": 0, "confidence": "high"},
                            {"question_id": "q2", "selected_option": 0, "confidence": "medium"},
                            {"question_id": "q3", "selected_option": 0, "confidence": "low"},
                        ]
                    },
                )
                self.assertEqual(second_submitted.status_code, 200, second_submitted.text)

                history = await client.get(
                    "/api/v1/prep/interview/mcq/history",
                    headers=headers,
                )
                self.assertEqual(history.status_code, 200, history.text)
                self.assertEqual(
                    {item["id"] for item in history.json()},
                    {practice_id, second_practice_id, str(legacy_id)},
                )
                saved_practice = next(
                    item for item in history.json() if item["id"] == practice_id
                )
                self.assertEqual(saved_practice["answers"][1]["is_correct"], False)
                self.assertEqual(saved_practice["target_role"], "Backend engineer")
                self.assertEqual(saved_practice["question_count"], 3)
                self.assertTrue(saved_practice["weak_points"])
                self.assertTrue(saved_practice["focus_areas"])

                removed = await client.delete(
                    f"/api/v1/prep/interview/mcq/{practice_id}",
                    headers=headers,
                )
                self.assertEqual(removed.status_code, 204)
                removed_again = await client.delete(
                    f"/api/v1/prep/interview/mcq/{practice_id}",
                    headers=headers,
                )
                self.assertEqual(removed_again.status_code, 204)
                history_after_delete = await client.get(
                    "/api/v1/prep/interview/mcq/history",
                    headers=headers,
                )
                self.assertEqual(
                    {item["id"] for item in history_after_delete.json()},
                    {second_practice_id, str(legacy_id)},
                )
            finally:
                try:
                    async with AsyncSessionLocal() as session:
                        await session.execute(delete(User).where(User.email == email))
                        await session.commit()
                finally:
                    await engine.dispose()

    def test_interview_mcq_routes_are_registered_and_auth_required(self) -> None:
        paths = app.openapi()["paths"]
        self.assertIn("/api/v1/prep/interview/mcq/source", paths)
        self.assertIn("/api/v1/prep/interview/mcq/source/{source_id}", paths)
        self.assertIn("/api/v1/prep/interview/mcq/generate", paths)
        self.assertIn("/api/v1/prep/interview/mcq/history", paths)

    async def test_mcq_endpoints_require_authentication(self) -> None:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            responses = await asyncio.gather(
                client.get("/api/v1/prep/interview/mcq/history"),
                client.post(
                    "/api/v1/prep/interview/mcq/generate",
                    json={"target_role": "Backend engineer", "question_count": 3},
                ),
                client.delete(f"/api/v1/prep/interview/mcq/{uuid.uuid4()}"),
            )
        self.assertEqual([response.status_code for response in responses], [401, 401, 401])


if __name__ == "__main__":
    unittest.main()
