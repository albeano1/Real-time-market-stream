import asyncio
from collections import deque
from datetime import datetime, timezone

import numpy as np
import structlog
from aiokafka import AIOKafkaProducer

from common.config import Settings
from common.health import set_health_check, start_health_server
from common.kafka_util import create_consumer, create_producer, publish
from common.logging import setup_logging
from common.redis_util import set_state
from common.validate import validate_event

log = structlog.get_logger()
INPUT_TOPIC = "market.ticks"
OUTPUT_TOPIC = "market.features"
WARMUP_TICKS = 30


class SymbolBuffer:
    def __init__(self, maxlen: int = 120) -> None:
        self.prices: deque[float] = deque(maxlen=maxlen)
        self.sizes: deque[float] = deque(maxlen=maxlen)
        self.timestamps: deque[str] = deque(maxlen=maxlen)
        self.bids: deque[float] = deque(maxlen=maxlen)
        self.asks: deque[float] = deque(maxlen=maxlen)

    def add(self, tick: dict) -> None:
        self.prices.append(tick["price"])
        self.sizes.append(tick.get("size", 0))
        self.timestamps.append(tick["timestamp"])
        if "bid" in tick:
            self.bids.append(tick["bid"])
        if "ask" in tick:
            self.asks.append(tick["ask"])

    def compute_features(self, symbol: str) -> dict | None:
        if len(self.prices) < WARMUP_TICKS:
            return None
        prices = np.array(self.prices, dtype=np.float64)
        sizes = np.array(self.sizes, dtype=np.float64)
        last = prices[-1]
        ret_1 = (last / prices[-2] - 1.0) if len(prices) > 1 else 0.0
        ret_5 = (last / prices[-6] - 1.0) if len(prices) > 5 else 0.0
        window = prices[-30:]
        vol = float(np.std(np.diff(window) / window[:-1])) if len(window) > 2 else 0.0
        vwap = float(np.sum(prices * sizes) / np.sum(sizes)) if np.sum(sizes) > 0 else last
        vwap_dist = (last / vwap - 1.0) if vwap else 0.0
        spread_bps = 0.0
        if self.bids and self.asks:
            bid, ask = self.bids[-1], self.asks[-1]
            mid = (bid + ask) / 2
            if mid > 0:
                spread_bps = (ask - bid) / mid * 10000
        return {
            "schema_version": 1,
            "symbol": symbol,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "features": {
                "return_1s": float(ret_1),
                "return_5s": float(ret_5),
                "vol_30s": float(vol),
                "vwap_dist": float(vwap_dist),
                "spread_bps": float(spread_bps),
            },
        }


_metrics = {"features_emitted": 0}


async def run_feature_engine(settings: Settings) -> None:
    consumer = create_consumer(
        settings.kafka_bootstrap, "feature-engine", [INPUT_TOPIC]
    )
    producer = create_producer(settings.kafka_bootstrap)
    await consumer.start()
    await producer.start()
    buffers: dict[str, SymbolBuffer] = {}
    log.info("feature_engine_started")

    try:
        async for msg in consumer:
            tick = msg.value
            symbol = tick["symbol"]
            await set_state(f"state:tick:{symbol}", tick)
            buf = buffers.setdefault(symbol, SymbolBuffer())
            buf.add(tick)
            feat = buf.compute_features(symbol)
            if feat is None:
                continue
            validate_event("feature", feat)
            await publish(producer, OUTPUT_TOPIC, symbol, feat)
            await set_state(f"state:features:{symbol}", feat)
            _metrics["features_emitted"] += 1
    finally:
        await consumer.stop()
        await producer.stop()


async def main() -> None:
    setup_logging("features")
    settings = Settings()
    set_health_check(lambda: {"status": "ok", **_metrics})
    health_task = start_health_server(settings.health_port)
    try:
        await run_feature_engine(settings)
    finally:
        health_task.cancel()


if __name__ == "__main__":
    asyncio.run(main())
