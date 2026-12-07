/**
 * Small in-memory sliding-window rate limiter.
 *
 * Patchboard is designed to run as a single container, so process memory is
 * enough. If you run several replicas, each one keeps its own counters.
 */

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSeconds: number };

export class RateLimiter {
  private hits = new Map<string, number[]>();
  private lastSweep = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  check(key: string): RateLimitResult {
    const now = this.now();
    this.sweep(now);
    const windowStart = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > windowStart);

    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? now;
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)),
      };
    }

    recent.push(now);
    this.hits.set(key, recent);
    return { ok: true, remaining: this.limit - recent.length };
  }

  /** Drop stale keys now and then so memory stays bounded. */
  private sweep(now: number) {
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    const windowStart = now - this.windowMs;
    for (const [key, times] of this.hits) {
      if (!times.some((t) => t > windowStart)) this.hits.delete(key);
    }
  }
}

function readLimit(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

// Shared across module instances (proxy and app bundles) through globalThis.
const store = globalThis as unknown as {
  __patchboardLimiters?: Record<string, RateLimiter>;
};

function limiter(name: string, limit: number): RateLimiter {
  store.__patchboardLimiters ??= {};
  store.__patchboardLimiters[name] ??= new RateLimiter(limit, 60_000);
  return store.__patchboardLimiters[name];
}

/** Sign-in and OAuth callback requests, keyed by client IP. */
export function authLimiter(): RateLimiter {
  return limiter("auth", readLimit("AUTH_RATE_LIMIT_PER_MINUTE", 20));
}

/** Write actions (merge, onboard), keyed by user email. */
export function writeLimiter(): RateLimiter {
  return limiter("write", readLimit("WRITE_RATE_LIMIT_PER_MINUTE", 10));
}

/** Cheap read actions such as "refresh", keyed by user email. */
export function readLimiter(): RateLimiter {
  return limiter("read", readLimit("READ_RATE_LIMIT_PER_MINUTE", 30));
}
