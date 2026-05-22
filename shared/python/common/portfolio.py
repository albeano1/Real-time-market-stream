import json
from datetime import datetime, timezone
from typing import Any

from .redis_util import get_redis

PORTFOLIO_KEY = "state:portfolio"
DEFAULT_STARTING_CASH = 100_000.0


def default_portfolio(starting_cash: float = DEFAULT_STARTING_CASH) -> dict[str, Any]:
    return {
        "cash": starting_cash,
        "starting_cash": starting_cash,
        "realized_pnl": 0.0,
        "auto_trade_enabled": True,
        "positions": {},
    }


async def load_portfolio() -> dict[str, Any]:
    r = get_redis()
    raw = await r.get(PORTFOLIO_KEY)
    if not raw:
        p = default_portfolio()
        await save_portfolio(p)
        return p
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        p = default_portfolio()
        await save_portfolio(p)
        return p


async def save_portfolio(portfolio: dict[str, Any]) -> None:
    r = get_redis()
    await r.set(PORTFOLIO_KEY, json.dumps(portfolio))


def slippage_fill(mid: float, side: int, slippage_bps: float) -> float:
    slip = slippage_bps / 10000.0
    return mid * (1 + slip) if side > 0 else mid * (1 - slip)


def apply_trade(
    portfolio: dict[str, Any],
    symbol: str,
    side: int,
    qty: float,
    mid_price: float,
    slippage_bps: float,
    *,
    source: str = "auto",
) -> tuple[dict[str, Any], float, dict[str, Any] | None]:
    """side: 1 = buy, -1 = sell. Returns (portfolio, realized, execution_event or None if rejected)."""
    if qty <= 0 or side not in (-1, 1) or mid_price <= 0:
        return portfolio, 0.0, None

    fill = slippage_fill(mid_price, side, slippage_bps)
    positions = portfolio.setdefault("positions", {})
    pos = positions.get(symbol, {"qty": 0.0, "avg_cost": 0.0})
    q = float(pos["qty"])
    avg = float(pos.get("avg_cost") or 0.0)
    trade_delta = side * qty
    realized = 0.0

    if q != 0 and (q > 0) != (trade_delta > 0):
        closed = min(abs(q), abs(trade_delta))
        realized = (fill - avg) * closed * (1.0 if q > 0 else -1.0)

    if side > 0:
        cost = qty * fill
        if portfolio["cash"] < cost:
            return portfolio, 0.0, None
        portfolio["cash"] -= cost
    else:
        portfolio["cash"] += qty * fill

    new_q = q + trade_delta
    if new_q == 0:
        avg = 0.0
    elif q == 0 or (q > 0) == (trade_delta > 0):
        total = abs(q) * avg + abs(trade_delta) * fill
        avg = total / abs(new_q) if new_q else 0.0

    positions[symbol] = {"qty": new_q, "avg_cost": avg}
    portfolio["realized_pnl"] = float(portfolio.get("realized_pnl", 0)) + realized

    execution = {
        "schema_version": 1,
        "symbol": symbol,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "side": side,
        "qty": qty,
        "fill_price": fill,
        "slippage_bps": slippage_bps,
        "realized_pnl": realized,
        "position_qty": new_q,
        "source": source,
        "cash_after": portfolio["cash"],
    }
    return portfolio, realized, execution


async def compute_equity(portfolio: dict[str, Any]) -> dict[str, Any]:
    r = get_redis()
    unrealized = 0.0
    marks: dict[str, float] = {}
    for symbol, pos in portfolio.get("positions", {}).items():
        q = float(pos["qty"])
        if q == 0:
            continue
        raw = await r.get(f"state:tick:{symbol}")
        if not raw:
            continue
        try:
            price = float(json.loads(raw)["price"])
        except (json.JSONDecodeError, KeyError, TypeError):
            continue
        marks[symbol] = price
        avg = float(pos.get("avg_cost") or price)
        unrealized += (price - avg) * q

    cash = float(portfolio.get("cash", 0))
    realized = float(portfolio.get("realized_pnl", 0))
    equity = cash + unrealized
    starting = float(portfolio.get("starting_cash", DEFAULT_STARTING_CASH))
    return {
        "cash": cash,
        "equity": equity,
        "unrealized_pnl": unrealized,
        "realized_pnl": realized,
        "total_pnl": equity - starting,
        "marks": marks,
    }
