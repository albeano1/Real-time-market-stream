import json
from typing import Any

from aiokafka import AIOKafkaConsumer, AIOKafkaProducer


def create_producer(bootstrap: str) -> AIOKafkaProducer:
    return AIOKafkaProducer(
        bootstrap_servers=bootstrap,
        value_serializer=lambda v: json.dumps(v).encode("utf-8"),
        key_serializer=lambda k: k.encode("utf-8") if k else None,
    )


def create_consumer(
    bootstrap: str,
    group_id: str,
    topics: list[str],
) -> AIOKafkaConsumer:
    return AIOKafkaConsumer(
        *topics,
        bootstrap_servers=bootstrap,
        group_id=group_id,
        value_deserializer=lambda v: json.loads(v.decode("utf-8")),
        key_deserializer=lambda k: k.decode("utf-8") if k else None,
        auto_offset_reset="latest",
    )


async def publish(
    producer: AIOKafkaProducer,
    topic: str,
    key: str | None,
    value: dict[str, Any],
) -> None:
    await producer.send_and_wait(topic, value=value, key=key)
