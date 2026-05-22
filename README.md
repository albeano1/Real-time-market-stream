# Real-Time Streaming Alpha Pipeline

A live system that processes streaming market data end-to-end: **ingestion → features → signals → paper execution** — with a React dashboard showing every stage in real time.

Unlike a batch “download CSV and backtest” workflow, this pipeline demonstrates:

- **Live ingestion** from Polygon.io WebSocket
- **Feature computation** on rolling tick windows
- **Signal generation** via online sklearn inference
- **Execution simulator** with slippage and position limits

## Dashboard

The UI runs at [http://localhost:3000](http://localhost:3000) after `make up`. It shows the live pipeline, market prices, model features/signals, and a full paper-trading account you can trade against manually or via auto-trade.

> **Images not showing in the editor?** Open the PNG files linked below, or view this README on GitHub after push. Cursor/VS Code often block local image preview in READMEs.

### Overview — pipeline, market, and controls

<p align="center">
  <img src="docs/dashboard-overview.png" alt="Dashboard overview — pipeline, controls, market, alpha, paper trading" width="900" />
</p>

<p align="center">
  <a href="docs/dashboard-overview.png">docs/dashboard-overview.png</a>
</p>

- **Controls** — data feed (Auto / Live / Synthetic), watchlist symbols
- **Pipeline** — event counts for ingestion → features → inference → simulator (LIVE when streaming)
- **Market** — latest prices and sparklines per symbol
- **Alpha** — rolling features and LONG / SHORT / FLAT signals with confidence
- **Paper Trading Simulator** — cash, equity, P&L, and auto-trade toggle

### Paper trading and alpha detail

<p align="center">
  <img src="docs/paper-trading.png" alt="Paper trading simulator — manual trades, knobs, positions, fills" width="900" />
</p>

<p align="center">
  <a href="docs/paper-trading.png">docs/paper-trading.png</a>
</p>

- **Alpha table** — `ret_1s` / `ret_5s` are returns vs the last 1 and 5 **ticks** (not literal seconds on synthetic feed); `vol_30s` is tick volatility; `vwap_dist` is distance from a volume-weighted average
- **Place a trade** — pick a symbol, set share size, Buy / Sell with play money
- **Simulator knobs** — cooldown (auto trades), slippage, max position, reset to `STARTING_CASH`
- **Open positions** — long/short size, entry, and mark price
- **Recent fills** — `YOU` = manual, `AUTO` = model-driven

## Architecture

```mermaid
flowchart LR
  Polygon[Polygon_WS] --> Ingest[ingestion]
  Ingest --> Kafka[(Kafka)]
  Kafka --> Features[features]
  Features --> Kafka
  Kafka --> Infer[inference]
  Infer --> Kafka
  Kafka --> Exec[execution]
  Exec --> Kafka
  Kafka --> API[api]
  API --> Dash[dashboard]
  Features --> Redis[(Redis)]
  Exec --> Redis
  API --> Redis
```

| Component | Port | Role |
|-----------|------|------|
| Kafka | 9092 | Event bus (`market.ticks`, `.features`, `.signals`, `.executions`) |
| Redis | 6379 | Hot state for REST snapshots |
| Ingestion | 8081 | Polygon WS → Kafka |
| Features | 8082 | Ticks → rolling features |
| Inference | 8083 | Features → model signals |
| Execution | 8084 | Signals → paper fills |
| API | 4000 | Kafka → WebSocket + REST |
| Dashboard | 3000 | React UI |

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose
- [Polygon.io](https://polygon.io/) API key with **Stocks WebSocket** access
  - Free/starter tiers: set `POLYGON_WS_URL=wss://delayed.polygon.io/stocks` in `.env`

## Quickstart

```bash
# 1. Configure
cp .env.example .env
# Edit .env and set POLYGON_API_KEY

# 2. Train the baseline model (one-time, offline)
pip install scikit-learn numpy
make train-model

# 3. Start the full stack
make up

# Recommended — auto-fallback when WS is not on your plan:
#   DATA_SOURCE=auto
#   POLYGON_API_KEY=your_key

# Or use dashboard **Controls** to switch Live / Synthetic / Auto at runtime.

# 4. Open the dashboard
open http://localhost:3000

# 5. Smoke test
make smoke
```

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `POLYGON_API_KEY` | — | Required for live ingestion |
| `WATCHLIST` | `AAPL,MSFT,NVDA` | Comma-separated tickers |
| `POLYGON_WS_URL` | `wss://socket.polygon.io/stocks` | Use delayed URL on lower tiers |
| `SLIPPAGE_BPS` | `2` | Paper fill slippage |
| `TRADE_COOLDOWN_SEC` | `30` | Min seconds between trades per symbol |
| `TRADE_QTY` | `10` | Shares per simulated fill |
| `STARTING_CASH` | `100000` | Paper account starting balance |
| `DATA_SOURCE` | `auto` | `auto` (Polygon then synthetic fallback), `live`, or `synthetic` |
| `DEMO_TICK_INTERVAL_SEC` | `0.5` | Seconds between synthetic ticks (~2 ticks/sec across symbols) |

## Kafka topics

| Topic | Producer | Consumer |
|-------|----------|----------|
| `market.ticks` | ingestion | features, api |
| `market.features` | features | inference, api |
| `market.signals` | inference | execution, api |
| `market.executions` | execution | api |

Event schemas live in [`shared/schemas/`](shared/schemas/).

## Development

```bash
# Infra only
make dev

# Tail logs
make logs

# Tear down
make down
```

Train the model with Polygon historical bars (falls back to synthetic data if the API call fails):

```bash
POLYGON_API_KEY=your_key make train-model
```

## Paper trading simulator

The dashboard includes a **$100,000 play-money account** (configurable via `STARTING_CASH`):

- **Buy / Sell** buttons per symbol with adjustable share size
- Live **cash, equity, total P&L, unrealized P&L**
- Toggle **auto-trade** (model-driven fills) vs manual only
- Sliders for trade size, cooldown, slippage, max position
- **Reset account** to starting cash

API: `GET /simulator`, `POST /simulator/trade`, `PUT /simulator/settings`, `POST /simulator/reset`

## Disclaimer

This project is for **demonstration and education** only. The execution layer is a **paper trading simulator** — not connected to any broker. This is not investment advice.

## Smoke test

With the stack running (`make up`):

```bash
make smoke          # health checks only
make test-pipeline  # inject synthetic ticks + health checks
```

`make test-pipeline` proves the full Kafka → features → inference → execution path without a Polygon key.

Expected: all health endpoints return JSON with `"status":"ok"` (API may show `"degraded"` until Kafka consumers connect). The dashboard at http://localhost:3000 should show increasing event counters once `POLYGON_API_KEY` is set and the market is open.

## Troubleshooting

| Issue | Fix |
|-------|-----|
| Dashboard shows wrong feed | Set `DATA_SOURCE=live` or `synthetic` in `.env`, then `make up` |
| `auth_failed` / plan doesn't include websocket | REST works but WS needs a paid Polygon/Massive tier; use `DATA_SOURCE=synthetic` or upgrade at https://massive.com/pricing |
| `auth_failed` (invalid key) | Check `POLYGON_API_KEY` has no extra spaces; regenerate key in dashboard |
| Inference shows 0 signals | Run `make train-model` and ensure `models/baseline.pkl` exists |
| Dashboard disconnected | Confirm API on port 4000; WebSocket URL matches `VITE_WS_URL` |
| No ticks during market close | Normal — stream is quiet outside US market hours |

## Future work

- Real broker integration (Alpaca, IBKR)
- Flink/Spark for stateful stream processing
- Avro Schema Registry
- Kubernetes deployment
