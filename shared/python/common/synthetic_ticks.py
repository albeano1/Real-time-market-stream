import asyncio
import os
import random
from datetime import datetime, timezone
from typing import Callable

from .kafka_util import publish
from .redis_util import set_state
from .source import set_data_source

TOPIC = "market.ticks"


def make_tick(symbol: str, price: float) -> dict:
    return {
        "schema_version": 1,
        "symbol": symbol,
        "price": round(price, 4),
        "size": random.randint(1, 200),
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "source": "trade",
    }


async def run_synthetic_feed(
    producer,
    watchlist: list[str],
    *,
    interval_sec: float | None = None,
    on_tick: Callable[[], None] | None = None,
    fallback_reason: str | None = None,
) -> None:
    interval = interval_sec or float(os.getenv("DEMO_TICK_INTERVAL_SEC", "0.5"))
    detail = fallback_reason or "Synthetic price generator"
    await set_data_source(
        "synthetic",
        provider="synthetic-feed",
        label="Synthetic demo feed",
        connected=True,
        detail=detail,
    )
    prices = {s: 100.0 + i * 25 for i, s in enumerate(watchlist)}
    while True:
        for symbol in watchlist:
            prices[symbol] *= 1 + random.uniform(-0.003, 0.003)
            tick = make_tick(symbol, prices[symbol])
            await publish(producer, TOPIC, symbol, tick)
            await set_state(f"state:tick:{symbol}", tick)
            if on_tick:
                on_tick()
        await asyncio.sleep(interval)


def should_fallback_to_synthetic(error: Exception) -> bool:
    msg = str(error).lower()
    return any(
        x in msg
        for x in (
            "websocket access",
            "auth_failed",
            "authentication failed",
            "auth_success not received",
        )
    )
