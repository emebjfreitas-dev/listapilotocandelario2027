export interface SyncStepMetric {
  step: string;
  durationMs: number;
  meta?: Record<string, unknown>;
}

export function isSyncProfilerEnabled(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem('emeb_sync_profile') === '1';
  } catch {
    return false;
  }
}

export class SyncProfiler {
  private readonly label: string;
  private readonly startAll: number;
  private readonly metrics: SyncStepMetric[] = [];
  private readonly enabled: boolean;

  constructor(label: string, enabled = isSyncProfilerEnabled()) {
    this.label = label;
    this.enabled = enabled;
    this.startAll = performance.now();
  }

  async measure<T>(
    step: string,
    fn: () => Promise<T> | T,
    meta?: Record<string, unknown>
  ): Promise<T> {
    if (!this.enabled) {
      return await fn();
    }
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      const durationMs = Number((performance.now() - t0).toFixed(1));
      this.metrics.push({ step, durationMs, meta });
    }
  }

  finish(extraMeta?: Record<string, unknown>): SyncStepMetric[] {
    if (!this.enabled) {
      return [];
    }
    const totalMs = Number((performance.now() - this.startAll).toFixed(1));
    const summary: SyncStepMetric[] = [
      ...this.metrics,
      { step: 'TOTAL', durationMs: totalMs, meta: extraMeta },
    ];

    if (typeof console !== 'undefined') {
      console.groupCollapsed(`[SyncProfiler] ${this.label} — ${totalMs} ms`);
      console.table(
        summary.map((m) => ({
          etapa: m.step,
          ms: m.durationMs,
          detalhes: m.meta ? JSON.stringify(m.meta) : '',
        }))
      );
      console.groupEnd();
    }

    return summary;
  }
}
