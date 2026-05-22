import json
from datetime import datetime, timezone
from typing import Any

from .redis_util import get_redis

SOURCE_KEY = "state:pipeline:source"


async def set_data_source(
    mode: str,
    *,
    provider: str,
    label: str,
    connected: bool = True,
    detail: str | None = None,
) -> None:
    payload: dict[str, Any] = {
        "mode": mode,
        "provider": provider,
        "label": label,
        "connected": connected,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    if detail:
        payload["detail"] = detail
    r = get_redis()
    await r.set(SOURCE_KEY, json.dumps(payload))
