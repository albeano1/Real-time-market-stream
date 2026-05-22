import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { Kafka } from "kafkajs";
import Redis from "ioredis";
import {
  applyTrade,
  computeEquity,
  defaultPortfolio,
  getMidPrice,
  loadPortfolio,
  savePortfolio,
} from "./portfolio.js";

const log = Fastify({ logger: true });
const PORT = parseInt(process.env.API_PORT || "4000", 10);
const KAFKA_BOOTSTRAP = process.env.KAFKA_BOOTSTRAP || "localhost:9092";
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379/0";
const WATCHLIST = (process.env.WATCHLIST || "AAPL,MSFT,NVDA")
  .split(",")
  .map((s) => s.trim().toUpperCase());

const TOPICS = [
  "market.ticks",
  "market.features",
  "market.signals",
  "market.executions",
];

const redis = new Redis(REDIS_URL);
const clients = new Set();

async function getDataSource() {
  const raw = await redis.get("state:pipeline:source");
  if (!raw) {
    return {
      mode: "unknown",
      provider: "none",
      label: "No feed active",
      connected: false,
      updated_at: null,
    };
  }
  try {
    return JSON.parse(raw);
  } catch {
    return { mode: "unknown", provider: "none", label: "Invalid source state", connected: false };
  }
}

const topicToType = {
  "market.ticks": "tick",
  "market.features": "feature",
  "market.signals": "signal",
  "market.executions": "execution",
};

function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload, ts: Date.now() });
  for (const client of clients) {
    if (client.readyState === 1) {
      client.send(msg);
    }
  }
}

async function startKafkaBridge() {
  const kafka = new Kafka({
    clientId: "alpha-api",
    brokers: [KAFKA_BOOTSTRAP],
  });
  const consumer = kafka.consumer({ groupId: "api-gateway" });

  let retries = 0;
  while (retries < 30) {
    try {
      await consumer.connect();
      for (const topic of TOPICS) {
        await consumer.subscribe({ topic, fromBeginning: false });
      }
      break;
    } catch (err) {
      retries++;
      log.log.warn({ err: err.message }, "kafka_connect_retry");
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  await consumer.run({
    eachMessage: async ({ topic, message }) => {
      try {
        const payload = JSON.parse(message.value.toString());
        const type = topicToType[topic] || topic;
        broadcast(type, payload);
      } catch (e) {
        log.log.error({ err: e.message }, "kafka_message_error");
      }
    },
  });
  return consumer;
}

await log.register(cors, { origin: true });
await log.register(websocket);

log.get("/health", async () => {
  let kafkaOk = false;
  let redisOk = false;
  try {
    await redis.ping();
    redisOk = true;
  } catch (_) {}
  try {
    const kafka = new Kafka({ clientId: "health", brokers: [KAFKA_BOOTSTRAP] });
    const admin = kafka.admin();
    await admin.connect();
    await admin.listTopics();
    await admin.disconnect();
    kafkaOk = true;
  } catch (_) {}
  const data_source = await getDataSource();
  return {
    status: kafkaOk && redisOk ? "ok" : "degraded",
    kafka: kafkaOk,
    redis: redisOk,
    ws_clients: clients.size,
    data_source,
  };
});

log.get("/source", async () => ({ data_source: await getDataSource() }));

log.get("/symbols", async () => {
  const raw = await redis.get("state:config:ui");
  if (raw) {
    try {
      const cfg = JSON.parse(raw);
      if (cfg.watchlist?.length) return { watchlist: cfg.watchlist };
    } catch (_) {}
  }
  return { watchlist: WATCHLIST };
});

log.get("/config", async () => {
  const raw = await redis.get("state:config:ui");
  const defaults = {
    feed_mode: process.env.DATA_SOURCE || "auto",
    watchlist: WATCHLIST,
    trade_qty: parseFloat(process.env.TRADE_QTY || "10"),
    trade_cooldown_sec: parseFloat(process.env.TRADE_COOLDOWN_SEC || "30"),
    slippage_bps: parseFloat(process.env.SLIPPAGE_BPS || "2"),
    max_position_qty: parseFloat(process.env.MAX_POSITION_QTY || "100"),
    starting_cash: parseFloat(process.env.STARTING_CASH || "100000"),
  };
  if (!raw) return defaults;
  try {
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
});

log.put("/config", async (req) => {
  const body = req.body || {};
  const raw = await redis.get("state:config:ui");
  let cfg = {
    feed_mode: process.env.DATA_SOURCE || "auto",
    watchlist: WATCHLIST,
    trade_qty: 10,
    trade_cooldown_sec: 30,
    slippage_bps: 2,
  };
  if (raw) {
    try {
      cfg = { ...cfg, ...JSON.parse(raw) };
    } catch (_) {}
  }
  if (body.feed_mode && ["auto", "live", "synthetic"].includes(body.feed_mode)) {
    cfg.feed_mode = body.feed_mode;
  }
  if (body.watchlist && Array.isArray(body.watchlist)) {
    cfg.watchlist = body.watchlist.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
  }
  if (body.trade_qty != null) cfg.trade_qty = Number(body.trade_qty);
  if (body.trade_cooldown_sec != null) cfg.trade_cooldown_sec = Number(body.trade_cooldown_sec);
  if (body.slippage_bps != null) cfg.slippage_bps = Number(body.slippage_bps);
  if (body.max_position_qty != null) cfg.max_position_qty = Number(body.max_position_qty);
  if (body.starting_cash != null) cfg.starting_cash = Number(body.starting_cash);
  await redis.set("state:config:ui", JSON.stringify(cfg));
  return { ok: true, config: cfg };
});

log.post("/config/reset", async () => {
  const keys = await redis.keys("state:position:*");
  const pnlKeys = await redis.keys("state:pnl:*");
  const all = [...keys, ...pnlKeys];
  if (all.length) await redis.del(...all);
  return { ok: true, cleared: all.length };
});

async function getSimConfig() {
  const raw = await redis.get("state:config:ui");
  const defaults = {
    trade_qty: parseFloat(process.env.TRADE_QTY || "10"),
    trade_cooldown_sec: parseFloat(process.env.TRADE_COOLDOWN_SEC || "30"),
    slippage_bps: parseFloat(process.env.SLIPPAGE_BPS || "2"),
    max_position_qty: parseFloat(process.env.MAX_POSITION_QTY || "100"),
    starting_cash: parseFloat(process.env.STARTING_CASH || "100000"),
  };
  if (!raw) return defaults;
  try {
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

async function simulatorSnapshot() {
  const portfolio = await loadPortfolio(redis);
  const summary = await computeEquity(redis, portfolio);
  const cfg = await getSimConfig();
  return { portfolio, summary, config: cfg };
}

log.get("/simulator", async () => simulatorSnapshot());

log.put("/simulator/settings", async (req) => {
  const body = req.body || {};
  const raw = await redis.get("state:config:ui");
  let cfg = await getSimConfig();
  if (raw) {
    try {
      cfg = { ...cfg, ...(JSON.parse(raw)) };
    } catch (_) {}
  }
  if (body.trade_qty != null) cfg.trade_qty = Number(body.trade_qty);
  if (body.trade_cooldown_sec != null) cfg.trade_cooldown_sec = Number(body.trade_cooldown_sec);
  if (body.slippage_bps != null) cfg.slippage_bps = Number(body.slippage_bps);
  if (body.max_position_qty != null) cfg.max_position_qty = Number(body.max_position_qty);
  if (body.auto_trade_enabled != null) {
    const portfolio = await loadPortfolio(redis);
    portfolio.auto_trade_enabled = Boolean(body.auto_trade_enabled);
    await savePortfolio(redis, portfolio);
  }
  const existingUi = raw ? JSON.parse(raw) : {};
  await redis.set("state:config:ui", JSON.stringify({ ...existingUi, ...cfg }));
  return { ok: true, ...(await simulatorSnapshot()) };
});

log.post("/simulator/trade", async (req) => {
  const { symbol, side, qty } = req.body || {};
  const sym = String(symbol || "").trim().toUpperCase();
  const tradeSide = Number(side);
  const tradeQty = Number(qty);
  if (!sym || ![1, -1].includes(tradeSide) || tradeQty <= 0) {
    return { ok: false, error: "symbol, side (1|-1), and qty required" };
  }

  const mid = await getMidPrice(redis, sym);
  if (!mid) return { ok: false, error: `No price for ${sym}` };

  const cfg = await getSimConfig();
  let portfolio = await loadPortfolio(redis);
  const pos = portfolio.positions?.[sym]?.qty ?? 0;
  const maxPos = cfg.max_position_qty ?? 100;
  if (Math.abs(pos + tradeSide * tradeQty) > maxPos) {
    return { ok: false, error: `Max position ${maxPos} shares` };
  }

  const { portfolio: updated, execution, error } = applyTrade(
    portfolio,
    sym,
    tradeSide,
    tradeQty,
    mid,
    cfg.slippage_bps ?? 2,
    "manual"
  );
  if (error || !execution) return { ok: false, error: error || "Trade rejected" };

  await savePortfolio(redis, updated);
  const posAfter = updated.positions[sym];
  if (posAfter?.qty) {
    await redis.set(
      `state:position:${sym}`,
      JSON.stringify({
        symbol: sym,
        position_qty: posAfter.qty,
        entry_price: posAfter.avg_cost,
      })
    );
  } else {
    await redis.del(`state:position:${sym}`);
  }
  await redis.set("state:portfolio:summary", JSON.stringify(await computeEquity(redis, updated)));
  broadcast("execution", execution);
  return { ok: true, execution, ...(await simulatorSnapshot()) };
});

log.post("/simulator/reset", async () => {
  const cfg = await getSimConfig();
  const starting = cfg.starting_cash ?? 100000;
  const portfolio = defaultPortfolio(starting);
  await savePortfolio(redis, portfolio);
  const posKeys = await redis.keys("state:position:*");
  if (posKeys.length) await redis.del(...posKeys);
  await redis.del("state:pnl:total");
  const summary = await computeEquity(redis, portfolio);
  await redis.set("state:portfolio:summary", JSON.stringify(summary));
  return { ok: true, ...summary, portfolio };
});

log.get("/state", async () => {
  const keys = await redis.keys("state:*");
  const state = {};
  if (keys.length) {
    const values = await redis.mget(keys);
    keys.forEach((key, i) => {
      if (key === "state:pipeline:source") return;
      try {
        state[key.replace("state:", "")] = JSON.parse(values[i]);
      } catch (_) {
        state[key] = values[i];
      }
    });
  }
  const rawCfg = await redis.get("state:config:ui");
  let config = null;
  if (rawCfg) {
    try {
      config = JSON.parse(rawCfg);
    } catch (_) {}
  }
  const watchlist = config?.watchlist?.length ? config.watchlist : WATCHLIST;
  return { state, watchlist, config, data_source: await getDataSource() };
});

log.get("/ws", { websocket: true }, (socket) => {
  clients.add(socket);
  socket.on("close", () => clients.delete(socket));
  socket.send(JSON.stringify({ type: "connected", payload: { watchlist: WATCHLIST } }));
});

const consumer = await startKafkaBridge();
log.listen({ port: PORT, host: "0.0.0.0" }, (err) => {
  if (err) {
    log.log.error(err);
    process.exit(1);
  }
  log.log.info(`API listening on ${PORT}`);
});

process.on("SIGTERM", async () => {
  await consumer.disconnect();
  redis.disconnect();
  process.exit(0);
});
