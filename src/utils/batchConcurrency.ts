export interface BatchOptions {
  concurrency?: number;
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  onItemDone?: (index: number, total: number) => void;
}

export interface BatchSettledItem<R> {
  index: number;
  ok: boolean;
  value?: R;
  error?: unknown;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultShouldRetry(error: unknown): boolean {
  const err = error as { status?: number; code?: number | string; message?: string };
  const status = err?.status ?? (typeof err?.code === 'number' ? err.code : undefined);
  if (status === 429 || (typeof status === 'number' && status >= 500 && status < 600)) {
    return true;
  }
  const msg = String(err?.message ?? error ?? '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('500') ||
    msg.includes('network') ||
    msg.includes('fetch failed') ||
    msg.includes('timeout')
  );
}

export async function runWithRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: Pick<BatchOptions, 'retries' | 'baseDelayMs' | 'maxDelayMs' | 'shouldRetry'> = {}
): Promise<T> {
  const retries = Math.max(0, options.retries ?? 2);
  const baseDelayMs = Math.max(50, options.baseDelayMs ?? 300);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 4000);
  const shouldRetry = options.shouldRetry ?? defaultShouldRetry;

  let attempt = 0;
  while (true) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= retries || !shouldRetry(error, attempt)) {
        throw error;
      }
      const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const jitter = Math.floor(Math.random() * Math.min(200, expDelay * 0.25));
      await sleep(expDelay + jitter);
      attempt += 1;
    }
  }
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options: BatchOptions = {}
): Promise<R[]> {
  const total = items.length;
  if (total === 0) return [];

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, total));
  const results = new Array<R>(total);
  let nextIndex = 0;
  let completed = 0;

  async function runner(): Promise<void> {
    while (true) {
      const currentIndex = nextIndex++;
      if (currentIndex >= total) return;

      const value = await runWithRetry(
        () => worker(items[currentIndex], currentIndex),
        options
      );
      results[currentIndex] = value;
      completed += 1;
      options.onItemDone?.(completed, total);
    }
  }

  const workers = Array.from({ length: concurrency }, () => runner());
  await Promise.all(workers);
  return results;
}

export async function mapSettledWithConcurrency<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options: BatchOptions = {}
): Promise<BatchSettledItem<R>[]> {
  const total = items.length;
  if (total === 0) return [];

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, total));
  const results = new Array<BatchSettledItem<R>>(total);
  let nextIndex = 0;
  let completed = 0;

  async function runner(): Promise<void> {
    while (true) {
      const currentIndex = nextIndex++;
      if (currentIndex >= total) return;

      try {
        const value = await runWithRetry(
          () => worker(items[currentIndex], currentIndex),
          options
        );
        results[currentIndex] = { index: currentIndex, ok: true, value };
      } catch (error) {
        results[currentIndex] = { index: currentIndex, ok: false, error };
      } finally {
        completed += 1;
        options.onItemDone?.(completed, total);
      }
    }
  }

  const workers = Array.from({ length: concurrency }, () => runner());
  await Promise.all(workers);
  return results;
}
