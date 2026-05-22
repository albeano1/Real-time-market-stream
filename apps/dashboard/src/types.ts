export type StreamType = "tick" | "feature" | "signal" | "execution" | "connected";

export interface StreamMessage {
  type: StreamType;
  payload: Record<string, unknown>;
  ts?: number;
}

export interface PipelineMetrics {
  ticks: number;
  features: number;
  signals: number;
  executions: number;
}

export type FeedMode = "auto" | "live" | "synthetic";

export interface PipelineConfig {
  feed_mode: FeedMode;
  watchlist: string[];
  trade_qty: number;
  trade_cooldown_sec: number;
  slippage_bps: number;
  max_position_qty?: number;
  starting_cash?: number;
}

export interface DataSourceInfo {
  mode: "live" | "synthetic" | "unknown";
  provider: string;
  label: string;
  connected: boolean;
  updated_at?: string | null;
  detail?: string;
}

export interface SymbolState {
  tick?: { price: number; timestamp: string; source: string };
  features?: { features: Record<string, number>; timestamp: string };
  signal?: { side: number; confidence: number; model_version: string };
  position?: { position_qty: number; entry_price?: number };
}

export interface PortfolioPosition {
  qty: number;
  avg_cost: number;
}

export interface Portfolio {
  cash: number;
  starting_cash: number;
  realized_pnl: number;
  auto_trade_enabled: boolean;
  positions: Record<string, PortfolioPosition>;
}

export interface PortfolioSummary {
  cash: number;
  equity: number;
  unrealized_pnl: number;
  realized_pnl: number;
  total_pnl: number;
  marks: Record<string, number>;
}
