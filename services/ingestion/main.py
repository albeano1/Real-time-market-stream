import asyncio
import json
import os
import random

import structlog
import websockets
from aiokafka import AIOKafkaProducer

from common.config import Settings
from common.health import set_health_check, start_health_server
from common.kafka_util import create_producer, publish
from common.logging import setup_logging
from common.pipeline_config import get_ui_config
from common.redis_util import set_state
from common.source import set_data_source
from common.synthetic_ticks import should_fallback_to_synthetic
from common.validate import validate_event

log = structlog.get_logger()
TOPIC = "market.ticks"

_metrics = {"ticks": 0, "connected": False, "last_tick_at": None, "feed": "unknown"}


async def _recv_status_batch(ws) -> list[dict]:
    raw = json.loads(await ws.recv())
    return raw if isinstance(raw, list) else [raw]


def _status_messages(batch: list) -> list[dict]:
    return [m for m in batch if isinstance(m, dict) and m.get("ev") == "status"]


async def _wait_for_connected(ws) -> None:
    for _ in range(5):
        batch = await _recv_status_batch(ws)
        if any(m.get("status") == "connected" for m in _status_messages(batch)):
            return
    raise RuntimeError("Polygon connected status not received")


async def _authenticate(ws, api_key: str) -> None:
    await ws.send(json.dumps({"action": "auth", "params": api_key.strip()}))
    for _ in range(5):
        batch = await _recv_status_batch(ws)
        for m in _status_messages(batch):
            if m.get("status") == "auth_failed":
                raise RuntimeError(m.get("message", "authentication failed"))
            if m.get("status") == "auth_success":
                return
    raise RuntimeError("Polygon auth_success not received")


def _now_iso() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat()


def normalize_polygon_message(msg: dict) -> dict | None:
    from datetime import datetime, timezone

    ev = msg.get("ev")
    if ev == "T":
        return {
            "schema_version": 1,
            "symbol": msg.get("sym", ""),
            "price": float(msg.get("p", 0)),
            "size": float(msg.get("s", 0)),
            "timestamp": datetime.fromtimestamp(
                msg.get("t", 0) / 1000, tz=timezone.utc
            ).isoformat()
            if msg.get("t")
            else _now_iso(),
            "source": "trade",
        }
    if ev == "Q":
        bid = float(msg.get("bp", 0))
        ask = float(msg.get("ap", 0))
        mid = (bid + ask) / 2 if bid and ask else 0
        if mid <= 0:
            return None
        return {
            "schema_version": 1,
            "symbol": msg.get("sym", ""),
            "price": mid,
            "size": float(msg.get("bs", 0)) + float(msg.get("as", 0)),
            "timestamp": datetime.fromtimestamp(
                msg.get("t", 0) / 1_000_000_000, tz=timezone.utc
            ).isoformat()
            if msg.get("t")
            else _now_iso(),
            "source": "quote",
            "bid": bid,
            "ask": ask,
        }
    return None


async def _run_synthetic(producer: AIOKafkaProducer, reason: str | None = None) -> None:
    _metrics["feed"] = "synthetic"
    _metrics["connected"] = True

    while True:
        cfg = await get_ui_config()
        if cfg.get("feed_mode") == "live":
            return
        watchlist = cfg.get("watchlist") or ["AAPL", "MSFT", "NVDA"]
        await set_data_source(
            "synthetic",
            provider="synthetic-feed",
            label="Synthetic demo feed",
            connected=True,
            detail=reason or "Synthetic price generator",
        )
        prices = {s: 100.0 + i * 25 for i, s in enumerate(watchlist)}
        interval = float(os.getenv("DEMO_TICK_INTERVAL_SEC", "0.5"))
        cycles = 0
        while cycles < 120:  # refresh config every ~60s at 0.5s interval
            cfg = await get_ui_config()
            if cfg.get("feed_mode") == "live":
                return
            watchlist = cfg.get("watchlist") or watchlist
            for symbol in watchlist:
                prices.setdefault(symbol, 100.0)
                prices[symbol] *= 1 + random.uniform(-0.003, 0.003)
                tick = {
                    "schema_version": 1,
                    "symbol": symbol,
                    "price": round(prices[symbol], 4),
                    "size": random.randint(1, 200),
                    "timestamp": _now_iso(),
                    "source": "trade",
                }
                await publish(producer, TOPIC, symbol, tick)
                await set_state(f"state:tick:{symbol}", tick)
                _metrics["ticks"] += 1
                _metrics["last_tick_at"] = tick["timestamp"]
            _metrics["connected"] = True
            _metrics["feed"] = "synthetic"
            cycles += 1
            await asyncio.sleep(interval)


async def _run_polygon(settings: Settings, producer: AIOKafkaProducer) -> None:
    if not settings.polygon_api_key:
        raise RuntimeError("POLYGON_API_KEY not set")

    cfg = await get_ui_config()
    watchlist = cfg.get("watchlist") or settings.watchlist
    subs = ",".join(f"T.{s}" for s in watchlist)

    async with websockets.connect(settings.polygon_ws_url) as ws:
        await _wait_for_connected(ws)
        await _authenticate(ws, settings.polygon_api_key)
        await ws.send(json.dumps({"action": "subscribe", "params": subs}))
        await _recv_status_batch(ws)
        _metrics["connected"] = True
        _metrics["feed"] = "live"
        await set_data_source(
            "live",
            provider="polygon",
            label="Polygon.io WebSocket",
            connected=True,
            detail=settings.polygon_ws_url,
        )
        log.info("polygon_streaming", watchlist=watchlist)

        async for raw in ws:
            cfg = await get_ui_config()
            if cfg.get("feed_mode") == "synthetic":
                return
            data = json.loads(raw)
            messages = data if isinstance(data, list) else [data]
            for msg in messages:
                if msg.get("ev") in ("status",):
                    continue
                tick = normalize_polygon_message(msg)
                if not tick or not tick["symbol"]:
                    continue
                validate_event("tick", tick)
                await publish(producer, TOPIC, tick["symbol"], tick)
                await set_state(f"state:tick:{tick['symbol']}", tick)
                _metrics["ticks"] += 1
                _metrics["last_tick_at"] = tick["timestamp"]


async def ingestion_loop(settings: Settings, producer: AIOKafkaProducer) -> None:
    while True:
        cfg = await get_ui_config()
        mode = cfg.get("feed_mode", "auto")
        log.info("ingestion_mode", mode=mode)

        if mode == "synthetic":
            await _run_synthetic(producer)
            continue

        if mode == "live":
            try:
                await _run_polygon(settings, producer)
            except Exception as e:
                _metrics["connected"] = False
                log.warning("polygon_failed", error=str(e))
                await asyncio.sleep(10)
            continue

        # auto: try Polygon; on any failure use synthetic (e.g. plan lacks WS)
        try:
            await _run_polygon(settings, producer)
        except Exception as e:
            _metrics["connected"] = False
            reason = str(e)
            log.info("auto_fallback_synthetic", reason=reason)
            await _run_synthetic(
                producer,
                reason=f"Polygon unavailable — using synthetic data. ({reason[:100]})",
            )


async def main() -> None:
    setup_logging("ingestion")
    settings = Settings()
    producer = create_producer(settings.kafka_bootstrap)
    await producer.start()
    log.info("ingestion_started")

    set_health_check(lambda: {"status": "ok", **_metrics})
    health_task = start_health_server(settings.health_port)

    try:
        await ingestion_loop(settings, producer)
    finally:
        await producer.stop()
        health_task.cancel()


if __name__ == "__main__":
    asyncio.run(main())
