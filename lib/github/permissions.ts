/**
 * The GitHub App permissions Patchboard needs, and why. Kept to the minimum.
 * Keys match the GitHub API's permission names.
 */
export type PermissionLevel = "read" | "write";

export const REQUIRED_PERMISSIONS: {
  key: string;
  label: string;
  level: PermissionLevel;
  optional?: boolean;
  why: string;
}[] = [
  { key: "metadata", label: "Metadata", level: "read", why: "List repositories (always required by GitHub)." },
  { key: "contents", label: "Contents", level: "write", why: "Read config files, merge PRs, and create the onboarding branch." },
  { key: "pull_requests", label: "Pull requests", level: "write", why: "List update PRs, merge them, and open the onboarding PR." },
  { key: "checks", label: "Checks", level: "read", why: "See whether CI passed on the default branch and on each PR." },
  { key: "vulnerability_alerts", label: "Dependabot alerts", level: "read", why: "Show open security alerts and their severity." },
  {
    key: "workflows",
    label: "Workflows",
    level: "write",
    optional: true,
    why: "Only needed so “Onboard repo” can add a CI workflow file. Without it, Patchboard adds the rest and shows you the file to add by hand.",
  },
];

const RANK: Record<string, number> = { none: 0, read: 1, write: 2, admin: 3 };

export type PermissionCheck = (typeof REQUIRED_PERMISSIONS)[number] & { granted: string; ok: boolean };

export function checkPermissions(granted: Record<string, string | undefined>): PermissionCheck[] {
  return REQUIRED_PERMISSIONS.map((p) => {
    const have = granted[p.key] ?? "none";
    return { ...p, granted: have, ok: (RANK[have] ?? 0) >= RANK[p.level] };
  });
}
