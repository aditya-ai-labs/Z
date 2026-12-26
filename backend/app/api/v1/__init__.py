from fastapi import APIRouter

from app.api.v1.auth import router as auth_router
from app.api.v1.chat import router as chat_router
from app.api.v1.chats import router as chats_router
from app.api.v1.insights import router as insights_router
from app.api.v1.messages import router as messages_router
from app.api.v1.rag import router as rag_router
from app.api.v1.recommendations import router as recommendations_router
from app.api.v1.prep import router as prep_router
from app.api.v1.telemetry import router as telemetry_router

router = APIRouter(prefix="/api/v1")
router.include_router(auth_router)
router.include_router(rag_router)
router.include_router(chat_router)
router.include_router(chats_router)
router.include_router(insights_router)
router.include_router(messages_router)
router.include_router(telemetry_router)
router.include_router(recommendations_router)
router.include_router(prep_router)
