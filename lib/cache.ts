/**
 * Tiny in-memory TTL cache with request de-duplication: concurrent callers for
 * the same key share one in-flight promise. Keeps GitHub API usage low.
 */

type Entry<T> = { expires: number; value: Promise<T> };

const store = globalThis as unknown as { __patchboardCache?: Map<string, Entry<unknown>> };

function map(): Map<string, Entry<unknown>> {
  store.__patchboardCache ??= new Map();
  return store.__patchboardCache;
}

export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = map().get(key) as Entry<T> | undefined;
  if (hit && hit.expires > now) return hit.value;

  const value = load();
  map().set(key, { expires: now + ttlSeconds * 1000, value });
  try {
    return await value;
  } catch (err) {
    // Don't keep failures around.
    map().delete(key);
    throw err;
  }
}

export function invalidate(prefix: string): void {
  for (const key of map().keys()) {
    if (key.startsWith(prefix)) map().delete(key);
  }
}
