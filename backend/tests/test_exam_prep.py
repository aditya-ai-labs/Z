import uuid
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from google.genai.errors import APIError
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel
from sqlalchemy import delete

from app.core.db import AsyncSessionLocal, engine
from app.main import app
from app.models import User
from app.services.gemini_client import GeminiServiceError, generate_json


def _questions(count: int, prefix: str) -> dict[str, list[dict[str, object]]]:
    return {
        "questions": [
            {
                "id": f"{prefix}-{index}",
                "topic": f"topic-{index}",
                "skill_tag": f"skill-{index}",
                "question_type": "short_answer",
                "prompt": f"Explain concept {index}.",
                "options": None,
            }
            for index in range(1, count + 1)
        ]
    }


class GeminiGroundingFallbackTests(unittest.IsolatedAsyncioTestCase):
    async def test_unsupported_search_retries_without_grounding(self) -> None:
        class OutputSchema(BaseModel):
            answer: str

        generate_content = AsyncMock(
            side_effect=[
                APIError(
                    400,
                    {
                        "error": {
                            "code": 400,
                            "status": "INVALID_ARGUMENT",
                            "message": "Google Search tool is not supported for this model.",
                        }
                    },
                ),
                SimpleNamespace(text='```json\n{"answer":"ok"}\n```'),
            ]
        )
        client = Mock()
        client.aio.models.generate_content = generate_content
        client.aio.aclose = AsyncMock()

        with patch(
            "app.services.gemini_client.create_gemini_client",
            return_value=client,
        ):
            result = await generate_json(
                prompt="Generate a question.",
                system_instruction="Return JSON.",
                response_schema=OutputSchema,
                use_google_search=True,
            )

        self.assertEqual(result, {"answer": "ok"})
        self.assertEqual(generate_content.await_count, 2)
        first_config = generate_content.await_args_list[0].kwargs["config"]
        second_config = generate_content.await_args_list[1].kwargs["config"]
        self.assertTrue(first_config.tools)
        self.assertIsNone(first_config.response_mime_type)
        self.assertIsNone(first_config.response_schema)
        self.assertIsNone(second_config.tools)
        self.assertEqual(second_config.response_mime_type, "application/json")
        self.assertIs(second_config.response_schema, OutputSchema)
        client.aio.aclose.assert_awaited_once()

    async def test_unrelated_api_error_does_not_retry_without_grounding(self) -> None:
        generate_content = AsyncMock(
            side_effect=APIError(
                503,
                {
                    "error": {
                        "code": 503,
                        "status": "UNAVAILABLE",
                        "message": "Gemini is temporarily unavailable.",
                    }
                },
            )
        )
        client = Mock()
        client.aio.models.generate_content = generate_content
        client.aio.aclose = AsyncMock()

        with (
            patch(
                "app.services.gemini_client.create_gemini_client",
                return_value=client,
            ),
            self.assertRaises(GeminiServiceError),
        ):
            await generate_json(
                prompt="Generate a question.",
                system_instruction="Return JSON.",
                use_google_search=True,
            )

        generate_content.assert_awaited_once()
        client.aio.aclose.assert_awaited_once()

    async def test_quota_error_is_reported_as_retryable_rate_limit(self) -> None:
        generate_content = AsyncMock(
            side_effect=APIError(
                429,
                {
                    "error": {
                        "code": 429,
                        "status": "RESOURCE_EXHAUSTED",
                        "message": "Quota exceeded.",
                    }
                },
            )
        )
        client = Mock()
        client.aio.models.generate_content = generate_content
        client.aio.aclose = AsyncMock()

        with (
            patch(
                "app.services.gemini_client.create_gemini_client",
                return_value=client,
            ),
            self.assertRaises(GeminiServiceError) as raised,
        ):
            await generate_json(
                prompt="Generate a question.",
                system_instruction="Return JSON.",
                use_google_search=True,
            )

        self.assertEqual(raised.exception.status_code, 429)
        self.assertIn("quota", str(raised.exception).lower())
        generate_content.assert_awaited_once()
        client.aio.aclose.assert_awaited_once()


class ExamPrepPersistenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_files_question_mix_attempt_history_and_delete(self) -> None:
        await engine.dispose(close=False)
        email = f"exam-prep-{uuid.uuid4()}@example.com"
        password = "ExamPrep-Integration-Password"
        uploaded_questions = _questions(7, "uploaded")
        first_question = uploaded_questions["questions"][0]
        first_question["question"] = first_question.pop("prompt")
        first_question["type"] = "short-answer"
        first_question.pop("question_type")
        first_question.pop("id")
        first_question.pop("topic")
        first_question.pop("options")
        generated_responses = [
            uploaded_questions,
            _questions(3, "market"),
            {
                "evaluations": [
                    {
                        "question_id": f"q{index}",
                        "score": 11 - index,
                        "feedback": f"Review concept {index}.",
                    }
                    for index in range(1, 9)
                ]
            },
            _questions(5, "unattached"),
        ]
        generator = AsyncMock(side_effect=generated_responses)

        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            headers: dict[str, str] = {}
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

                with patch(
                    "app.services.prep_service.generate_json",
                    new=generator,
                ):
                    uploaded = await client.post(
                        "/api/v1/prep/exam/files",
                        headers=headers,
                        files=[
                            ("files", ("core.txt", b"Core syllabus material.", "text/plain")),
                            ("files", ("updates.md", b"Current syllabus notes.", "text/markdown")),
                        ],
                    )
                    self.assertEqual(uploaded.status_code, 201, uploaded.text)
                    uploaded_files = uploaded.json()
                    self.assertEqual(len(uploaded_files), 2)

                    over_limit_upload = await client.post(
                        "/api/v1/prep/exam/files",
                        headers=headers,
                        files=[
                            (
                                "files",
                                (f"extra-{index}.txt", b"Extra notes.", "text/plain"),
                            )
                            for index in range(9)
                        ],
                    )
                    self.assertEqual(over_limit_upload.status_code, 413)

                    with (
                        patch(
                            "app.services.prep_service.generate_json",
                            new=AsyncMock(
                                side_effect=GeminiServiceError("provider detail")
                            ),
                        ),
                        self.assertLogs("app.api.v1.prep", level="ERROR") as logged,
                    ):
                        failed_generation = await client.post(
                            "/api/v1/prep/exam/generate",
                            headers=headers,
                            json={
                                "subject_tag": "computer-science",
                                "target_exam": "Systems exam",
                                "question_count": 5,
                            },
                        )
                    self.assertEqual(failed_generation.status_code, 502)
                    self.assertNotIn("provider detail", failed_generation.json()["detail"])
                    self.assertIn("provider detail", "\n".join(logged.output))

                    with (
                        patch(
                            "app.services.prep_service.generate_json",
                            new=AsyncMock(
                                side_effect=GeminiServiceError(
                                    "Gemini quota exhausted.",
                                    status_code=429,
                                )
                            ),
                        ),
                        self.assertLogs("app.api.v1.prep", level="ERROR"),
                    ):
                        rate_limited_generation = await client.post(
                            "/api/v1/prep/exam/generate",
                            headers=headers,
                            json={
                                "subject_tag": "computer-science",
                                "target_exam": "Systems exam",
                                "question_count": 5,
                            },
                        )
                    self.assertEqual(rate_limited_generation.status_code, 429)
                    self.assertIn("quota", rate_limited_generation.json()["detail"].lower())

                    generated = await client.post(
                        "/api/v1/prep/exam/generate",
                        headers=headers,
                        json={
                            "subject_tag": "computer-science",
                            "target_exam": "Systems exam",
                            "question_count": 10,
                            "source_file_ids": [item["id"] for item in uploaded_files],
                        },
                    )
                    self.assertEqual(generated.status_code, 200, generated.text)
                    first_attempt_id = generated.json()["conversation_id"]
                    self.assertEqual(generated.json()["duration_seconds"], 900)
                    self.assertEqual(generated.json()["uploaded_question_count"], 7)
                    self.assertEqual(generated.json()["market_question_count"], 3)
                    self.assertEqual(
                        [item["source_origin"] for item in generated.json()["questions"]].count(
                            "Uploaded Material (70%)"
                        ),
                        7,
                    )
                    self.assertEqual(
                        [item["source_origin"] for item in generated.json()["questions"]].count(
                            "Current Market & Trends (30%)"
                        ),
                        3,
                    )
                    self.assertEqual(
                        {item["skill_tag"] for item in generated.json()["questions"]},
                        {f"skill-{index}" for index in range(1, 8)}
                        | {f"skill-{index}" for index in range(1, 4)},
                    )
                    self.assertFalse(generator.await_args_list[0].kwargs["use_google_search"])
                    self.assertTrue(generator.await_args_list[1].kwargs["use_google_search"])

                    removed_file_id = uploaded_files[0]["id"]
                    removed = await client.delete(
                        f"/api/v1/prep/exam/files/{removed_file_id}",
                        headers=headers,
                    )
                    self.assertEqual(removed.status_code, 204, removed.text)
                    repeated_remove = await client.delete(
                        f"/api/v1/prep/exam/files/{removed_file_id}",
                        headers=headers,
                    )
                    self.assertEqual(repeated_remove.status_code, 204)
                    current_files = await client.get(
                        "/api/v1/prep/exam/files",
                        headers=headers,
                    )
                    self.assertEqual(len(current_files.json()), 1)

                    submission_payload = {
                        "conversation_id": first_attempt_id,
                        "answers": [
                            {
                                "question_id": f"q{index}",
                                "answer": "My explanation." if index <= 8 else "",
                            }
                            for index in range(1, 11)
                        ],
                        "elapsed_seconds": 900,
                        "timed_out": True,
                    }
                    submitted = await client.post(
                        "/api/v1/prep/exam/submit",
                        headers=headers,
                        json=submission_payload,
                    )
                    self.assertEqual(submitted.status_code, 200, submitted.text)
                    self.assertTrue(submitted.json()["timed_out"])
                    self.assertEqual(submitted.json()["elapsed_seconds"], 900)
                    self.assertEqual(submitted.json()["score_pct"], 52)
                    self.assertEqual(len(submitted.json()["weak_points"]), 5)
                    self.assertTrue(submitted.json()["focus_areas"])
                    self.assertEqual(len(submitted.json()["source_files"]), 2)

                    repeated_submit = await client.post(
                        "/api/v1/prep/exam/submit",
                        headers=headers,
                        json=submission_payload,
                    )
                    self.assertEqual(repeated_submit.status_code, 200, repeated_submit.text)
                    self.assertEqual(repeated_submit.json()["grade"], "D")

                    review = await client.get(
                        f"/api/v1/prep/exam/attempts/{first_attempt_id}",
                        headers=headers,
                    )
                    self.assertEqual(review.status_code, 200, review.text)
                    self.assertEqual(review.json()["grade"], "D")
                    history_before_change = await client.get(
                        "/api/v1/prep/exam/history",
                        headers=headers,
                    )
                    self.assertEqual(len(history_before_change.json()), 1)

                    no_file_exam = await client.post(
                        "/api/v1/prep/exam/generate",
                        headers=headers,
                        json={
                            "subject_tag": "physics",
                            "target_exam": "Different exam",
                            "question_count": 5,
                        },
                    )
                    self.assertEqual(no_file_exam.status_code, 200, no_file_exam.text)
                    self.assertEqual(no_file_exam.json()["uploaded_question_count"], 0)
                    self.assertEqual(no_file_exam.json()["market_question_count"], 5)
                    self.assertTrue(
                        all(
                            question["source_origin"] == "Current Market & Trends (100%)"
                            for question in no_file_exam.json()["questions"]
                        )
                    )
                    self.assertTrue(generator.await_args_list[3].kwargs["use_google_search"])

                    second_submit = await client.post(
                        "/api/v1/prep/exam/submit",
                        headers=headers,
                        json={
                            "conversation_id": no_file_exam.json()["conversation_id"],
                            "answers": [{"question_id": "q1", "answer": ""}],
                            "elapsed_seconds": 10,
                        },
                    )
                    self.assertEqual(second_submit.status_code, 200, second_submit.text)
                    history_after_change = await client.get(
                        "/api/v1/prep/exam/history",
                        headers=headers,
                    )
                    self.assertEqual(len(history_after_change.json()), 2)
                    self.assertEqual(
                        {item["target_exam"] for item in history_after_change.json()},
                        {"Systems exam", "Different exam"},
                    )

                    deleted_attempt = await client.delete(
                        f"/api/v1/prep/exam/history/{first_attempt_id}",
                        headers=headers,
                    )
                    self.assertEqual(deleted_attempt.status_code, 204)
                    history_after_delete = await client.get(
                        "/api/v1/prep/exam/history",
                        headers=headers,
                    )
                    self.assertEqual(len(history_after_delete.json()), 1)
                    self.assertEqual(
                        history_after_delete.json()[0]["target_exam"],
                        "Different exam",
                    )
            finally:
                try:
                    async with AsyncSessionLocal() as session:
                        await session.execute(delete(User).where(User.email == email))
                        await session.commit()
                finally:
                    await engine.dispose()


if __name__ == "__main__":
    unittest.main()
