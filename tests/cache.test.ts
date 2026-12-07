import { afterEach, describe, expect, it, vi } from "vitest";
import { cached, invalidate } from "@/lib/cache";

afterEach(() => {
  invalidate("");
  vi.useRealTimers();
});

describe("cached", () => {
  it("shares one load between concurrent callers and reuses it within the TTL", async () => {
    const load = vi.fn(async () => "v1");
    const [a, b] = await Promise.all([cached("k", 60, load), cached("k", 60, load)]);
    expect([a, b]).toEqual(["v1", "v1"]);
    expect(await cached("k", 60, load)).toBe("v1");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("without a stale window, waits for fresh data after the TTL", async () => {
    vi.useFakeTimers();
    let n = 0;
    const load = async () => `v${++n}`;
    expect(await cached("k", 60, load)).toBe("v1");
    vi.advanceTimersByTime(61_000);
    expect(await cached("k", 60, load)).toBe("v2");
  });

  it("serves stale data instantly and refreshes once in the background", async () => {
    vi.useFakeTimers();
    let n = 0;
    const load = vi.fn(async () => `v${++n}`);
    expect(await cached("k", 60, load, { staleSeconds: 3600 })).toBe("v1");
    vi.advanceTimersByTime(61_000);
    // Expired: both callers get the old value, only one refresh starts.
    const both = await Promise.all([
      cached("k", 60, load, { staleSeconds: 3600 }),
      cached("k", 60, load, { staleSeconds: 3600 }),
    ]);
    expect(both).toEqual(["v1", "v1"]);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.runAllTimersAsync();
    expect(await cached("k", 60, load, { staleSeconds: 3600 })).toBe("v2");
  });

  it("keeps serving stale data when the background refresh fails", async () => {
    vi.useFakeTimers();
    let fail = false;
    const load = vi.fn(async () => {
      if (fail) throw new Error("GitHub down");
      return "ok";
    });
    await cached("k", 60, load, { staleSeconds: 3600 });
    vi.advanceTimersByTime(61_000);
    fail = true;
    expect(await cached("k", 60, load, { staleSeconds: 3600 })).toBe("ok");
    await vi.runAllTimersAsync();
    expect(await cached("k", 60, load, { staleSeconds: 3600 })).toBe("ok");
  });

  it("waits for fresh data once the stale window has passed, and after invalidate", async () => {
    vi.useFakeTimers();
    let n = 0;
    const load = async () => `v${++n}`;
    await cached("k", 60, load, { staleSeconds: 120 });
    vi.advanceTimersByTime(200_000);
    expect(await cached("k", 60, load, { staleSeconds: 120 })).toBe("v2");
    invalidate("k");
    expect(await cached("k", 60, load, { staleSeconds: 120 })).toBe("v3");
  });
});
