from collections.abc import AsyncIterator

from redis.asyncio import Redis

from app.core.config import settings


def create_redis_client() -> Redis:
    return Redis.from_url(settings.redis_url, decode_responses=True)


redis_client = create_redis_client()


async def get_redis() -> AsyncIterator[Redis]:
    yield redis_client
