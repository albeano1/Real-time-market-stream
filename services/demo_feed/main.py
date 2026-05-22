"""Standalone synthetic feed (optional; ingestion handles synthetic by default)."""
import asyncio
import os

import structlog
from aiokafka import AIOKafkaProducer

from common.config import Settings
from common.health import set_health_check, start_health_server
from common.kafka_util import create_producer
from common.logging import setup_logging
from common.pipeline_config import get_ui_config
from common.synthetic_ticks import run_synthetic_feed

log = structlog.get_logger()
_metrics = {"ticks_published": 0}


async def main() -> None:
    setup_logging("demo_feed")
    settings = Settings()
    producer = create_producer(settings.kafka_bootstrap)
    await producer.start()
    cfg = await get_ui_config()
    watchlist = cfg.get("watchlist") or settings.watchlist

    def on_tick() -> None:
        _metrics["ticks_published"] += 1

    set_health_check(lambda: {"status": "ok", **_metrics})
    health_task = start_health_server(int(os.getenv("HEALTH_PORT", "8085")))
    try:
        await run_synthetic_feed(producer, watchlist, on_tick=on_tick)
    finally:
        await producer.stop()
        health_task.cancel()


if __name__ == "__main__":
    asyncio.run(main())
