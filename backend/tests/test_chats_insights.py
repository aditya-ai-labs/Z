import unittest
import uuid

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, func, select

from app.core.db import AsyncSessionLocal
from app.main import app
from app.models import Message, User


class ChatsAndInsightsTests(unittest.IsolatedAsyncioTestCase):
    async def test_sidebar_chat_crud_search_and_insights(self) -> None:
        email = f"sidebar-{uuid.uuid4()}@example.com"
        other_email = f"sidebar-owner-{uuid.uuid4()}@example.com"
        password = "Sidebar-Integration-Password"
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            try:
                registration = await client.post(
                    "/api/v1/auth/register",
                    json={
                        "email": email,
                        "password": password,
                        "full_name": "Sidebar Test",
                    },
                )
                self.assertEqual(registration.status_code, 201, registration.text)
                login = await client.post(
                    "/api/v1/auth/login",
                    json={"email": email, "password": password},
                )
                self.assertEqual(login.status_code, 200, login.text)
                headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

                profile = await client.get("/api/v1/auth/me", headers=headers)
                self.assertEqual(profile.status_code, 200, profile.text)
                self.assertEqual(profile.json()["name"], "Sidebar Test")
                self.assertEqual(profile.json()["plan"], "Free Plan")
                self.assertEqual((await client.get("/api/v1/insights")).status_code, 401)

                other_registration = await client.post(
                    "/api/v1/auth/register",
                    json={"email": other_email, "password": password},
                )
                self.assertEqual(
                    other_registration.status_code,
                    201,
                    other_registration.text,
                )
                other_login = await client.post(
                    "/api/v1/auth/login",
                    json={"email": other_email, "password": password},
                )
                other_headers = {
                    "Authorization": f"Bearer {other_login.json()['access_token']}"
                }
                created = await client.post(
                    "/api/v1/chats",
                    headers=headers,
                    json={"mode": "ai_tutor"},
                )
                self.assertEqual(created.status_code, 201, created.text)
                self.assertEqual(created.json()["title"], "New Chat")
                chat_id = uuid.UUID(created.json()["id"])

                other_chat = await client.post(
                    "/api/v1/chats",
                    headers=headers,
                    json={"title": "Mock Interview Notes", "mode": "mock_interview"},
                )
                self.assertEqual(other_chat.status_code, 201, other_chat.text)
                other_chat_id = uuid.UUID(other_chat.json()["id"])

                searched = await client.get(
                    "/api/v1/chats",
                    headers=headers,
                    params={"search": "mOcK", "mode": "mock_interview"},
                )
                self.assertEqual(searched.status_code, 200, searched.text)
                self.assertEqual(
                    [item["id"] for item in searched.json()],
                    [str(other_chat_id)],
                )
                self.assertIn(
                    searched.json()[0]["group"],
                    {"Today", "Yesterday", "Previous 7 Days", "Older"},
                )

                renamed = await client.patch(
                    f"/api/v1/chats/{chat_id}",
                    headers=headers,
                    json={"title": "  Calculus Review  "},
                )
                self.assertEqual(renamed.status_code, 200, renamed.text)
                self.assertEqual(renamed.json()["title"], "Calculus Review")
                foreign_chat = await client.post(
                    "/api/v1/chats",
                    headers=other_headers,
                    json={"title": "Private Chat"},
                )
                self.assertEqual(foreign_chat.status_code, 201, foreign_chat.text)
                foreign_chat_id = foreign_chat.json()["id"]
                self.assertEqual(
                    (
                        await client.patch(
                            f"/api/v1/chats/{foreign_chat_id}",
                            headers=headers,
                            json={"title": "Not yours"},
                        )
                    ).status_code,
                    404,
                )
                self.assertEqual(
                    (
                        await client.delete(
                            f"/api/v1/chats/{foreign_chat_id}",
                            headers=headers,
                        )
                    ).status_code,
                    404,
                )
                missing_rename = await client.patch(
                    f"/api/v1/chats/{uuid.uuid4()}",
                    headers=headers,
                    json={"title": "Missing"},
                )
                self.assertEqual(missing_rename.status_code, 404)

                async with AsyncSessionLocal() as session:
                    session.add(
                        Message(
                            conversation_id=other_chat_id,
                            role="user",
                            content="A message to be removed with its chat.",
                        )
                    )
                    await session.commit()

                deleted = await client.delete(
                    f"/api/v1/chats/{other_chat_id}",
                    headers=headers,
                )
                self.assertEqual(deleted.status_code, 204, deleted.text)
                missing_delete = await client.delete(
                    f"/api/v1/chats/{other_chat_id}",
                    headers=headers,
                )
                self.assertEqual(missing_delete.status_code, 404)
                async with AsyncSessionLocal() as session:
                    remaining_deleted_messages = await session.scalar(
                        select(func.count(Message.id)).where(
                            Message.conversation_id == other_chat_id
                        )
                    )
                    session.add(
                        Message(
                            conversation_id=chat_id,
                            role="user",
                            content="Studying calculus.",
                        )
                    )
                    await session.commit()
                self.assertEqual(remaining_deleted_messages, 0)

                insights = await client.get("/api/v1/insights", headers=headers)
                self.assertEqual(insights.status_code, 200, insights.text)
                data = insights.json()
                self.assertEqual(data["total_chats"], 1)
                self.assertEqual(data["total_messages"], 1)
                self.assertGreaterEqual(data["study_streak_days"], 1)
                self.assertEqual(data["mock_interviews_completed"], 0)
                self.assertEqual(data["avg_mock_score"], 0)
                self.assertEqual(data["exams_completed"], 0)
                self.assertEqual(data["avg_exam_accuracy"], 0)
                self.assertEqual(
                    data["activity_by_mode"],
                    {"ai_tutor": 1, "mock_interview": 0, "exam_prep": 0},
                )
                self.assertEqual(data["recent_activity"], [])
                self.assertEqual(data["weak_topics"], [])
            finally:
                async with AsyncSessionLocal() as session:
                    await session.execute(delete(User).where(User.email == email))
                    await session.execute(delete(User).where(User.email == other_email))
                    await session.commit()


if __name__ == "__main__":
    unittest.main()
