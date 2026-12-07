import type { SecurityAlert, Tone, UpdatePr } from "./types";

/**
 * Plain-language explanations. The goal: someone who isn't a security or
 * DevOps expert can read one line and know how urgent something is.
 */

export type Explanation = { tone: Tone; headline: string; detail: string };

export function explainAlert(
  alert: Pick<SecurityAlert, "severity" | "scope" | "packageName" | "patchedVersion">,
): Explanation & { fix: string } {
  const pkg = alert.packageName;
  const fix = alert.patchedVersion
    ? `Fix: update ${pkg} to ${alert.patchedVersion} or later. An update PR from Renovate or Dependabot usually does this for you.`
    : "No fixed version has been released yet. Keep an eye on the advisory, or replace the package if it's critical.";

  if (alert.scope === "development") {
    return {
      tone: "attention",
      headline: "Build-time tool, low risk",
      detail: `${pkg} is only used while developing, building or testing, so the vulnerable code doesn't run in production. Fix it when convenient.`,
      fix,
    };
  }

  const where =
    alert.scope === "runtime"
      ? `${pkg} is part of what your app runs in production.`
      : `${pkg} may run in production (GitHub couldn't tell).`;

  if (alert.severity === "critical" || alert.severity === "high") {
    return {
      tone: "risk",
      headline: alert.scope === "runtime" ? "Runs in production, fix soon" : "May run in production, fix soon",
      detail: `${where} A ${alert.severity}-severity issue could let attackers harm your app or its users.`,
      fix,
    };
  }
  return {
    tone: "attention",
    headline: "Runs in production, lower severity",
    detail: `${where} The issue is rated ${alert.severity}, so it's harder to exploit or less damaging. Fix it in your next round of updates.`,
    fix,
  };
}

export type UpdateType = "major" | "minor" | "patch" | "unknown";
export type UpdateKind = "security" | "major" | "lockfile" | "ci" | "dev" | "runtime" | "unknown";

export type PackageUpdate = { name: string; from: string; to: string };

export type UpdateClassification = {
  kind: UpdateKind;
  updateType: UpdateType;
  packages: string[];
  /** Exact version changes, when the PR says them (Dependabot titles and groups). */
  updates: PackageUpdate[];
};

/** "Bump next from 16.2.12 to 16.3.6" and Dependabot group lines, as exact versions. */
export function extractUpdates(title: string, body: string): PackageUpdate[] {
  const out: PackageUpdate[] = [];
  for (const m of body.matchAll(DEPENDABOT_GROUP_LINE)) out.push({ name: m[1], from: m[2], to: m[3] });
  if (out.length === 0) {
    const t = title.match(/bump\s+(@?[\w.-]+(?:\/[\w.-]+)?)\s+from\s+v?(\S+)\s+to\s+v?(\S+)/i);
    if (t) out.push({ name: t[1], from: t[2], to: t[3] });
  }
  return out;
}

const DEV_TOOL_PATTERNS: RegExp[] = [
  /^typescript$/,
  /^@types\//,
  /^eslint/,
  /^@eslint\//,
  /^@typescript-eslint\//,
  /^eslint-config-/,
  /^prettier/,
  /^@biomejs\//,
  /^vitest$/,
  /^@vitest\//,
  /^jest$/,
  /^@jest\//,
  /^ts-jest$/,
  /^@testing-library\//,
  /^@playwright\/test$/,
  /^playwright$/,
  /^cypress$/,
  /^husky$/,
  /^lint-staged$/,
  /^tsx$/,
  /^ts-node$/,
  /^nodemon$/,
  /^turbo$/,
  /^@changesets\//,
  /^prisma$/,
  /^tailwindcss$/,
  /^@tailwindcss\//,
  /^postcss/,
  /^autoprefixer$/,
  /^vite$/,
  /^@vitejs\//,
  /^webpack/,
  /^rollup$/,
  /^esbuild$/,
  /^@storybook\//,
];

export function isLikelyDevTool(pkg: string): boolean {
  return DEV_TOOL_PATTERNS.some((p) => p.test(pkg));
}

function parseVersion(v: string): number[] | null {
  const m = v.match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
}

export function compareUpdateType(from: string, to: string): UpdateType {
  const a = parseVersion(from);
  const b = parseVersion(to);
  if (!a || !b) return "unknown";
  if (b[0] !== a[0]) {
    // 0.x minors are breaking by semver convention.
    return "major";
  }
  if (a[0] === 0 && b[1] !== a[1]) return "major";
  if (b[1] !== a[1]) return "minor";
  return "patch";
}

function extractPackages(title: string, body: string): string[] {
  const found = new Set<string>();
  const titleMatch = title.match(/(?:update(?:\s+dependency)?|bump)\s+(@?[\w.-]+(?:\/[\w.-]+)?)/i);
  if (titleMatch && !/^(all|the|dependency|dependencies)$/i.test(titleMatch[1])) {
    found.add(titleMatch[1].toLowerCase());
  }
  // Renovate tables: | [pkg](url) | ... or | pkg | ...
  for (const m of body.matchAll(/^\|\s*\[?`?(@?[\w.-]+(?:\/[\w.-]+)?)`?\]?(?:\([^)]*\))?\s*\|/gm)) {
    const name = m[1].toLowerCase();
    if (!["package", "update", "change", "type", "---", "datasource"].includes(name)) found.add(name);
  }
  // Dependabot groups: "Updates `next` from 14.1.0 to 14.2.10"
  for (const m of body.matchAll(DEPENDABOT_GROUP_LINE)) found.add(m[1].toLowerCase());
  return [...found];
}

const DEPENDABOT_GROUP_LINE = /^Updates\s+`(@?[\w.-]+(?:\/[\w.-]+)?)`\s+from\s+v?(\S+?)\s+to\s+v?(\S+?)\s*$/gm;
const TYPE_RANK: Record<UpdateType, number> = { unknown: 0, patch: 1, minor: 2, major: 3 };

/** The biggest version jump among a Dependabot group's updates. */
function groupUpdateType(body: string): UpdateType {
  let worst: UpdateType = "unknown";
  for (const m of body.matchAll(DEPENDABOT_GROUP_LINE)) {
    const t = compareUpdateType(m[2], m[3]);
    if (TYPE_RANK[t] > TYPE_RANK[worst]) worst = t;
  }
  return worst;
}

/**
 * `alertPackages`: lowercase names of packages with open security alerts in
 * this repo. An update that touches one of them is a security fix even when the
 * bot didn't label it (Dependabot's grouped security updates aren't labelled).
 */
export function classifyUpdatePr(
  pr: Pick<UpdatePr, "title" | "headRef" | "labels" | "body">,
  alertPackages: ReadonlySet<string> = new Set(),
): UpdateClassification {
  const title = pr.title;
  const body = pr.body ?? "";
  const labels = pr.labels.map((l) => l.toLowerCase());
  const branch = pr.headRef.toLowerCase();
  const packages = extractPackages(title, body);

  // Update type
  let updateType: UpdateType = "unknown";
  const labelType = labels.find((l) => l === "major" || l === "minor" || l === "patch");
  const bodyType = body.match(/\|\s*(major|minor|patch)\s*\|/i)?.[1]?.toLowerCase();
  const fromTo = title.match(/from\s+v?([\d.]+\S*)\s+to\s+v?([\d.]+\S*)/i);
  const arrow = body.match(/`?v?(\d+(?:\.\d+){0,2})[^`\s]*`?\s*(?:->|→)\s*`?v?(\d+(?:\.\d+){0,2})/);
  if (labelType) updateType = labelType as UpdateType;
  else if (/non-major/i.test(title)) updateType = "minor";
  else if (/\(major\)|\bmajor\b/i.test(title)) updateType = "major";
  else if (bodyType) updateType = bodyType as UpdateType;
  else if (fromTo) updateType = compareUpdateType(fromTo[1], fromTo[2]);
  else if (arrow) updateType = compareUpdateType(arrow[1], arrow[2]);
  else if (groupUpdateType(body) !== "unknown") updateType = groupUpdateType(body);
  else if (/\bto v?\d+\s*(?:\(|$)/i.test(title)) updateType = "major"; // Renovate: "to v5"

  const isSecurity =
    labels.includes("security") ||
    /\[security\]/i.test(title) ||
    /security/i.test(branch) ||
    packages.some((p) => alertPackages.has(p));
  const isLockfile = /lock\s?file maintenance/i.test(title);
  const isCi =
    branch.includes("github-actions") ||
    branch.includes("github_actions") ||
    /\|\s*action\s*\|/i.test(body) ||
    (packages.length > 0 && packages.every((p) => /^actions\/|^[\w-]+\/[\w-]+-action$/.test(p)));
  const isDev =
    /deps-dev/i.test(title) ||
    /\|\s*devDependencies\s*\|/i.test(body) ||
    labels.includes("dev-dependencies") ||
    (packages.length > 0 && packages.every(isLikelyDevTool));

  let kind: UpdateKind;
  if (isSecurity) kind = "security";
  else if (isLockfile) kind = "lockfile";
  else if (updateType === "major") kind = "major";
  else if (isCi) kind = "ci";
  else if (isDev) kind = "dev";
  else if (packages.length > 0 || updateType !== "unknown") kind = "runtime";
  else kind = "unknown";

  return { kind, updateType, packages, updates: extractUpdates(title, body) };
}

export function explainUpdate(c: UpdateClassification): Explanation {
  switch (c.kind) {
    case "security":
      return {
        tone: "risk",
        headline: "Security fix, merge soon",
        detail: "This update fixes a known vulnerability. Merge it as soon as its checks pass.",
      };
    case "major":
      return {
        tone: "attention",
        headline: "Major version, may break things",
        detail:
          "Major updates can change how a package behaves. Read the release notes in the PR and test before merging. Patchboard never automerges these.",
      };
    case "lockfile":
      return {
        tone: "ok",
        headline: "Lockfile refresh, low risk",
        detail:
          "Refreshes the exact versions in your lockfile within the ranges you already allow. Safe to merge when checks pass.",
      };
    case "ci":
      return {
        tone: "ok",
        headline: "Only affects CI, low risk",
        detail: "Updates a GitHub Action used by your workflows. It doesn't change your app's code.",
      };
    case "dev":
      return {
        tone: "ok",
        headline: "Build-time tool, low risk",
        detail: "Only used while building or testing, so it doesn't ship to production. Safe to merge when checks pass.",
      };
    case "runtime":
      return {
        tone: "attention",
        headline: "Runs in production, small update",
        detail:
          "Minor and patch updates are usually safe, but this code ships to your users. Merge when checks pass and keep an eye on the app afterwards.",
      };
    default:
      return {
        tone: "neutral",
        headline: "Check before merging",
        detail: "Patchboard couldn't tell what kind of update this is. Open the PR to see what changes.",
      };
  }
}

/**
 * Identifies Renovate/Dependabot PRs. The branch must live in the repository
 * itself (bots never use forks), so nobody can disguise a PR from a fork as a
 * dependency update just by naming the branch "renovate/...".
 */
export function detectBot(
  author: string,
  headRef: string,
  headRepoFullName: string | null | undefined,
  baseRepoFullName: string,
): "renovate" | "dependabot" | null {
  if (!headRepoFullName || headRepoFullName.toLowerCase() !== baseRepoFullName.toLowerCase()) return null;
  const a = author.toLowerCase();
  const ref = headRef.toLowerCase();
  if (a.startsWith("renovate") || ref.startsWith("renovate/")) return "renovate";
  if (a.startsWith("dependabot") || ref.startsWith("dependabot/")) return "dependabot";
  return null;
}
