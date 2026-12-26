import json
import uuid
import unittest
from unittest.mock import AsyncMock, patch

from httpx import ASGITransport, AsyncClient
from jose import jwt
from sqlalchemy import delete, func, select

from app.core.config import settings
from app.core.db import AsyncSessionLocal
from app.core.security import create_access_token, hash_password, verify_password
from app.main import app
from app.models import DocChunk, Document, User
from app.services.gemini_client import GeminiServiceError
from app.services.title_service import generate_chat_title
from app.services.rag_service import search_chunks, split_text


def make_text_pdf() -> bytes:
    content = b"BT /F1 14 Tf 40 250 Td (Calculus syllabus limits derivatives and integrals) Tj ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] "
            b"/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>"
        ),
        (
            f"<< /Length {len(content)} >>\nstream\n".encode()
            + content
            + b"\nendstream"
        ),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf.extend(f"{index} 0 obj\n".encode())
        pdf.extend(obj)
        pdf.extend(b"\nendobj\n")

    xref_offset = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n".encode())
    pdf.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010d} 00000 n \n".encode())
    pdf.extend(
        (
            f"trailer << /Size {len(offsets)} /Root 1 0 R >>\n"
            f"startxref\n{xref_offset}\n%%EOF\n"
        ).encode()
    )
    return bytes(pdf)


def done_payload(stream_body: str) -> dict[str, object]:
    for event in stream_body.strip().split("\n\n"):
        lines = event.splitlines()
        if lines and lines[0] == "event: done":
            return json.loads(lines[1].removeprefix("data: "))
    raise AssertionError(f"No SSE done event in response: {stream_body}")


class Milestone3UnitTests(unittest.TestCase):
    def test_password_hash_and_jwt_round_trip(self) -> None:
        password = "a sufficiently long Project Z test password"
        password_hash = hash_password(password)

        self.assertNotEqual(password_hash, password)
        self.assertTrue(verify_password(password, password_hash))
        self.assertFalse(verify_password("incorrect password", password_hash))

        user_id = uuid.uuid4()
        token = create_access_token(user_id)
        claims = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
        self.assertEqual(claims["sub"], str(user_id))

    def test_text_chunks_have_expected_size_and_overlap(self) -> None:
        chunks = split_text("x" * 1700)

        self.assertEqual([len(chunk) for chunk in chunks], [800, 800, 400])
        self.assertEqual(chunks[0][-150:], chunks[1][:150])
        self.assertEqual(split_text(" \n\t "), [])
        with self.assertRaises(ValueError):
            split_text("text", chunk_size=100, overlap=100)


class ConversationTitleTests(unittest.IsolatedAsyncioTestCase):
    async def test_title_generation_falls_back_to_three_to_six_words(self) -> None:
        prompts = [
            "Explain how derivatives work in introductory calculus.",
            "Show the chain rule with a worked example.",
        ]
        with patch(
            "app.services.title_service.create_gemini_client",
            side_effect=GeminiServiceError("Gemini is unavailable."),
        ):
            title = await generate_chat_title(prompts)

        self.assertGreaterEqual(len(title.split()), 3)
        self.assertLessEqual(len(title.split()), 6)
        self.assertFalse(title.endswith((".", "!", "?", "'", '"')))


class Milestone3RagUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_search_skips_embedding_when_no_indexed_chunks_exist(self) -> None:
        session = AsyncMock()
        session.scalar.return_value = None
        embed = AsyncMock(side_effect=AssertionError("No query embedding is needed."))

        with patch("app.services.rag_service.embed_texts", new=embed):
            results = await search_chunks(
                session,
                query="Hi",
                subject_tag=None,
                top_k=5,
            )

        self.assertEqual(results, [])
        session.scalar.assert_awaited_once()
        embed.assert_not_awaited()


class Milestone3IntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.email = f"milestone3-{uuid.uuid4()}@gmail.com"
        self.pdf_title = f"milestone3-{uuid.uuid4()}.pdf"
        self.observed_histories: list[list[str]] = []
        self.observed_task_types: list[str] = []
        self.client = AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        )
        self.embedding_patch = patch(
            "app.services.rag_service.embed_texts",
            new=self.fake_embed_texts,
        )
        self.stream_patch = patch(
            "app.api.v1.chat.stream_grounded_response",
            new=self.fake_stream_response,
        )
        self.gemini_guards = [
            patch(
                "app.services.rag_service.create_gemini_client",
                side_effect=AssertionError("Tests must not call Gemini."),
            ),
            patch(
                "app.services.chat_service.create_gemini_client",
                side_effect=AssertionError("Tests must not call Gemini."),
            ),
        ]
        self.embedding_patch.start()
        self.stream_patch.start()
        for guard in self.gemini_guards:
            guard.start()

    async def asyncTearDown(self) -> None:
        for guard in self.gemini_guards:
            guard.stop()
        self.stream_patch.stop()
        self.embedding_patch.stop()
        await self.client.aclose()

        async with AsyncSessionLocal() as session:
            document_ids = select(Document.id).where(Document.title == self.pdf_title)
            await session.execute(
                delete(DocChunk).where(DocChunk.document_id.in_(document_ids))
            )
            await session.execute(delete(Document).where(Document.id.in_(document_ids)))
            await session.execute(delete(User).where(User.email == self.email))
            await session.commit()

    async def fake_embed_texts(
        self,
        texts: list[str],
        task_type: str,
    ) -> list[list[float]]:
        self.observed_task_types.append(task_type)
        return [[1.0] + [0.0] * (settings.embedding_dimension - 1) for _ in texts]

    async def fake_stream_response(
        self,
        *,
        history: list[object],
        user_content: str,
        retrieved_chunks: list[dict[str, object]],
        adaptation_needed: bool = False,
    ):
        self.assertTrue(user_content)
        self.assertTrue(retrieved_chunks)
        self.observed_histories.append([str(message.id) for message in history])
        yield "Grounded "
        yield "test answer."

    async def failing_stream_response(
        self,
        *,
        history: list[object],
        user_content: str,
        retrieved_chunks: list[dict[str, object]],
        adaptation_needed: bool = False,
    ):
        self.assertTrue(history)
        self.assertTrue(user_content)
        self.assertTrue(retrieved_chunks)
        if not user_content:
            yield ""
            return
        raise GeminiServiceError("Gemini chat generation failed.")

    async def test_authenticated_rag_and_branching_chat_flow(self) -> None:
        health = await self.client.get("/health")
        self.assertEqual(health.status_code, 200, health.text)

        registration = await self.client.post(
            "/api/v1/auth/register",
            json={
                "email": self.email,
                "password": "Milestone3-Example-Password",
                "full_name": "Milestone Test",
                "target_exam": "exam",
            },
        )
        self.assertEqual(registration.status_code, 201, registration.text)
        self.assertNotIn("password_hash", registration.json())
        duplicate_registration = await self.client.post(
            "/api/v1/auth/register",
            json={
                "email": self.email,
                "password": "Milestone3-Example-Password",
            },
        )
        self.assertEqual(duplicate_registration.status_code, 409)

        login = await self.client.post(
            "/api/v1/auth/login",
            json={
                "email": self.email,
                "password": "Milestone3-Example-Password",
            },
        )
        self.assertEqual(login.status_code, 200, login.text)
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        invalid_login = await self.client.post(
            "/api/v1/auth/login",
            json={"email": self.email, "password": "incorrect password"},
        )
        self.assertEqual(invalid_login.status_code, 401)

        me = await self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(me.status_code, 200, me.text)
        self.assertEqual(me.json()["email"], self.email)
        unauthorized = await self.client.get("/api/v1/auth/me")
        self.assertEqual(unauthorized.status_code, 401)

        conversation_response = await self.client.post(
            "/api/v1/chat/conversations",
            headers=headers,
            json={"module_type": "tutor", "title": "Study dialogue"},
        )
        self.assertEqual(conversation_response.status_code, 201, conversation_response.text)
        conversation_id = conversation_response.json()["id"]
        second_conversation_response = await self.client.post(
            "/api/v1/chat/conversations",
            headers=headers,
            json={"module_type": "tutor", "title": "Another chat"},
        )
        self.assertEqual(second_conversation_response.status_code, 201)
        second_conversation_id = second_conversation_response.json()["id"]

        invalid_pdf = await self.client.post(
            "/api/v1/rag/upload",
            headers=headers,
            data={
                "subject_tag": "mathematics",
                "conversation_id": conversation_id,
            },
            files={"file": (self.pdf_title, b"not a pdf", "application/pdf")},
        )
        self.assertEqual(invalid_pdf.status_code, 400)

        upload = await self.client.post(
            "/api/v1/rag/upload",
            headers=headers,
            data={
                "subject_tag": "mathematics",
                "conversation_id": conversation_id,
            },
            files={
                "file": (
                    self.pdf_title,
                    make_text_pdf(),
                    "application/pdf",
                )
            },
        )
        self.assertEqual(upload.status_code, 201, upload.text)
        self.assertGreaterEqual(upload.json()["chunk_count"], 1)

        documents = await self.client.get(
            "/api/v1/rag/documents",
            headers=headers,
            params={"conversation_id": conversation_id},
        )
        self.assertEqual(documents.status_code, 200, documents.text)
        self.assertTrue(any(item["title"] == self.pdf_title for item in documents.json()))
        other_documents = await self.client.get(
            "/api/v1/rag/documents",
            headers=headers,
            params={"conversation_id": second_conversation_id},
        )
        self.assertEqual(other_documents.status_code, 200, other_documents.text)
        self.assertEqual(other_documents.json(), [])

        search = await self.client.post(
            "/api/v1/rag/search",
            headers=headers,
            json={
                "conversation_id": conversation_id,
                "query": "What topics are covered?",
                "subject_tag": "mathematics",
                "top_k": 5,
            },
        )
        self.assertEqual(search.status_code, 200, search.text)
        self.assertTrue(search.json())
        self.assertIn("calculus", search.json()[0]["chunk_text"].lower())
        self.assertIn("RETRIEVAL_DOCUMENT", self.observed_task_types)
        self.assertIn("RETRIEVAL_QUERY", self.observed_task_types)

        isolated_search = await self.client.post(
            "/api/v1/rag/search",
            headers=headers,
            json={
                "conversation_id": second_conversation_id,
                "query": "What topics are covered?",
                "subject_tag": "mathematics",
                "top_k": 5,
            },
        )
        self.assertEqual(isolated_search.status_code, 200, isolated_search.text)
        self.assertEqual(isolated_search.json(), [])

        conversations = await self.client.get(
            "/api/v1/chat/conversations",
            headers=headers,
        )
        self.assertEqual(conversations.status_code, 200, conversations.text)
        self.assertIn(conversation_id, [item["id"] for item in conversations.json()])

        invalid_parent = await self.client.post(
            f"/api/v1/chat/conversations/{conversation_id}/stream",
            headers=headers,
            json={
                "content": "This parent does not exist.",
                "parent_id": str(uuid.uuid4()),
            },
        )
        self.assertEqual(invalid_parent.status_code, 404)

        first_stream = await self.client.post(
            f"/api/v1/chat/conversations/{conversation_id}/stream",
            headers=headers,
            json={"content": "Explain limits.", "subject_tag": "mathematics"},
        )
        self.assertEqual(first_stream.status_code, 200, first_stream.text)
        self.assertIn("text/event-stream", first_stream.headers["content-type"])
        first_done = done_payload(first_stream.text)
        self.assertTrue(first_done["citations"])
        titled_conversations = await self.client.get(
            "/api/v1/chat/conversations",
            headers=headers,
        )
        titled_conversation = next(
            item for item in titled_conversations.json() if item["id"] == conversation_id
        )
        self.assertEqual(titled_conversation["title"], "Study dialogue")
        title_update = await self.client.patch(
            f"/api/v1/chat/conversations/{conversation_id}",
            headers=headers,
            json={"title": "Branching smoke test"},
        )
        self.assertEqual(title_update.status_code, 200, title_update.text)
        self.assertEqual(title_update.json()["title"], "Branching smoke test")

        second_stream = await self.client.post(
            f"/api/v1/chat/conversations/{conversation_id}/stream",
            headers=headers,
            json={
                "content": "Give another example.",
                "parent_id": first_done["user_message_id"],
                "subject_tag": "mathematics",
            },
        )
        self.assertEqual(second_stream.status_code, 200, second_stream.text)
        second_done = done_payload(second_stream.text)
        self.assertEqual(
            self.observed_histories[1],
            [first_done["user_message_id"]],
        )

        tree = await self.client.get(
            f"/api/v1/chat/conversations/{conversation_id}/tree",
            headers=headers,
        )
        self.assertEqual(tree.status_code, 200, tree.text)
        tree_by_id = {message["id"]: message for message in tree.json()}
        self.assertEqual(len(tree_by_id), 4)
        self.assertEqual(
            tree_by_id[first_done["assistant_message_id"]]["parent_id"],
            first_done["user_message_id"],
        )
        self.assertEqual(
            tree_by_id[second_done["user_message_id"]]["parent_id"],
            first_done["user_message_id"],
        )
        self.assertEqual(
            tree_by_id[second_done["assistant_message_id"]]["parent_id"],
            second_done["user_message_id"],
        )

        with patch(
            "app.api.v1.chat.stream_grounded_response",
            new=self.failing_stream_response,
        ):
            failed_stream = await self.client.post(
                f"/api/v1/chat/conversations/{conversation_id}/stream",
                headers=headers,
                json={
                    "content": "Exercise the generation error path.",
                    "parent_id": second_done["assistant_message_id"],
                    "subject_tag": "mathematics",
                },
            )
        self.assertEqual(failed_stream.status_code, 200, failed_stream.text)
        self.assertIn("event: error", failed_stream.text)
        self.assertNotIn("event: done", failed_stream.text)

        removed = await self.client.delete(
            f"/api/v1/rag/documents/{upload.json()['id']}",
            headers=headers,
        )
        self.assertEqual(removed.status_code, 204, removed.text)
        remaining_documents = await self.client.get(
            "/api/v1/rag/documents",
            headers=headers,
            params={"conversation_id": conversation_id},
        )
        self.assertEqual(remaining_documents.status_code, 200, remaining_documents.text)
        self.assertEqual(remaining_documents.json(), [])
        async with AsyncSessionLocal() as session:
            remaining_chunks = await session.scalar(
                select(func.count(DocChunk.id)).where(
                    DocChunk.document_id == uuid.UUID(upload.json()["id"])
                )
            )
        self.assertEqual(remaining_chunks, 0)
