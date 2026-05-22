import Redis from "ioredis";

const PORTFOLIO_KEY = "state:portfolio";
const DEFAULT_STARTING_CASH = 100_000;

export function defaultPortfolio(startingCash = DEFAULT_STARTING_CASH) {
  return {
    cash: startingCash,
    starting_cash: startingCash,
    realized_pnl: 0,
    auto_trade_enabled: true,
    positions: {},
  };
}

export async function loadPortfolio(redis) {
  const raw = await redis.get(PORTFOLIO_KEY);
  if (!raw) {
    const p = defaultPortfolio();
    await savePortfolio(redis, p);
    return p;
  }
  try {
    return JSON.parse(raw);
  } catch {
    const p = defaultPortfolio();
    await savePortfolio(redis, p);
    return p;
  }
}

export async function savePortfolio(redis, portfolio) {
  await redis.set(PORTFOLIO_KEY, JSON.stringify(portfolio));
}

function slippageFill(mid, side, slippageBps) {
  const slip = slippageBps / 10000;
  return side > 0 ? mid * (1 + slip) : mid * (1 - slip);
}

export function applyTrade(portfolio, symbol, side, qty, midPrice, slippageBps, source = "manual") {
  if (qty <= 0 || ![-1, 1].includes(side) || midPrice <= 0) {
    return { portfolio, realized: 0, execution: null, error: "Invalid trade" };
  }

  const fill = slippageFill(midPrice, side, slippageBps);
  const positions = portfolio.positions || (portfolio.positions = {});
  const pos = positions[symbol] || { qty: 0, avg_cost: 0 };
  let q = pos.qty;
  let avg = pos.avg_cost || 0;
  const tradeDelta = side * qty;
  let realized = 0;

  if (q !== 0 && (q > 0) !== (tradeDelta > 0)) {
    const closed = Math.min(Math.abs(q), Math.abs(tradeDelta));
    realized = (fill - avg) * closed * (q > 0 ? 1 : -1);
  }

  if (side > 0) {
    const cost = qty * fill;
    if (portfolio.cash < cost) {
      return { portfolio, realized: 0, execution: null, error: "Insufficient cash" };
    }
    portfolio.cash -= cost;
  } else {
    portfolio.cash += qty * fill;
  }

  const newQ = q + tradeDelta;
  if (newQ === 0) avg = 0;
  else if (q === 0 || (q > 0) === (tradeDelta > 0)) {
    avg = (Math.abs(q) * avg + Math.abs(tradeDelta) * fill) / Math.abs(newQ);
  }

  positions[symbol] = { qty: newQ, avg_cost: avg };
  portfolio.realized_pnl = (portfolio.realized_pnl || 0) + realized;

  const execution = {
    schema_version: 1,
    symbol,
    timestamp: new Date().toISOString(),
    side,
    qty,
    fill_price: fill,
    slippage_bps: slippageBps,
    realized_pnl: realized,
    position_qty: newQ,
    source,
    cash_after: portfolio.cash,
  };

  return { portfolio, realized, execution, error: null };
}

export async function computeEquity(redis, portfolio) {
  let unrealized = 0;
  const marks = {};
  for (const [symbol, pos] of Object.entries(portfolio.positions || {})) {
    const q = pos.qty;
    if (!q) continue;
    const raw = await redis.get(`state:tick:${symbol}`);
    if (!raw) continue;
    try {
      const price = JSON.parse(raw).price;
      marks[symbol] = price;
      const avg = pos.avg_cost || price;
      unrealized += (price - avg) * q;
    } catch (_) {}
  }
  const cash = portfolio.cash ?? 0;
  const equity = cash + unrealized;
  const starting = portfolio.starting_cash ?? DEFAULT_STARTING_CASH;
  return {
    cash,
    equity,
    unrealized_pnl: unrealized,
    realized_pnl: portfolio.realized_pnl ?? 0,
    total_pnl: equity - starting,
    marks,
  };
}

export async function getMidPrice(redis, symbol) {
  const raw = await redis.get(`state:tick:${symbol}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw).price;
  } catch {
    return null;
  }
}
