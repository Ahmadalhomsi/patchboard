import type { AlertCounts, AlertsSummary, CiSummary, Health, HealthLevel, SecurityAlert, Severity, UpdatePr } from "./types";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function emptyCounts(): AlertCounts {
  return { critical: 0, high: 0, medium: 0, low: 0 };
}

export function normalizeSeverity(raw: string | null | undefined): Severity {
  const s = (raw ?? "").toLowerCase();
  if (s === "critical" || s === "high" || s === "low") return s;
  return "medium"; // "medium", "moderate" and anything unexpected
}

export function summarizeAlerts(alerts: Pick<SecurityAlert, "severity" | "scope">[]): AlertsSummary {
  const counts = emptyCounts();
  let productionUrgent = 0;
  for (const a of alerts) {
    counts[a.severity] += 1;
    if ((a.severity === "critical" || a.severity === "high") && a.scope !== "development") {
      productionUrgent += 1;
    }
  }
  return { state: "ok", counts, total: alerts.length, productionUrgent };
}

type CheckRunLike = { name: string; status: string; conclusion: string | null };

const FAILED = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure"]);

export function summarizeCheckRuns(runs: CheckRunLike[]): CiSummary {
  if (runs.length === 0) return { state: "none", total: 0, failing: 0, pending: 0, failingNames: [] };
  const failingNames: string[] = [];
  let pending = 0;
  for (const run of runs) {
    if (run.status !== "completed") pending += 1;
    else if (run.conclusion && FAILED.has(run.conclusion)) failingNames.push(run.name);
  }
  const state = failingNames.length > 0 ? "failing" : pending > 0 ? "pending" : "passing";
  return { state, total: runs.length, failing: failingNames.length, pending, failingNames };
}

/** True when every check finished successfully (and there is at least one). */
export function allChecksPassed(runs: CheckRunLike[]): boolean {
  return (
    runs.length > 0 &&
    runs.every((r) => r.status === "completed" && ["success", "neutral", "skipped"].includes(r.conclusion ?? ""))
  );
}

export function isStale(pr: Pick<UpdatePr, "createdAt">, staleDays: number, now: Date): boolean {
  return now.getTime() - new Date(pr.createdAt).getTime() > staleDays * 86_400_000;
}

export type HealthInput = {
  alerts: AlertsSummary;
  ci: CiSummary;
  openUpdates: number;
  staleUpdates: number;
  staleDays: number;
  /** Set when other data (e.g. pull requests) failed to load. */
  dataErrors?: boolean;
};

const RANK: Record<HealthLevel, number> = { healthy: 0, unknown: 1, attention: 2, risk: 3 };

/**
 * One badge and one sentence per repo. Order matters: the first issue at the
 * worst level becomes the reason shown in the table.
 */
export function computeHealth(input: HealthInput): Health {
  const issues: { level: HealthLevel; reason: string }[] = [];
  const { alerts, ci } = input;

  if (alerts.state === "ok" && alerts.productionUrgent > 0) {
    issues.push({
      level: "risk",
      reason: `${plural(alerts.productionUrgent, "critical/high alert")} in production dependencies`,
    });
  }
  if (ci.state === "failing") {
    issues.push({ level: "attention", reason: "CI is failing on the default branch" });
  }
  if (alerts.state === "ok" && alerts.total > alerts.productionUrgent) {
    const lower = alerts.total - alerts.productionUrgent;
    issues.push({
      level: "attention",
      reason: `${plural(lower, "lower-risk security alert")} open`,
    });
  }
  if (alerts.state === "disabled") {
    issues.push({ level: "attention", reason: "Dependabot alerts are turned off" });
  }
  if (input.staleUpdates > 0) {
    issues.push({
      level: "attention",
      reason: `${plural(input.staleUpdates, "update PR")} waiting over ${input.staleDays} days`,
    });
  }
  if (ci.state === "none") {
    issues.push({ level: "attention", reason: "No CI checks run on the default branch" });
  }
  if (alerts.state === "error" || ci.state === "error" || input.dataErrors) {
    issues.push({ level: "unknown", reason: "Some data couldn't be loaded from GitHub" });
  }

  if (issues.length === 0) {
    const ciPart = ci.state === "pending" ? "CI is running" : "CI is passing";
    const updatesPart =
      input.openUpdates > 0 ? ` · ${plural(input.openUpdates, "update")} ready to review` : "";
    return { level: "healthy", reason: `No open alerts, ${ciPart}${updatesPart}` };
  }

  const worst = issues.reduce((a, b) => (RANK[b.level] > RANK[a.level] ? b : a));
  const others = issues.length - 1;
  return {
    level: worst.level,
    reason: others > 0 ? `${worst.reason} (+${others} more)` : worst.reason,
  };
}

export const HEALTH_SORT: Record<HealthLevel, number> = { risk: 0, attention: 1, unknown: 2, healthy: 3 };
