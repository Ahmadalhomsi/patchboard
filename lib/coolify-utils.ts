import type { Tone } from "./github/types";

/** "https://github.com/Acme/Web.git", "git@github.com:acme/web", "acme/web" → "acme/web" */
export function normalizeGitRepository(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim();
  s = s.replace(/^git@[^:]+:/, "");
  s = s.replace(/^[a-z+]+:\/\/[^/]+\//i, "");
  s = s.replace(/\.git$/i, "").replace(/\/+$/, "");
  const parts = s.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`.toLowerCase();
}

/**
 * Deployment status in plain words. Red is reserved for security risk, so a
 * failed deploy is amber ("needs attention").
 */
export function describeDeployment(status: string | null | undefined): { tone: Tone; label: string } {
  switch ((status ?? "").toLowerCase()) {
    case "finished":
    case "success":
      return { tone: "ok", label: "Deployed" };
    case "failed":
    case "error":
      return { tone: "attention", label: "Deploy failed" };
    case "in_progress":
    case "queued":
      return { tone: "neutral", label: "Deploying" };
    case "cancelled-by-user":
    case "cancelled":
      return { tone: "neutral", label: "Cancelled" };
    default:
      return { tone: "neutral", label: status ? status.replace(/[-_]/g, " ") : "Unknown" };
  }
}

/** "running:healthy" → "Running (healthy)" */
export function describeAppStatus(status: string | null | undefined): string {
  if (!status) return "Unknown";
  const [state, health] = status.split(":");
  const cap = state.charAt(0).toUpperCase() + state.slice(1).replace(/[-_]/g, " ");
  return health && health !== "unknown" ? `${cap} (${health})` : cap;
}

/** Only ever link inside the configured Coolify instance. */
export function coolifyLink(baseUrl: string, path: string | null | undefined): string {
  if (!path) return baseUrl;
  try {
    const url = new URL(path, baseUrl);
    return url.origin === new URL(baseUrl).origin ? url.toString() : baseUrl;
  } catch {
    return baseUrl;
  }
}
