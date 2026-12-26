import json
import uuid
import unittest
from unittest.mock import AsyncMock, patch

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.core.db import AsyncSessionLocal, engine
from app.main import app
from app.models import Conversation, Message, MessageFeedback, TelemetryEvent, User
from app.services.smart_search_service import SmartSearchAnswer


def _done_event(body: str) -> dict[str, object]:
    for event in body.strip().split("\n\n"):
        lines = event.splitlines()
        if lines and lines[0] == "event: done":
            return json.loads(lines[1].removeprefix("data: "))
    raise AssertionError(f"No completed stream event in response: {body}")


class EnhancementsIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()
        self.email = f"enhancements-{uuid.uuid4()}@example.com"
        self.password = "Enhancements-Integration-Password"
        self.client = AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        )
        registration = await self.client.post(
            "/api/v1/auth/register",
            json={
                "email": self.email,
                "password": self.password,
                "full_name": "Enhancement Test",
            },
        )
        self.assertEqual(registration.status_code, 201, registration.text)
        login = await self.client.post(
            "/api/v1/auth/login",
            json={"email": self.email, "password": self.password},
        )
        self.assertEqual(login.status_code, 200, login.text)
        self.headers = {
            "Authorization": f"Bearer {login.json()['access_token']}"
        }
        self.user_id = uuid.UUID(registration.json()["id"])

    async def asyncTearDown(self) -> None:
        await self.client.aclose()
        async with AsyncSessionLocal() as session:
            await session.execute(delete(User).where(User.id == self.user_id))
            await session.commit()
            await engine.dispose()

    async def _create_chat(self, title: str = "New Chat") -> uuid.UUID:
        response = await self.client.post(
            "/api/v1/chats",
            headers=self.headers,
            json={"title": title},
        )
        self.assertEqual(response.status_code, 201, response.text)
        return uuid.UUID(response.json()["id"])

    async def test_titles_backfill_for_sidebar_insights_and_breakdown(self) -> None:
        sidebar_chat_id = await self._create_chat()
        async with AsyncSessionLocal() as session:
            conversation = await session.get(Conversation, sidebar_chat_id)
            assert conversation is not None
            conversation.title = "122642fb"
            session.add_all(
                [
                    Message(
                        conversation_id=sidebar_chat_id,
                        role="user",
                        content="Explain derivatives in calculus",
                    ),
                    Message(
                        conversation_id=sidebar_chat_id,
                        role="user",
                        content="Show a chain rule example",
                    ),
                ]
            )
            await session.flush()
            first_message = await session.scalar(
                select(Message)
                .where(Message.conversation_id == sidebar_chat_id)
                .order_by(Message.created_at, Message.id)
                .limit(1)
            )
            assert first_message is not None
            session.add(
                TelemetryEvent(
                    user_id=self.user_id,
                    message_id=first_message.id,
                    scroll_depth_pct=75,
                    dwell_time_ms=2500,
                    followup_clicked=False,
                )
            )
            await session.commit()

        with patch(
            "app.services.title_service.generate_chat_title",
            new=AsyncMock(return_value="Calculus Derivative Examples"),
        ) as title_generator:
            chats = await self.client.get(
                "/api/v1/chats",
                headers=self.headers,
                params={"search": "derivative"},
            )
            self.assertEqual(chats.status_code, 200, chats.text)
            self.assertEqual(chats.json()[0]["title"], "Calculus Derivative Examples")
            title_generator.assert_awaited_once()

            insights_chat_id = await self._create_chat()
            async with AsyncSessionLocal() as session:
                conversation = await session.get(Conversation, insights_chat_id)
                assert conversation is not None
                conversation.title = "350df3d9"
                session.add_all(
                    [
                        Message(
                            conversation_id=insights_chat_id,
                            role="user",
                            content="Review organic chemistry reactions",
                        ),
                        Message(
                            conversation_id=insights_chat_id,
                            role="user",
                            content="Compare substitution mechanisms",
                        ),
                    ]
                )
                await session.commit()

            insights = await self.client.get(
                "/api/v1/insights",
                headers=self.headers,
            )
            self.assertEqual(insights.status_code, 200, insights.text)
            self.assertEqual(insights.json()["response_sentiment"]["happy"]["count"], 0)
            self.assertEqual(title_generator.await_count, 2)

        summary = await self.client.get(
            "/api/v1/telemetry/summary",
            headers=self.headers,
        )
        self.assertEqual(summary.status_code, 200, summary.text)
        self.assertEqual(summary.json()["conversations"][0]["title"], "Calculus Derivative Examples")

        async with AsyncSessionLocal() as session:
            backfilled = await session.get(Conversation, insights_chat_id)
            assert backfilled is not None
            self.assertEqual(backfilled.title, "Calculus Derivative Examples")

    async def test_smart_search_permission_and_allowed_retry(self) -> None:
        created = await self.client.post(
            "/api/v1/chat/conversations",
            headers=self.headers,
            json={"module_type": "tutor"},
        )
        self.assertEqual(created.status_code, 201, created.text)
        conversation_id = created.json()["id"]
        path = f"/api/v1/chat/conversations/{conversation_id}/stream"

        with (
            patch("app.api.v1.chat.search_chunks", new=AsyncMock(return_value=[])),
            patch(
                "app.api.v1.chat.generate_chat_title",
                new=AsyncMock(return_value="Calculus Limits Questions"),
            ),
            patch(
                "app.api.v1.chat.generate_smart_search_answer",
                new=AsyncMock(
                    return_value=SmartSearchAnswer(
                        content="Limits describe values approached by a function.",
                        citations=[
                            {
                                "source_type": "past_chat",
                                "title": "Calculus Notes",
                                "message_id": str(uuid.uuid4()),
                            }
                        ],
                        sources_used=["past_chats", "general"],
                        source_urls=[],
                    )
                ),
            ) as smart_answer,
        ):
            permission = await self.client.post(
                path,
                headers=self.headers,
                json={"content": "Explain limits in calculus"},
            )
            self.assertEqual(permission.status_code, 200, permission.text)
            permission_done = _done_event(permission.text)
            self.assertTrue(permission_done["needs_fallback_permission"])
            self.assertEqual(
                permission_done["original_query"],
                "Explain limits in calculus",
            )

            tree = await self.client.get(
                f"/api/v1/chat/conversations/{conversation_id}/tree",
                headers=self.headers,
            )
            pending = next(item for item in tree.json() if item["role"] == "assistant")
            self.assertTrue(pending["needs_fallback_permission"])

            allowed = await self.client.post(
                path,
                headers=self.headers,
                json={
                    "content": "Explain limits in calculus",
                    "allow_smart_search": True,
                },
            )
            self.assertEqual(allowed.status_code, 200, allowed.text)
            allowed_done = _done_event(allowed.text)
            self.assertEqual(allowed_done["sources_used"], ["past_chats", "general"])
            smart_answer.assert_awaited_once()

    async def test_feedback_upsert_and_insights_aggregation(self) -> None:
        conversation_id = await self._create_chat()
        async with AsyncSessionLocal() as session:
            message = Message(
                conversation_id=conversation_id,
                role="assistant",
                content="A calculus explanation.",
                citations=[{"subject_tag": "calculus"}],
            )
            session.add(message)
            await session.commit()
            message_id = message.id

        first = await self.client.post(
            f"/api/v1/messages/{message_id}/feedback",
            headers=self.headers,
            json={"sentiment": "happy"},
        )
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(first.json()["sentiment"], "happy")
        changed = await self.client.post(
            f"/api/v1/messages/{message_id}/feedback",
            headers=self.headers,
            json={"sentiment": "sad"},
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(changed.json()["sentiment"], "sad")

        async with AsyncSessionLocal() as session:
            feedback_count = await session.scalar(
                select(MessageFeedback.id).where(
                    MessageFeedback.message_id == message_id,
                    MessageFeedback.user_id == self.user_id,
                )
            )
            duplicate_count = len(
                (
                    await session.scalars(
                        select(MessageFeedback).where(
                            MessageFeedback.message_id == message_id,
                            MessageFeedback.user_id == self.user_id,
                        )
                    )
                ).all()
            )
        self.assertIsNotNone(feedback_count)
        self.assertEqual(duplicate_count, 1)

        tree = await self.client.get(
            f"/api/v1/chat/conversations/{conversation_id}/tree",
            headers=self.headers,
        )
        self.assertEqual(tree.json()[0]["feedback_sentiment"], "sad")

        insights = await self.client.get("/api/v1/insights", headers=self.headers)
        self.assertEqual(insights.status_code, 200, insights.text)
        sentiment = insights.json()["response_sentiment"]
        self.assertEqual(sentiment["sad"], {"count": 1, "percentage": 100.0})
        self.assertEqual(sentiment["happy"]["count"], 0)
        self.assertEqual(sentiment["lower_rated_modes"][0]["name"], "ai_tutor")
        self.assertEqual(sentiment["lower_rated_topics"][0]["name"], "calculus")


if __name__ == "__main__":
    unittest.main()
