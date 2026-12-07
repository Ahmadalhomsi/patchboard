import { describe, expect, it } from "vitest";
import { allChecksPassed, computeHealth, summarizeAlerts, summarizeCheckRuns } from "@/lib/github/health";
import type { AlertsSummary, CiSummary } from "@/lib/github/types";

const passing: CiSummary = { state: "passing", total: 2, failing: 0, pending: 0, failingNames: [] };
const noAlerts: AlertsSummary = { state: "ok", counts: { critical: 0, high: 0, medium: 0, low: 0 }, total: 0, productionUrgent: 0 };
const base = { alerts: noAlerts, ci: passing, openUpdates: 0, staleUpdates: 0, staleDays: 14 };

describe("summarizeAlerts", () => {
  it("counts severities and production-urgent alerts", () => {
    const s = summarizeAlerts([
      { severity: "critical", scope: "runtime" },
      { severity: "high", scope: "development" },
      { severity: "high", scope: "unknown" },
      { severity: "low", scope: "runtime" },
    ]);
    expect(s).toEqual({
      state: "ok",
      counts: { critical: 1, high: 2, medium: 0, low: 1 },
      total: 4,
      productionUrgent: 2,
    });
  });
});

describe("summarizeCheckRuns", () => {
  it("reports none, passing, pending and failing", () => {
    expect(summarizeCheckRuns([]).state).toBe("none");
    expect(summarizeCheckRuns([{ name: "a", status: "completed", conclusion: "success" }]).state).toBe("passing");
    expect(summarizeCheckRuns([{ name: "a", status: "in_progress", conclusion: null }]).state).toBe("pending");
    const failing = summarizeCheckRuns([
      { name: "build", status: "completed", conclusion: "failure" },
      { name: "lint", status: "in_progress", conclusion: null },
    ]);
    expect(failing).toMatchObject({ state: "failing", failing: 1, failingNames: ["build"] });
  });

  it("allChecksPassed needs at least one check and all successful", () => {
    expect(allChecksPassed([])).toBe(false);
    expect(allChecksPassed([{ name: "a", status: "completed", conclusion: "skipped" }, { name: "b", status: "completed", conclusion: "success" }])).toBe(true);
    expect(allChecksPassed([{ name: "a", status: "completed", conclusion: "cancelled" }])).toBe(false);
  });
});

describe("computeHealth", () => {
  it("is healthy with no alerts and passing CI", () => {
    expect(computeHealth(base)).toEqual({ level: "healthy", reason: "No open alerts, CI is passing", others: [] });
    expect(computeHealth({ ...base, openUpdates: 3 }).reason).toBe(
      "No open alerts, CI is passing · 3 updates ready to review",
    );
  });

  it("is red for critical/high alerts in production deps", () => {
    const h = computeHealth({
      ...base,
      alerts: { state: "ok", counts: { critical: 1, high: 0, medium: 2, low: 0 }, total: 3, productionUrgent: 1 },
    });
    expect(h.level).toBe("risk");
    expect(h.reason).toBe("1 critical or high alert in production dependencies");
    expect(h.others).toEqual(["2 lower-risk security alerts open"]);
  });

  it("is amber (not red) for dev-only high alerts", () => {
    const h = computeHealth({
      ...base,
      alerts: { state: "ok", counts: { critical: 0, high: 2, medium: 0, low: 0 }, total: 2, productionUrgent: 0 },
    });
    expect(h).toEqual({ level: "attention", reason: "2 lower-risk security alerts open", others: [] });
  });

  it("flags failing CI, disabled alerts, stale PRs and missing CI", () => {
    expect(computeHealth({ ...base, ci: { ...passing, state: "failing", failing: 1 } }).reason).toBe(
      "CI is failing on the default branch",
    );
    expect(computeHealth({ ...base, alerts: { state: "disabled" } }).reason).toBe("Dependabot alerts are turned off");
    expect(computeHealth({ ...base, openUpdates: 2, staleUpdates: 1 }).reason).toBe("1 update PR waiting over 14 days");
    expect(computeHealth({ ...base, ci: { ...passing, state: "none", total: 0 } }).level).toBe("attention");
  });

  it("is unknown (never green) when data is missing", () => {
    expect(computeHealth({ ...base, alerts: { state: "error", message: "x" } }).level).toBe("unknown");
    expect(computeHealth({ ...base, dataErrors: true }).level).toBe("unknown");
  });
});
