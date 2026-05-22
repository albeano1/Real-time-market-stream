import { useState } from "react";
import { DataSourceBadge } from "./components/DataSourceBadge";
import { ControlPanel } from "./components/ControlPanel";
import { PipelineView } from "./components/PipelineView";
import { MarketView } from "./components/MarketView";
import { AlphaView } from "./components/AlphaView";
import { PaperTradingSimulator } from "./components/PaperTradingSimulator";
import { useMarketStream } from "./hooks/useMarketStream";
import type { PipelineConfig } from "./types";

export default function App() {
  const [config, setConfig] = useState<PipelineConfig | null>(null);
  const [simRefresh, setSimRefresh] = useState(0);
  const {
    connected,
    stale,
    dataSource,
    metrics,
    symbols,
    recentFills,
    priceHistory,
    filterSymbols,
  } = useMarketStream(config?.watchlist, simRefresh);

  return (
    <div className="min-h-screen p-4 md:p-6 lg:p-8">
      <header className="mb-8 border-b border-terminal-border pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
              Real-Time Streaming Alpha Pipeline
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-terminal-muted">
              Live ingestion → Kafka → feature engine → online inference →
              paper execution simulator
            </p>
          </div>
          <DataSourceBadge source={dataSource} />
        </div>
      </header>

      <main className="space-y-6">
        <ControlPanel onConfigChange={setConfig} />
        <PipelineView metrics={metrics} connected={connected} stale={stale} />
        <MarketView
          symbols={filterSymbols(symbols)}
          priceHistory={priceHistory}
        />
        <div className="grid gap-6 lg:grid-cols-2">
          <AlphaView symbols={filterSymbols(symbols)} />
          <PaperTradingSimulator
            watchlist={config?.watchlist ?? ["AAPL", "MSFT", "NVDA"]}
            recentFills={recentFills}
            onExecution={() => setSimRefresh((n) => n + 1)}
          />
        </div>
      </main>

      <footer className="mt-10 border-t border-terminal-border pt-4 text-center text-xs text-terminal-muted">
        For demonstration only. Not investment advice.
      </footer>
    </div>
  );
}
