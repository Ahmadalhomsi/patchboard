import { describe, expect, it } from "vitest";
import { buildCsp, createNonce } from "@/lib/csp";
import { toFriendlyError } from "@/lib/github/errors";
import { redact } from "@/lib/log";
import { RateLimiter } from "@/lib/rate-limit";
import { mergeInputSchema, repoRefSchema } from "@/lib/validation";

describe("RateLimiter", () => {
  it("allows up to the limit per window, then blocks with a retry time", () => {
    let now = 0;
    const rl = new RateLimiter(3, 60_000, () => now);
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("a").ok).toBe(true);
    const blocked = rl.check("a");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterSeconds).toBe(60);
    expect(rl.check("b").ok).toBe(true);
    now = 60_001;
    expect(rl.check("a").ok).toBe(true);
  });
});

describe("CSP", () => {
  it("uses the nonce, forbids framing and has no unsafe-eval in production", () => {
    const csp = buildCsp("abc", false);
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(buildCsp("abc", true)).toContain("unsafe-eval");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(buildCsp("abc", false, false)).not.toContain("upgrade-insecure-requests");
  });

  it("creates unique nonces", () => {
    expect(createNonce()).not.toBe(createNonce());
  });
});

describe("redact", () => {
  it("removes tokens, keys and database passwords", () => {
    expect(redact("token ghs_abcdefghijklmnopqrstuvwxyz123456 used")).toBe("token [redacted] used");
    expect(redact("Authorization: Bearer 12|abcDEF.ghi")).toBe("Authorization: [redacted]");
    expect(redact("postgresql://user:s3cret@db:5432/x")).toBe("postgresql://user:[redacted]@db:5432/x");
    expect(redact("-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----")).toBe("[redacted]");
  });
});

describe("toFriendlyError", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  it("explains rate limits with the reset time", () => {
    const e = toFriendlyError(
      { status: 403, message: "API rate limit exceeded", response: { headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(now.getTime() / 1000 + 600) } } },
      now,
    );
    expect(e.kind).toBe("rate-limit");
    expect(e.message).toContain("about 10 minutes");
  });

  it("recognises disabled Dependabot alerts, missing permissions and auth errors", () => {
    expect(toFriendlyError({ status: 403, message: "Dependabot alerts are disabled for this repository." }).kind).toBe("alerts-disabled");
    expect(toFriendlyError({ status: 403, message: "Resource not accessible by integration" }).kind).toBe("permission");
    expect(toFriendlyError({ status: 401, message: "Bad credentials" }).kind).toBe("auth");
    expect(toFriendlyError({ status: 502 }).kind).toBe("github-down");
    expect(toFriendlyError(new Error("fetch failed")).kind).toBe("network");
  });
});

describe("input validation", () => {
  it("accepts valid repo refs and rejects path tricks", () => {
    expect(repoRefSchema.safeParse({ owner: "octo-org", repo: "my.repo_1" }).success).toBe(true);
    expect(repoRefSchema.safeParse({ owner: "../etc", repo: "x" }).success).toBe(false);
    expect(repoRefSchema.safeParse({ owner: "a", repo: ".." }).success).toBe(false);
    expect(repoRefSchema.safeParse({ owner: "a", repo: "b/c" }).success).toBe(false);
  });

  it("requires a full head SHA for merges", () => {
    const ok = { owner: "a", repo: "b", number: 1, headSha: "a".repeat(40) };
    expect(mergeInputSchema.safeParse(ok).success).toBe(true);
    expect(mergeInputSchema.safeParse({ ...ok, headSha: "abc" }).success).toBe(false);
    expect(mergeInputSchema.safeParse({ ...ok, number: -1 }).success).toBe(false);
  });
});
