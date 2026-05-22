import asyncio
import os
import pickle
from datetime import datetime, timezone
from pathlib import Path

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
INPUT_TOPIC = "market.features"
OUTPUT_TOPIC = "market.signals"
FEATURE_ORDER = ["return_1s", "return_5s", "vol_30s", "vwap_dist", "spread_bps"]
LONG_THRESH = 0.55
SHORT_THRESH = 0.45

_metrics = {"signals_emitted": 0, "model_loaded": False}
_model = None
_model_version = "baseline-v1"


def load_model(path: str) -> object | None:
    p = Path(path)
    if not p.exists():
        log.warning("model_not_found", path=path)
        return None
    with open(p, "rb") as f:
        return pickle.load(f)


def features_to_vector(features: dict) -> np.ndarray:
    return np.array(
        [[features[k] for k in FEATURE_ORDER]], dtype=np.float64
    )


def prob_to_side(proba: float) -> tuple[int, float]:
    if proba > LONG_THRESH:
        return 1, proba
    if proba < SHORT_THRESH:
        return -1, 1.0 - proba
    return 0, max(proba, 1.0 - proba)


async def run_inference(settings: Settings) -> None:
    global _model
    model_path = os.getenv("MODEL_PATH", "models/baseline.pkl")
    _model = load_model(model_path)
    _metrics["model_loaded"] = _model is not None

    consumer = create_consumer(
        settings.kafka_bootstrap, "inference", [INPUT_TOPIC]
    )
    producer = create_producer(settings.kafka_bootstrap)
    await consumer.start()
    await producer.start()
    log.info("inference_started", model_loaded=_metrics["model_loaded"])

    try:
        async for msg in consumer:
            feat_event = msg.value
            if _model is None:
                continue
            vec = features_to_vector(feat_event["features"])
            proba = float(_model.predict_proba(vec)[0][1])
            side, confidence = prob_to_side(proba)
            signal = {
                "schema_version": 1,
                "symbol": feat_event["symbol"],
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "side": side,
                "confidence": confidence,
                "model_version": _model_version,
                "feature_snapshot": feat_event["features"],
            }
            validate_event("signal", signal)
            await publish(producer, OUTPUT_TOPIC, signal["symbol"], signal)
            await set_state(f"state:signal:{signal['symbol']}", signal)
            _metrics["signals_emitted"] += 1
    finally:
        await consumer.stop()
        await producer.stop()


async def main() -> None:
    setup_logging("inference")
    settings = Settings()
    set_health_check(lambda: {"status": "ok", **_metrics})
    health_task = start_health_server(settings.health_port)
    try:
        await run_inference(settings)
    finally:
        health_task.cancel()


if __name__ == "__main__":
    asyncio.run(main())
