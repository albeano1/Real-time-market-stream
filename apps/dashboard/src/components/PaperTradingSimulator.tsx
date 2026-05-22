import { useCallback, useEffect, useState } from "react";
import type { Portfolio, PortfolioSummary, PipelineConfig } from "../types";

function apiBase(): string {
  const env = import.meta.env.VITE_API_URL;
  if (env) return env.replace(/\/$/, "");
  const { protocol, hostname } = window.location;
  const host = hostname === "localhost" ? "localhost:4000" : `${hostname}:4000`;
  return `${protocol}//${host}`;
}

interface Props {
  watchlist: string[];
  recentFills: Record<string, unknown>[];
  onExecution?: () => void;
}

export function PaperTradingSimulator({
  watchlist,
  recentFills,
  onExecution,
}: Props) {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [config, setConfig] = useState<PipelineConfig | null>(null);
  const [tradeQty, setTradeQty] = useState(10);
  const [selectedSymbol, setSelectedSymbol] = useState("AAPL");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${apiBase()}/simulator`);
      const data = await r.json();
      setPortfolio(data.portfolio);
      setSummary(data.summary);
      setConfig(data.config);
      if (data.config?.trade_qty) setTradeQty(data.config.trade_qty);
    } catch (_) {}
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 2000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (watchlist.length && !watchlist.includes(selectedSymbol)) {
      setSelectedSymbol(watchlist[0]);
    }
  }, [watchlist, selectedSymbol]);

  const saveSettings = async (patch: Record<string, unknown>) => {
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch(`${apiBase()}/simulator/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await r.json();
      if (data.portfolio) setPortfolio(data.portfolio);
      if (data.summary) setSummary(data.summary);
      if (data.config) setConfig(data.config);
      setMessage("Settings updated.");
    } catch {
      setMessage("Failed to save settings.");
    } finally {
      setBusy(false);
    }
  };

  const placeTrade = async (side: 1 | -1) => {
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch(`${apiBase()}/simulator/trade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: selectedSymbol,
          side,
          qty: tradeQty,
        }),
      });
      const data = await r.json();
      if (!data.ok) {
        setMessage(data.error || "Trade failed");
        return;
      }
      setPortfolio(data.portfolio);
      setSummary(data.summary);
      setMessage(
        `${side > 0 ? "Bought" : "Sold"} ${tradeQty} ${selectedSymbol}`
      );
      onExecution?.();
    } catch {
      setMessage("Trade request failed.");
    } finally {
      setBusy(false);
    }
  };

  const resetAccount = async () => {
    if (!confirm("Reset to starting cash and clear all positions?")) return;
    setBusy(true);
    try {
      await fetch(`${apiBase()}/simulator/reset`, { method: "POST" });
      await refresh();
      setMessage("Account reset.");
      onExecution?.();
    } catch {
      setMessage("Reset failed.");
    } finally {
      setBusy(false);
    }
  };

  const mark = summary?.marks?.[selectedSymbol];
  const pos = portfolio?.positions?.[selectedSymbol];
  const unrealizedSym =
    pos && mark != null ? (mark - pos.avg_cost) * pos.qty : 0;

  return (
    <section className="rounded-lg border border-terminal-border bg-terminal-panel p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-terminal-warn">
            Paper Trading Simulator
          </h2>
          <p className="mt-1 text-xs text-terminal-muted">
            Play money — trade manually or let the model auto-trade when enabled.
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={portfolio?.auto_trade_enabled ?? true}
            disabled={busy}
            onChange={(e) =>
              saveSettings({ auto_trade_enabled: e.target.checked })
            }
            className="accent-terminal-accent"
          />
          Auto-trade on model signals
        </label>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Cash"
          value={`$${(summary?.cash ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
        />
        <StatCard
          label="Equity"
          value={`$${(summary?.equity ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
          sub="cash + open positions"
        />
        <StatCard
          label="Total P&L"
          value={`$${(summary?.total_pnl ?? 0).toFixed(2)}`}
          positive={(summary?.total_pnl ?? 0) >= 0}
        />
        <StatCard
          label="Unrealized"
          value={`$${(summary?.unrealized_pnl ?? 0).toFixed(2)}`}
          positive={(summary?.unrealized_pnl ?? 0) >= 0}
        />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded border border-terminal-border bg-terminal-bg p-4">
          <h3 className="mb-3 text-xs uppercase text-terminal-muted">
            Place a trade
          </h3>
          <div className="mb-3 flex flex-wrap gap-2">
            {watchlist.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setSelectedSymbol(sym)}
                className={`rounded px-2 py-1 text-xs ${
                  selectedSymbol === sym
                    ? "bg-terminal-accent text-terminal-bg"
                    : "border border-terminal-border"
                }`}
              >
                {sym}
              </button>
            ))}
          </div>
          <p className="mb-3 text-sm">
            {selectedSymbol}{" "}
            <span className="text-terminal-muted">
              @ ${mark?.toFixed(2) ?? "—"}
            </span>
            {pos && pos.qty !== 0 && (
              <span className="ml-2 text-terminal-accent">
                Position: {pos.qty > 0 ? "+" : ""}
                {pos.qty} (unrealized ${unrealizedSym.toFixed(2)})
              </span>
            )}
          </p>
          <label className="mb-3 block text-xs text-terminal-muted">
            Shares per trade: {tradeQty}
            <input
              type="range"
              min={1}
              max={50}
              value={tradeQty}
              onChange={(e) => setTradeQty(Number(e.target.value))}
              onMouseUp={() => saveSettings({ trade_qty: tradeQty })}
              onTouchEnd={() => saveSettings({ trade_qty: tradeQty })}
              className="mt-1 w-full accent-terminal-accent"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => placeTrade(1)}
              className="flex-1 rounded bg-emerald-800/60 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-700/60 disabled:opacity-50"
            >
              Buy {tradeQty}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => placeTrade(-1)}
              className="flex-1 rounded bg-red-900/50 py-2 text-sm font-semibold text-red-300 hover:bg-red-800/50 disabled:opacity-50"
            >
              Sell {tradeQty}
            </button>
          </div>
        </div>

        <div className="space-y-3 rounded border border-terminal-border bg-terminal-bg p-4">
          <h3 className="text-xs uppercase text-terminal-muted">
            Simulator knobs
          </h3>
          {config && (
            <>
              <Slider
                label={`Cooldown: ${config.trade_cooldown_sec}s (auto only)`}
                min={5}
                max={120}
                step={5}
                value={config.trade_cooldown_sec}
                onChange={(v) => setConfig({ ...config, trade_cooldown_sec: v })}
                onCommit={(v) => saveSettings({ trade_cooldown_sec: v })}
                disabled={busy}
              />
              <Slider
                label={`Slippage: ${config.slippage_bps} bps`}
                min={0}
                max={20}
                step={1}
                value={config.slippage_bps}
                onChange={(v) => setConfig({ ...config, slippage_bps: v })}
                onCommit={(v) => saveSettings({ slippage_bps: v })}
                disabled={busy}
              />
              <Slider
                label={`Max position: ${config.max_position_qty ?? 100} shares`}
                min={10}
                max={200}
                step={10}
                value={config.max_position_qty ?? 100}
                onChange={(v) =>
                  setConfig({ ...config, max_position_qty: v })
                }
                onCommit={(v) => saveSettings({ max_position_qty: v })}
                disabled={busy}
              />
            </>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={resetAccount}
            className="w-full rounded border border-terminal-danger/50 py-2 text-xs text-terminal-danger hover:bg-terminal-danger/10"
          >
            Reset account (${(config?.starting_cash ?? 100000).toLocaleString()})
          </button>
        </div>
      </div>

      <div className="mb-4">
        <h3 className="mb-2 text-xs uppercase text-terminal-muted">
          Open positions
        </h3>
        <div className="space-y-1 text-sm">
          {portfolio &&
          Object.entries(portfolio.positions).filter(([, p]) => p.qty !== 0)
            .length === 0 ? (
            <span className="text-terminal-muted">No open positions</span>
          ) : (
            portfolio &&
            Object.entries(portfolio.positions)
              .filter(([, p]) => p.qty !== 0)
              .map(([sym, p]) => (
                <div key={sym} className="flex justify-between">
                  <span>{sym}</span>
                  <span>
                    {p.qty > 0 ? "Long" : "Short"} {Math.abs(p.qty)} @ $
                    {p.avg_cost.toFixed(2)}
                    {summary?.marks?.[sym] != null && (
                      <span className="text-terminal-muted">
                        {" "}
                        (now ${summary.marks[sym].toFixed(2)})
                      </span>
                    )}
                  </span>
                </div>
              ))
          )}
        </div>
      </div>

      <h3 className="mb-2 text-xs uppercase text-terminal-muted">Recent fills</h3>
      <div className="max-h-40 overflow-y-auto text-xs">
        {recentFills.length === 0 && (
          <p className="text-terminal-muted">No fills yet — try a manual trade.</p>
        )}
        {recentFills.map((f, i) => (
          <div
            key={i}
            className="flex justify-between border-b border-terminal-border/30 py-1"
          >
            <span>
              <span
                className={
                  f.source === "manual"
                    ? "text-terminal-accent"
                    : "text-terminal-muted"
                }
              >
                {(f.source as string) === "manual" ? "YOU" : "AUTO"}
              </span>{" "}
              {(f.side as number) > 0 ? "BUY" : "SELL"} {f.symbol as string} x
              {f.qty as number}
            </span>
            <span>
              @ ${(f.fill_price as number).toFixed(2)} | $
              {(f.realized_pnl as number).toFixed(2)}
            </span>
          </div>
        ))}
      </div>

      {message && (
        <p className="mt-3 text-xs text-terminal-muted">{message}</p>
      )}
    </section>
  );
}

function StatCard({
  label,
  value,
  sub,
  positive,
}: {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean;
}) {
  return (
    <div className="rounded border border-terminal-border bg-terminal-bg p-3">
      <div className="text-xs text-terminal-muted">{label}</div>
      <div
        className={`mt-1 text-xl font-bold ${
          positive === undefined
            ? ""
            : positive
              ? "text-terminal-accent"
              : "text-terminal-danger"
        }`}
      >
        {value}
      </div>
      {sub && <div className="text-xs text-terminal-muted">{sub}</div>}
    </div>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  onChange,
  onCommit,
  disabled,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block text-xs text-terminal-muted">
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onMouseUp={() => onCommit(value)}
        onTouchEnd={() => onCommit(value)}
        className="mt-1 w-full accent-terminal-accent"
      />
    </label>
  );
}
