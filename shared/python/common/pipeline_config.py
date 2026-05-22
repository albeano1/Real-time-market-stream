import json
import os
from typing import Any

from .redis_util import get_redis

CONFIG_KEY = "state:config:ui"


def _env_defaults() -> dict[str, Any]:
    raw = os.getenv("WATCHLIST", "AAPL,MSFT,NVDA")
    return {
        "feed_mode": os.getenv("DATA_SOURCE", "auto"),
        "watchlist": [s.strip().upper() for s in raw.split(",") if s.strip()],
        "trade_qty": float(os.getenv("TRADE_QTY", "10")),
        "trade_cooldown_sec": float(os.getenv("TRADE_COOLDOWN_SEC", "30")),
        "slippage_bps": float(os.getenv("SLIPPAGE_BPS", "2")),
        "max_position_qty": float(os.getenv("MAX_POSITION_QTY", "100")),
        "starting_cash": float(os.getenv("STARTING_CASH", "100000")),
    }


async def get_ui_config() -> dict[str, Any]:
    r = get_redis()
    raw = await r.get(CONFIG_KEY)
    cfg = _env_defaults()
    if raw:
        try:
            cfg.update(json.loads(raw))
        except json.JSONDecodeError:
            pass
    if cfg.get("feed_mode") not in ("auto", "live", "synthetic"):
        cfg["feed_mode"] = "auto"
    return cfg


async def set_ui_config(updates: dict[str, Any]) -> dict[str, Any]:
    cfg = await get_ui_config()
    cfg.update(updates)
    r = get_redis()
    await r.set(CONFIG_KEY, json.dumps(cfg))
    return cfg
