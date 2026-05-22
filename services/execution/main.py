import asyncio
import os
import time
from datetime import datetime, timezone

import structlog
from aiokafka import AIOKafkaProducer

from common.config import Settings
from common.health import set_health_check, start_health_server
from common.kafka_util import create_consumer, create_producer, publish
from common.logging import setup_logging
from common.pipeline_config import get_ui_config
from common.portfolio import apply_trade, compute_equity, load_portfolio, save_portfolio
from common.redis_util import get_redis, set_state
from common.validate import validate_event

log = structlog.get_logger()
INPUT_TOPIC = "market.signals"
OUTPUT_TOPIC = "market.executions"

MAX_POSITION_QTY = float(os.getenv("MAX_POSITION_QTY", "100"))
TRADE_QTY = float(os.getenv("TRADE_QTY", "10"))
TRADE_COOLDOWN_SEC = float(os.getenv("TRADE_COOLDOWN_SEC", "30"))
SLIPPAGE_BPS = float(os.getenv("SLIPPAGE_BPS", "2"))

_metrics = {"executions": 0}
_last_trade: dict[str, float] = {}


async def get_mid_price(symbol: str) -> float | None:
    r = get_redis()
    raw = await r.get(f"state:tick:{symbol}")
    if not raw:
        return None
    import json

    try:
        return float(json.loads(raw)["price"])
    except (json.JSONDecodeError, KeyError, TypeError):
        return None


async def sync_position_redis(symbol: str, qty: float, avg_cost: float) -> None:
    if qty == 0:
        r = get_redis()
        await r.delete(f"state:position:{symbol}")
        return
    await set_state(
        f"state:position:{symbol}",
        {"symbol": symbol, "position_qty": qty, "entry_price": avg_cost},
    )


async def publish_execution(
    producer: AIOKafkaProducer, execution: dict
) -> None:
    validate_event("execution", execution)
    await publish(producer, OUTPUT_TOPIC, execution["symbol"], execution)
    summary = await compute_equity(await load_portfolio())
    portfolio = await load_portfolio()
    await set_state("state:portfolio:summary", {**summary, "auto_trade_enabled": portfolio.get("auto_trade_enabled", True)})


async def try_auto_trade(
    producer: AIOKafkaProducer,
    symbol: str,
    side: int,
) -> None:
    portfolio = await load_portfolio()
    if not portfolio.get("auto_trade_enabled", True):
        return

    cfg = await get_ui_config()
    trade_qty = float(cfg.get("trade_qty", TRADE_QTY))
    cooldown = float(cfg.get("trade_cooldown_sec", TRADE_COOLDOWN_SEC))
    slippage_bps = float(cfg.get("slippage_bps", SLIPPAGE_BPS))
    max_pos = float(cfg.get("max_position_qty", MAX_POSITION_QTY))

    now = time.time()
    if now - _last_trade.get(symbol, 0) < cooldown:
        return

    mid = await get_mid_price(symbol)
    if mid is None or mid <= 0:
        return

    pos = portfolio.get("positions", {}).get(symbol, {"qty": 0.0})
    new_q = float(pos.get("qty", 0)) + side * trade_qty
    if abs(new_q) > max_pos:
        return

    updated, _, execution = apply_trade(
        portfolio, symbol, side, trade_qty, mid, slippage_bps, source="auto"
    )
    if execution is None:
        return

    await save_portfolio(updated)
    _last_trade[symbol] = now
    pos_after = updated["positions"].get(symbol, {"qty": 0, "avg_cost": 0})
    await sync_position_redis(symbol, pos_after["qty"], pos_after.get("avg_cost", 0))
    await publish_execution(producer, execution)
    _metrics["executions"] += 1
    log.info("auto_fill", **execution)


async def run_execution(settings: Settings) -> None:
    consumer = create_consumer(
        settings.kafka_bootstrap, "execution", [INPUT_TOPIC]
    )
    producer = create_producer(settings.kafka_bootstrap)
    await consumer.start()
    await producer.start()
    await load_portfolio()
    log.info("execution_sim_started")

    try:
        async for msg in consumer:
            signal = msg.value
            side = signal.get("side", 0)
            if side == 0:
                continue
            await try_auto_trade(producer, signal["symbol"], side)
    finally:
        await consumer.stop()
        await producer.stop()


async def main() -> None:
    setup_logging("execution")
    settings = Settings()

    async def health() -> dict:
        p = await load_portfolio()
        summary = await compute_equity(p)
        return {"status": "ok", "executions": _metrics["executions"], **summary}

    set_health_check(health)
    health_task = start_health_server(settings.health_port)
    try:
        await run_execution(settings)
    finally:
        health_task.cancel()


if __name__ == "__main__":
    asyncio.run(main())
