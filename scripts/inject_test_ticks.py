#!/usr/bin/env python3
"""Inject synthetic ticks into Kafka for pipeline integration testing."""
import asyncio
import json
import os
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

# Allow running inside Docker (PYTHONPATH=/app/shared/python:/app) or locally
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "shared" / "python"))

from aiokafka import AIOKafkaProducer

BOOTSTRAP = os.getenv("KAFKA_BOOTSTRAP", "localhost:9092")
SYMBOLS = [s.strip().upper() for s in os.getenv("WATCHLIST", "AAPL,MSFT,NVDA").split(",") if s.strip()]
N_TICKS = int(os.getenv("N_TICKS", "40"))


async def main() -> None:
    producer = AIOKafkaProducer(
        bootstrap_servers=BOOTSTRAP,
        value_serializer=lambda v: json.dumps(v).encode(),
        key_serializer=lambda k: k.encode(),
    )
    await producer.start()
    prices = {s: 100.0 + i * 10 for i, s in enumerate(SYMBOLS)}
    print(f"Publishing {N_TICKS} rounds to market.ticks @ {BOOTSTRAP}")

    for _ in range(N_TICKS):
        for symbol in SYMBOLS:
            prices[symbol] *= 1 + random.uniform(-0.002, 0.002)
            tick = {
                "schema_version": 1,
                "symbol": symbol,
                "price": round(prices[symbol], 4),
                "size": random.randint(1, 100),
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "source": "trade",
            }
            await producer.send_and_wait("market.ticks", value=tick, key=symbol)
        await asyncio.sleep(0.05)

    await producer.stop()
    print("Done.")


if __name__ == "__main__":
    asyncio.run(main())
