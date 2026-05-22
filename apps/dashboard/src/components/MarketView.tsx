interface Props {
  symbols: Record<string, { tick?: { price: number; source: string }; features?: unknown }>;
  priceHistory: Record<string, number[]>;
}

function Sparkline({ data }: { data: number[] }) {
  if (data.length < 2) return <div className="h-12 text-xs text-terminal-muted">warming up...</div>;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const w = 120;
  const h = 40;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((v - min) / range) * h;
      return `${x},${y}`;
    })
    .join(" ");
  return (
    <svg width={w} height={h} className="text-terminal-accent">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        points={points}
      />
    </svg>
  );
}

export function MarketView({ symbols, priceHistory }: Props) {
  const entries = Object.entries(symbols);
  return (
    <section className="rounded-lg border border-terminal-border bg-terminal-panel p-5">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-terminal-accent">
        Market
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {entries.length === 0 && (
          <p className="text-sm text-terminal-muted">Waiting for ticks...</p>
        )}
        {entries.map(([sym, state]) => (
          <div
            key={sym}
            className="rounded border border-terminal-border bg-terminal-bg p-4"
          >
            <div className="flex items-baseline justify-between">
              <span className="text-lg font-bold">{sym}</span>
              <span className="text-xs text-terminal-muted">
                {state.tick?.source || "—"}
              </span>
            </div>
            <div className="mt-1 text-2xl font-semibold">
              {state.tick?.price != null
                ? `$${state.tick.price.toFixed(2)}`
                : "—"}
            </div>
            <div className="mt-3">
              <Sparkline data={priceHistory[sym] || []} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
