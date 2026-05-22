import json
from typing import Any

import redis.asyncio as redis

from .config import Settings

_client: redis.Redis | None = None


def get_redis(settings: Settings | None = None) -> redis.Redis:
    global _client
    if _client is None:
        url = (settings or Settings()).redis_url
        _client = redis.from_url(url, decode_responses=True)
    return _client


async def set_state(key: str, value: dict[str, Any]) -> None:
    r = get_redis()
    await r.set(key, json.dumps(value))
