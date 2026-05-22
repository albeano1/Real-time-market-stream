interface Props {
  symbols: Record<
    string,
    {
      features?: { features: Record<string, number> };
      signal?: { side: number; confidence: number; model_version: string };
    }
  >;
}

function SideBadge({ side }: { side: number }) {
  if (side > 0)
    return (
      <span className="rounded bg-emerald-900/50 px-2 py-0.5 text-xs text-emerald-400">
        LONG
      </span>
    );
  if (side < 0)
    return (
      <span className="rounded bg-red-900/50 px-2 py-0.5 text-xs text-terminal-danger">
        SHORT
      </span>
    );
  return (
    <span className="rounded bg-terminal-border px-2 py-0.5 text-xs text-terminal-muted">
      FLAT
    </span>
  );
}

export function AlphaView({ symbols }: Props) {
  const entries = Object.entries(symbols).filter(
    ([, s]) => s.features || s.signal
  );

  return (
    <section className="rounded-lg border border-terminal-border bg-terminal-panel p-5">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-terminal-accent">
        Alpha
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-terminal-border text-terminal-muted">
              <th className="pb-2 pr-4">Symbol</th>
              <th className="pb-2 pr-4">Signal</th>
              <th className="pb-2 pr-4">Conf.</th>
              <th className="pb-2 pr-4">ret_1s</th>
              <th className="pb-2 pr-4">ret_5s</th>
              <th className="pb-2 pr-4">vol_30s</th>
              <th className="pb-2">vwap_dist</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 && (
              <tr>
                <td colSpan={7} className="py-4 text-terminal-muted">
                  Waiting for features...
                </td>
              </tr>
            )}
            {entries.map(([sym, state]) => {
              const f = state.features?.features;
              const sig = state.signal;
              return (
                <tr key={sym} className="border-b border-terminal-border/50">
                  <td className="py-2 pr-4 font-semibold">{sym}</td>
                  <td className="py-2 pr-4">
                    {sig ? <SideBadge side={sig.side} /> : "—"}
                  </td>
                  <td className="py-2 pr-4">
                    {sig ? (sig.confidence * 100).toFixed(1) + "%" : "—"}
                  </td>
                  <td className="py-2 pr-4">
                    {f ? (f.return_1s * 10000).toFixed(2) + " bps" : "—"}
                  </td>
                  <td className="py-2 pr-4">
                    {f ? (f.return_5s * 10000).toFixed(2) + " bps" : "—"}
                  </td>
                  <td className="py-2 pr-4">
                    {f ? f.vol_30s.toExponential(2) : "—"}
                  </td>
                  <td className="py-2">
                    {f ? (f.vwap_dist * 10000).toFixed(2) + " bps" : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
