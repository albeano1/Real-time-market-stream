import { useCallback, useEffect, useRef, useState } from "react";
import type { DataSourceInfo, PipelineMetrics, StreamMessage, SymbolState } from "../types";

function apiBase(): string {
  const env = import.meta.env.VITE_API_URL;
  if (env) return env.replace(/\/$/, "");
  const { protocol, hostname } = window.location;
  const host = hostname === "localhost" ? "localhost:4000" : `${hostname}:4000`;
  return `${protocol}//${host}`;
}

function wsUrl(): string {
  const env = import.meta.env.VITE_WS_URL;
  if (env) return env;
  const base = apiBase();
  return base.replace(/^http/, "ws") + "/ws";
}

const initialMetrics: PipelineMetrics = {
  ticks: 0,
  features: 0,
  signals: 0,
  executions: 0,
};

function applyStateKey(
  symbols: Record<string, SymbolState>,
  key: string,
  value: Record<string, unknown>
): Record<string, SymbolState> {
  const next = { ...symbols };
  if (key.startsWith("tick:")) {
    const sym = key.slice(5);
    next[sym] = {
      ...next[sym],
      tick: {
        price: value.price as number,
        timestamp: value.timestamp as string,
        source: value.source as string,
      },
    };
  } else if (key.startsWith("features:")) {
    const sym = key.slice(9);
    next[sym] = {
      ...next[sym],
      features: {
        features: value.features as Record<string, number>,
        timestamp: value.timestamp as string,
      },
    };
  } else if (key.startsWith("signal:")) {
    const sym = key.slice(7);
    next[sym] = {
      ...next[sym],
      signal: {
        side: value.side as number,
        confidence: value.confidence as number,
        model_version: value.model_version as string,
      },
    };
  } else if (key.startsWith("position:")) {
    const sym = key.slice(9);
    next[sym] = {
      ...next[sym],
      position: {
        position_qty: value.position_qty as number,
        entry_price: value.entry_price as number | undefined,
      },
    };
  }
  return next;
}

export function useMarketStream(watchlist?: string[], simRefresh = 0) {
  const [connected, setConnected] = useState(false);
  const [stale, setStale] = useState(true);
  const [dataSource, setDataSource] = useState<DataSourceInfo | null>(null);
  const [metrics, setMetrics] = useState<PipelineMetrics>(initialMetrics);
  const [symbols, setSymbols] = useState<Record<string, SymbolState>>({});
  const [recentFills, setRecentFills] = useState<Record<string, unknown>[]>([]);
  const [priceHistory, setPriceHistory] = useState<Record<string, number[]>>({});

  const lastMsg = useRef(Date.now());
  const wsRef = useRef<WebSocket | null>(null);

  const handleMessage = useCallback((msg: StreamMessage) => {
    lastMsg.current = Date.now();
    setStale(false);

    if (msg.type === "connected") return;

    const p = msg.payload as Record<string, unknown>;
    const symbol = p.symbol as string | undefined;

    setMetrics((m) => {
      const next = { ...m };
      if (msg.type === "tick") next.ticks++;
      if (msg.type === "feature") next.features++;
      if (msg.type === "signal") next.signals++;
      if (msg.type === "execution") next.executions++;
      return next;
    });

    if (msg.type === "tick" && symbol) {
      setSymbols((s) => ({
        ...s,
        [symbol]: {
          ...s[symbol],
          tick: {
            price: p.price as number,
            timestamp: p.timestamp as string,
            source: p.source as string,
          },
        },
      }));
      setPriceHistory((h) => {
        const arr = [...(h[symbol] || []), p.price as number].slice(-60);
        return { ...h, [symbol]: arr };
      });
    }

    if (msg.type === "feature" && symbol) {
      setSymbols((s) => ({
        ...s,
        [symbol]: {
          ...s[symbol],
          features: {
            features: p.features as Record<string, number>,
            timestamp: p.timestamp as string,
          },
        },
      }));
    }

    if (msg.type === "signal" && symbol) {
      setSymbols((s) => ({
        ...s,
        [symbol]: {
          ...s[symbol],
          signal: {
            side: p.side as number,
            confidence: p.confidence as number,
            model_version: p.model_version as string,
          },
        },
      }));
    }

    if (msg.type === "execution") {
      setRecentFills((f) => [p, ...f].slice(0, 30));
      if (symbol) {
        setSymbols((s) => ({
          ...s,
          [symbol]: {
            ...s[symbol],
            position: {
              position_qty: p.position_qty as number,
              entry_price: p.fill_price as number,
            },
          },
        }));
      }
    }
  }, []);

  const refreshSource = useCallback(() => {
    fetch(`${apiBase()}/source`)
      .then((r) => r.json())
      .then((data: { data_source?: DataSourceInfo }) => {
        if (data.data_source) setDataSource(data.data_source);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshSource();
    const id = setInterval(refreshSource, 5000);
    return () => clearInterval(id);
  }, [refreshSource]);

  useEffect(() => {
    fetch(`${apiBase()}/state`)
      .then((r) => r.json())
      .then((data: {
        state?: Record<string, Record<string, unknown>>;
        data_source?: DataSourceInfo;
      }) => {
        if (data.data_source) setDataSource(data.data_source);
        const state = data.state || {};
        let syms: Record<string, SymbolState> = {};
        for (const [key, value] of Object.entries(state)) {
          if (key === "pnl:total" || key.startsWith("portfolio")) continue;
          syms = applyStateKey(syms, key, value);
        }
        setSymbols(syms);
        const hist: Record<string, number[]> = {};
        for (const [sym, s] of Object.entries(syms)) {
          if (s.tick?.price) hist[sym] = [s.tick.price];
        }
        setPriceHistory(hist);
        if (Object.keys(syms).length > 0) {
          lastMsg.current = Date.now();
          setStale(false);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const connect = () => {
      const ws = new WebSocket(wsUrl());
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        reconnectTimer = setTimeout(connect, 3000);
      };
      ws.onmessage = (ev) => {
        try {
          handleMessage(JSON.parse(ev.data) as StreamMessage);
        } catch (_) {}
      };
    };

    connect();
    const staleCheck = setInterval(() => {
      setStale(Date.now() - lastMsg.current > 15000);
    }, 2000);

    return () => {
      clearTimeout(reconnectTimer);
      clearInterval(staleCheck);
      wsRef.current?.close();
    };
  }, [handleMessage]);

  const filterSymbols = useCallback(
    (data: Record<string, SymbolState>) => {
      if (!watchlist?.length) return data;
      const allow = new Set(watchlist);
      return Object.fromEntries(
        Object.entries(data).filter(([sym]) => allow.has(sym))
      );
    },
    [watchlist]
  );

  return {
    connected,
    stale,
    dataSource,
    metrics,
    symbols,
    recentFills,
    priceHistory,
    filterSymbols,
  };
}
