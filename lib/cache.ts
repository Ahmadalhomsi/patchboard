/**
 * Tiny in-memory TTL cache with request de-duplication: concurrent callers for
 * the same key share one in-flight promise. Keeps GitHub API usage low.
 *
 * With `staleSeconds`, an expired value is still returned right away for that
 * long while a single background refresh fetches a new one
 * (stale-while-revalidate), so pages don't wait on GitHub after the first load.
 */

type Entry<T> = { expires: number; staleUntil: number; value: Promise<T>; refreshing: boolean };

const store = globalThis as unknown as { __patchboardCache?: Map<string, Entry<unknown>> };

function map(): Map<string, Entry<unknown>> {
  store.__patchboardCache ??= new Map();
  return store.__patchboardCache;
}

function entry<T>(ttlSeconds: number, staleSeconds: number, value: Promise<T>): Entry<T> {
  const now = Date.now();
  return {
    expires: now + ttlSeconds * 1000,
    staleUntil: now + (ttlSeconds + staleSeconds) * 1000,
    value,
    refreshing: false,
  };
}

export async function cached<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
  opts: { staleSeconds?: number } = {},
): Promise<T> {
  const staleSeconds = opts.staleSeconds ?? 0;
  const now = Date.now();
  const hit = map().get(key) as Entry<T> | undefined;
  if (hit && hit.expires > now) return hit.value;

  if (hit && hit.staleUntil > now) {
    if (!hit.refreshing) {
      hit.refreshing = true;
      const next = load();
      next.then(
        () => {
          // Only replace the entry we refreshed (not one created by invalidate + reload).
          if (map().get(key) === hit) map().set(key, entry(ttlSeconds, staleSeconds, next));
        },
        () => {
          // Keep serving the stale value; try again on the next request.
          hit.refreshing = false;
        },
      );
    }
    return hit.value;
  }

  const value = load();
  map().set(key, entry(ttlSeconds, staleSeconds, value));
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
