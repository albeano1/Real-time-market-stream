import asyncio
from typing import Callable

from fastapi import FastAPI
import uvicorn

_health_fn: Callable[[], dict] = lambda: {"status": "ok"}


def set_health_check(fn: Callable[[], dict]) -> None:
    global _health_fn
    _health_fn = fn


def start_health_server(port: int) -> asyncio.Task:
    app = FastAPI()

    @app.get("/health")
    def health() -> dict:
        return _health_fn()

    config = uvicorn.Config(app, host="0.0.0.0", port=port, log_level="warning")

    async def _run() -> None:
        server = uvicorn.Server(config)
        await server.serve()

    return asyncio.create_task(_run())
