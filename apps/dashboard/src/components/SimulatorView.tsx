interface Props {
  symbols: Record<string, { position?: { position_qty: number; entry_price?: number } }>;
  recentFills: Record<string, unknown>[];
  totalPnl: number;
}

export function SimulatorView({ symbols, recentFills, totalPnl }: Props) {
  const positions = Object.entries(symbols).filter(
    ([, s]) => s.position && s.position.position_qty !== 0
  );

  return (
    <section className="rounded-lg border border-terminal-border bg-terminal-panel p-5">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-terminal-warn">
        Execution Simulator
      </h2>
      <p className="mb-4 text-xs text-terminal-muted">
        Paper trading only — not connected to any broker.
      </p>

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded border border-terminal-border bg-terminal-bg p-4">
          <div className="text-xs text-terminal-muted">Cumulative realized PnL</div>
          <div
            className={`mt-1 text-3xl font-bold ${
              totalPnl >= 0 ? "text-terminal-accent" : "text-terminal-danger"
            }`}
          >
            ${totalPnl.toFixed(2)}
          </div>
        </div>
        <div className="rounded border border-terminal-border bg-terminal-bg p-4">
          <div className="text-xs text-terminal-muted">Open positions</div>
          <div className="mt-2 space-y-1 text-sm">
            {positions.length === 0 && (
              <span className="text-terminal-muted">No open positions</span>
            )}
            {positions.map(([sym, s]) => (
              <div key={sym} className="flex justify-between">
                <span>{sym}</span>
                <span>
                  {s.position!.position_qty > 0 ? "+" : ""}
                  {s.position!.position_qty} @ $
                  {s.position!.entry_price?.toFixed(2) ?? "—"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <h3 className="mb-2 text-xs uppercase text-terminal-muted">Recent fills</h3>
      <div className="max-h-48 overflow-y-auto text-xs">
        {recentFills.length === 0 && (
          <p className="text-terminal-muted">No fills yet</p>
        )}
        {recentFills.map((f, i) => (
          <div
            key={i}
            className="flex justify-between border-b border-terminal-border/30 py-1"
          >
            <span>
              {(f.side as number) > 0 ? "BUY" : "SELL"} {(f.symbol as string)}{" "}
              x{(f.qty as number)}
            </span>
            <span>
              @ ${(f.fill_price as number).toFixed(2)} | PnL $
              {(f.realized_pnl as number).toFixed(2)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
