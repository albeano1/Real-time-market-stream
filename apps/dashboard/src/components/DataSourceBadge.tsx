import type { DataSourceInfo } from "../types";

interface Props {
  source: DataSourceInfo | null;
}

export function DataSourceBadge({ source }: Props) {
  if (!source || source.mode === "unknown") {
    return (
      <span className="inline-flex items-center gap-2 rounded border border-terminal-border bg-terminal-panel px-3 py-1 text-xs text-terminal-muted">
        <span className="h-2 w-2 rounded-full bg-terminal-muted" />
        Feed unknown
      </span>
    );
  }

  const isLive = source.mode === "live";
  const isSynthetic = source.mode === "synthetic";
  const isConnected = source.connected;
  const isFallback = Boolean(
    source.detail?.toLowerCase().includes("fallback") ||
      source.detail?.toLowerCase().includes("unavailable")
  );

  return (
    <span
      className={`inline-flex max-w-xl flex-wrap items-center gap-2 rounded border px-3 py-1 text-xs font-medium ${
        isLive && isConnected
          ? "border-emerald-800/60 bg-emerald-950/40 text-emerald-400"
          : isSynthetic && isConnected
            ? "border-amber-800/60 bg-amber-950/40 text-amber-300"
            : "border-terminal-border bg-terminal-panel text-terminal-muted"
      }`}
      title={source.detail || source.label}
    >
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${
          isConnected ? "animate-pulse bg-terminal-accent" : "bg-terminal-danger"
        }`}
      />
      <span>
        {isLive && isConnected
          ? "Live"
          : isSynthetic && isConnected
            ? isFallback
              ? "Synthetic (auto fallback)"
              : "Synthetic"
            : isLive
              ? "Live (disconnected)"
              : "Synthetic"}
        {" — "}
        {source.label}
      </span>
      {source.detail && isConnected && isFallback && (
        <span className="font-normal opacity-80">({source.detail.slice(0, 80)}…)</span>
      )}
      {!isConnected && source.detail && (
        <span className="font-normal opacity-80">— {source.detail.slice(0, 100)}</span>
      )}
    </span>
  );
}
