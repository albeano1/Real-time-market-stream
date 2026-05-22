import os
from dataclasses import dataclass, field


@dataclass
class Settings:
    kafka_bootstrap: str = field(
        default_factory=lambda: os.getenv("KAFKA_BOOTSTRAP", "localhost:9092")
    )
    redis_url: str = field(
        default_factory=lambda: os.getenv("REDIS_URL", "redis://localhost:6379/0")
    )
    health_port: int = field(
        default_factory=lambda: int(os.getenv("HEALTH_PORT", "8080"))
    )
    polygon_api_key: str = field(
        default_factory=lambda: os.getenv("POLYGON_API_KEY", "")
    )
    polygon_ws_url: str = field(
        default_factory=lambda: os.getenv(
            "POLYGON_WS_URL", "wss://socket.polygon.io/stocks"
        )
    )
    watchlist: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not self.watchlist:
            raw = os.getenv("WATCHLIST", "AAPL,MSFT,NVDA")
            self.watchlist = [s.strip().upper() for s in raw.split(",") if s.strip()]
