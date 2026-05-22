import { useCallback, useEffect, useState } from "react";
import type { FeedMode, PipelineConfig } from "../types";

function apiBase(): string {
  const env = import.meta.env.VITE_API_URL;
  if (env) return env.replace(/\/$/, "");
  const { protocol, hostname } = window.location;
  const host = hostname === "localhost" ? "localhost:4000" : `${hostname}:4000`;
  return `${protocol}//${host}`;
}

interface Props {
  onConfigChange?: (cfg: PipelineConfig) => void;
}

const DEFAULT_SYMBOLS = ["AAPL", "MSFT", "NVDA", "GOOG", "AMZN"];

export function ControlPanel({ onConfigChange }: Props) {
  const [config, setConfig] = useState<PipelineConfig | null>(null);
  const [newSymbol, setNewSymbol] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${apiBase()}/config`);
      const cfg = (await r.json()) as PipelineConfig;
      setConfig(cfg);
      onConfigChange?.(cfg);
    } catch (_) {}
  }, [onConfigChange]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (patch: Partial<PipelineConfig>) => {
    if (!config) return;
    setSaving(true);
    setMessage("");
    try {
      const r = await fetch(`${apiBase()}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...config, ...patch }),
      });
      const data = await r.json();
      const cfg = data.config as PipelineConfig;
      setConfig(cfg);
      onConfigChange?.(cfg);
      setMessage("Saved — ingestion picks this up within a few seconds.");
    } catch {
      setMessage("Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const toggleSymbol = (sym: string) => {
    if (!config) return;
    const set = new Set(config.watchlist);
    if (set.has(sym)) set.delete(sym);
    else set.add(sym);
    save({ watchlist: [...set] });
  };

  const addSymbol = () => {
    const sym = newSymbol.trim().toUpperCase();
    if (!sym || !config) return;
    if (!config.watchlist.includes(sym)) {
      save({ watchlist: [...config.watchlist, sym] });
    }
    setNewSymbol("");
  };

  if (!config) {
    return (
      <section className="rounded-lg border border-terminal-border bg-terminal-panel p-5 text-sm text-terminal-muted">
        Loading controls…
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-terminal-border bg-terminal-panel p-5">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-terminal-accent">
        Controls
      </h2>

      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <label className="mb-2 block text-xs text-terminal-muted">Data feed</label>
          <div className="flex flex-wrap gap-2">
            {(["auto", "live", "synthetic"] as FeedMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                disabled={saving}
                onClick={() => save({ feed_mode: mode })}
                className={`rounded px-3 py-1.5 text-xs font-medium transition ${
                  config.feed_mode === mode
                    ? "bg-terminal-accent text-terminal-bg"
                    : "border border-terminal-border bg-terminal-bg text-gray-300 hover:border-terminal-accent"
                }`}
              >
                {mode === "auto" ? "Auto" : mode === "live" ? "Live" : "Synthetic"}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-terminal-muted">
            Auto tries Polygon first; falls back to synthetic if WS is unavailable.
          </p>
        </div>

        <div>
          <label className="mb-2 block text-xs text-terminal-muted">Watchlist</label>
          <div className="flex flex-wrap gap-2">
            {DEFAULT_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                disabled={saving}
                onClick={() => toggleSymbol(sym)}
                className={`rounded px-2 py-1 text-xs ${
                  config.watchlist.includes(sym)
                    ? "bg-terminal-accent/20 text-terminal-accent ring-1 ring-terminal-accent"
                    : "border border-terminal-border text-terminal-muted"
                }`}
              >
                {sym}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && addSymbol()}
              placeholder="Add symbol"
              className="flex-1 rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs"
            />
            <button
              type="button"
              onClick={addSymbol}
              disabled={saving}
              className="rounded border border-terminal-border px-3 py-1 text-xs hover:border-terminal-accent"
            >
              Add
            </button>
          </div>
        </div>
      </div>

      {message && (
        <p className="mt-4 text-xs text-terminal-muted">{message}</p>
      )}
    </section>
  );
}
