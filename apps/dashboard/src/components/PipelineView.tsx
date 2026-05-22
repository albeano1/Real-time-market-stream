import type { PipelineMetrics } from "../types";

const STAGES = [
  { id: "ingestion", label: "Ingestion", key: "ticks" as const, desc: "Ticks in" },
  { id: "features", label: "Features", key: "features" as const, desc: "Rolling windows" },
  { id: "inference", label: "Inference", key: "signals" as const, desc: "Online model" },
  { id: "execution", label: "Simulator", key: "executions" as const, desc: "Paper fills" },
];

interface Props {
  metrics: PipelineMetrics;
  connected: boolean;
  stale: boolean;
}

export function PipelineView({ metrics, connected, stale }: Props) {
  return (
    <section className="rounded-lg border border-terminal-border bg-terminal-panel p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-terminal-accent">
          Pipeline
        </h2>
        <span
          className={`text-xs ${connected && !stale ? "text-terminal-accent" : "text-terminal-danger"}`}
        >
          {connected && !stale ? "LIVE" : connected ? "STALE" : "DISCONNECTED"}
        </span>
      </div>
      <div className="flex items-stretch gap-2">
        {STAGES.map((stage, i) => (
          <div key={stage.id} className="flex flex-1 items-center gap-2">
            <div className="flex-1 rounded border border-terminal-border bg-terminal-bg p-4 transition-shadow hover:shadow-[0_0_12px_rgba(0,212,170,0.15)]">
              <div className="text-xs text-terminal-muted">{stage.desc}</div>
              <div className="mt-1 font-semibold">{stage.label}</div>
              <div className="mt-2 text-2xl font-bold text-terminal-accent">
                {metrics[stage.key].toLocaleString()}
              </div>
              <div className="text-xs text-terminal-muted">events</div>
            </div>
            {i < STAGES.length - 1 && (
              <span className="text-terminal-muted">→</span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
