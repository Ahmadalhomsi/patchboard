export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

export type AlertScope = "runtime" | "development" | "unknown";

export type SecurityAlert = {
  number: number;
  severity: Severity;
  scope: AlertScope;
  packageName: string;
  ecosystem: string;
  manifestPath: string;
  summary: string;
  ghsaId: string;
  cveId: string | null;
  vulnerableRange: string | null;
  patchedVersion: string | null;
  htmlUrl: string;
  createdAt: string;
};

export type AlertCounts = Record<Severity, number>;

export type AlertsSummary =
  | { state: "ok"; counts: AlertCounts; total: number; productionUrgent: number }
  | { state: "disabled" }
  | { state: "error"; message: string };

export type CiState = "passing" | "failing" | "pending" | "none";

export type CiSummary =
  | { state: CiState; total: number; failing: number; pending: number; failingNames: string[] }
  | { state: "error"; message: string };

export type UpdateBot = "renovate" | "dependabot" | "other";

export type UpdatePr = {
  number: number;
  title: string;
  htmlUrl: string;
  bot: UpdateBot;
  author: string;
  createdAt: string;
  updatedAt: string;
  headSha: string;
  headRef: string;
  baseRef: string;
  labels: string[];
  draft: boolean;
  body: string;
};

export type MergedUpdate = { number: number; title: string; htmlUrl: string; mergedAt: string };

export type HealthLevel = "healthy" | "attention" | "risk" | "unknown";
/** One headline reason (the worst issue) plus the other issues, in order. */
export type Health = { level: HealthLevel; reason: string; others: string[] };

export type Tone = "ok" | "attention" | "risk" | "neutral";
