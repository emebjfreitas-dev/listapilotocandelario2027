type CacheEntry<T> = {
  hasValue: boolean;
  value: T;
};

const memoryCache = new Map<string, CacheEntry<unknown>>();

export function readCachedJsonStorage<T>(key: string, fallback: T): T {
  const existing = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (existing && existing.hasValue) {
    return existing.value;
  }

  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return fallback;
    }
    const raw = window.localStorage.getItem(key);
    if (raw === null) {
      memoryCache.set(key, { hasValue: true, value: fallback });
      return fallback;
    }
    const parsed = JSON.parse(raw) as T;
    memoryCache.set(key, { hasValue: true, value: parsed });
    return parsed;
  } catch {
    memoryCache.set(key, { hasValue: true, value: fallback });
    return fallback;
  }
}

export function writeCachedJsonStorage<T>(key: string, value: T): void {
  const prev = memoryCache.get(key) as CacheEntry<T> | undefined;
  const serialized = JSON.stringify(value);

  if (prev && prev.hasValue && JSON.stringify(prev.value) === serialized) {
    return;
  }

  memoryCache.set(key, { hasValue: true, value });

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, serialized);
    }
  } catch {
    // Mantém o estado em memória mesmo se localStorage falhar
  }
}

export function removeCachedStorage(key: string): void {
  memoryCache.delete(key);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignora falhas de acesso ao storage
  }
}

export function invalidateStorageCache(key?: string): void {
  if (key) {
    memoryCache.delete(key);
    return;
  }
  memoryCache.clear();
}
