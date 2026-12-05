interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const VALUE_CACHE = new Map<string, CacheEntry<unknown>>();
const INFLIGHT_CACHE = new Map<string, Promise<unknown>>();

export async function runWithCacheAndDedupe<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  options?: { forceRefresh?: boolean }
): Promise<T> {
  const now = Date.now();
  if (!options?.forceRefresh) {
    const cached = VALUE_CACHE.get(key) as CacheEntry<T> | undefined;
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
  } else {
    VALUE_CACHE.delete(key);
  }

  const inflight = INFLIGHT_CACHE.get(key) as Promise<T> | undefined;
  if (inflight) {
    return inflight;
  }

  const promise = fetcher()
    .then((result) => {
      if (ttlMs > 0) {
        VALUE_CACHE.set(key, { value: result, expiresAt: Date.now() + ttlMs });
      }
      return result;
    })
    .finally(() => {
      INFLIGHT_CACHE.delete(key);
    });

  INFLIGHT_CACHE.set(key, promise);
  return promise;
}

export function invalidateRequestCache(prefix?: string): void {
  if (!prefix) {
    VALUE_CACHE.clear();
    return;
  }
  for (const key of VALUE_CACHE.keys()) {
    if (key.startsWith(prefix)) {
      VALUE_CACHE.delete(key);
    }
  }
}
