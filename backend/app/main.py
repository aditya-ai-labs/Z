from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.db import engine
from app.core.redis import create_redis_client, redis_client
from app.api.v1 import router as v1_router


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    try:
        yield
    finally:
        try:
            await redis_client.aclose()
        finally:
            await engine.dispose()


app = FastAPI(title="Z API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://172.20.128.1:3000",
        "http://10.238.191.16:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(v1_router)


@app.get("/health")
async def health() -> dict[str, str]:
    database_status = "ok"
    redis_status = "ok"

    try:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        database_status = "unavailable"

    health_redis_client = create_redis_client()
    try:
        await health_redis_client.ping()
    except RedisError:
        redis_status = "unavailable"
    finally:
        await health_redis_client.aclose()

    if database_status != "ok" or redis_status != "ok":
        raise HTTPException(
            status_code=503,
            detail={
                "status": "unhealthy",
                "database": database_status,
                "redis": redis_status,
            },
        )

    return {
        "status": "ok",
        "database": database_status,
        "redis": redis_status,
    }
