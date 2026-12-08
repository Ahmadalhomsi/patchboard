import type { PackageUpdate } from "./github/risk";
import { SEVERITIES, type SecurityAlert, type Severity } from "./github/types";

/**
 * Turns a repository's open Dependabot alerts into one prompt for a coding
 * agent (Claude Code or similar). It's the way out when the bots don't open or
 * rebuild fix PRs: the agent makes the updates on the default branch, checks
 * the build, and reports what it couldn't fix.
 */

/** The commit should read as the user's own: no co-author or AI trailers. */
const NO_ATTRIBUTION =
  "Don't add a Co-Authored-By line, a \"Generated with\" line or any other AI attribution to the commit message.";

export type FixTarget = {
  packageName: string;
  ecosystem: string;
  manifestPath: string;
  severity: Severity;
  scope: SecurityAlert["scope"];
  /** The highest "fixed in" version across this package's alerts. */
  fixedIn: string | null;
  advisories: string[];
};

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(/[.-]/).map((x) => Number.parseInt(x, 10));
  const pb = b.replace(/^v/, "").split(/[.-]/).map((x) => Number.parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = Number.isNaN(pa[i]) ? 0 : (pa[i] ?? 0);
    const y = Number.isNaN(pb[i]) ? 0 : (pb[i] ?? 0);
    if (x !== y) return x - y;
  }
  return 0;
}

const SEVERITY_RANK: Record<Severity, number> = Object.fromEntries(SEVERITIES.map((s, i) => [s, i])) as Record<
  Severity,
  number
>;

/** One entry per package and manifest, keeping the worst severity and the highest fixed version. */
export function fixTargets(alerts: SecurityAlert[]): FixTarget[] {
  const byKey = new Map<string, FixTarget>();
  for (const a of alerts) {
    const key = `${a.ecosystem}|${a.manifestPath}|${a.packageName}`;
    const t = byKey.get(key);
    const advisory = a.cveId ?? a.ghsaId;
    if (!t) {
      byKey.set(key, {
        packageName: a.packageName,
        ecosystem: a.ecosystem,
        manifestPath: a.manifestPath,
        severity: a.severity,
        scope: a.scope,
        fixedIn: a.patchedVersion,
        advisories: [advisory],
      });
      continue;
    }
    if (SEVERITY_RANK[a.severity] < SEVERITY_RANK[t.severity]) t.severity = a.severity;
    if (a.scope === "runtime") t.scope = "runtime";
    if (a.patchedVersion && (!t.fixedIn || compareVersions(a.patchedVersion, t.fixedIn) > 0)) t.fixedIn = a.patchedVersion;
    if (!t.advisories.includes(advisory)) t.advisories.push(advisory);
  }
  return [...byKey.values()].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.packageName.localeCompare(b.packageName),
  );
}

const SCOPE_TEXT: Record<SecurityAlert["scope"], string> = {
  runtime: "production",
  development: "dev only",
  unknown: "scope unknown",
};

export function buildFixPrompt(opts: {
  fullName: string;
  defaultBranch: string;
  alerts: SecurityAlert[];
  /** Open bot PRs that are stuck: the agent makes their updates too, so they become unnecessary. */
  stuckPrs?: { number: number; title: string; updates: PackageUpdate[] }[];
}): string {
  const targets = fixTargets(opts.alerts);
  const fixable = targets.filter((t) => t.fixedIn);
  const unfixable = targets.filter((t) => !t.fixedIn);
  const line = (t: FixTarget) =>
    `- ${t.packageName} (${t.ecosystem}, ${t.manifestPath || "root"}): ${t.severity}, ${SCOPE_TEXT[t.scope]}. ` +
    (t.fixedIn ? `Needs at least ${t.fixedIn}.` : "No fixed version exists yet.") +
    ` ${t.advisories.slice(0, 3).join(", ")}${t.advisories.length > 3 ? ` +${t.advisories.length - 3} more` : ""}`;

  const lines = [
    `Fix the open security alerts in ${opts.fullName}, on the ${opts.defaultBranch} branch.`,
    "",
    `GitHub reports ${opts.alerts.length} open alert${opts.alerts.length === 1 ? "" : "s"} in these packages (worst first):`,
    ...fixable.map(line),
  ];
  if (unfixable.length > 0) {
    lines.push("", "These have no fixed version yet. Leave them, but tell me if one can be removed or replaced:", ...unfixable.map(line));
  }
  lines.push(
    "",
    "How to do it:",
    `1. Start from an up-to-date ${opts.defaultBranch}. Use the package manager the project already uses (look at the lockfile) and don't switch it.`,
    "2. First let the package manager fix what it can within the allowed version ranges: with pnpm `pnpm audit --fix=update`, with npm `npm audit fix` (never `--force`), with yarn update the listed packages.",
    "3. Run the audit again. For a remaining package that is a direct dependency, upgrade it to at least the version above, staying on the same major version when the fix exists there. For one that is only an indirect dependency, update its parent package, or as a last resort add an override (pnpm `overrides`, npm `overrides`, yarn `resolutions`) pinned to the fixed version.",
    "4. If a fix needs a new major version, read that package's migration notes and update the code that uses it. If that's a big change, skip it and tell me instead.",
    "5. Install, then run the build, the type check and the tests. Fix whatever the updates broke. Don't change unrelated code.",
    `6. Commit with a message that lists the packages you updated, and push to ${opts.defaultBranch}. ${NO_ATTRIBUTION}`,
  );
  if (opts.stuckPrs && opts.stuckPrs.length > 0) {
    lines.push(
      `7. These bot PRs are stuck. Make their updates too (same versions or newer), so they're no longer needed. Don't merge or edit the PRs themselves: the bot closes them once the updates are on ${opts.defaultBranch}.`,
      ...opts.stuckPrs.map((p) =>
        p.updates.length > 0
          ? `   - #${p.number}: ${p.updates.map((u) => `${u.name} to ${u.to}`).join(", ")}`
          : `   - #${p.number}: ${p.title}`,
      ),
    );
  }
  lines.push("", "At the end, tell me which alerts are fixed, which you skipped, and why.");
  return lines.join("\n");
}

/**
 * One commit for several open bot PRs: merging them one by one makes the bot
 * rebuild the rest after each merge (shared lockfile) and deploys every time.
 * An agent applies all their updates at once, so there's one change and one
 * deploy; the bot then closes its PRs by itself.
 */
export function buildBundlePrompt(opts: {
  fullName: string;
  defaultBranch: string;
  prs: { number: number; title: string; updates: PackageUpdate[] }[];
}): string {
  const list = opts.prs.map((p) =>
    p.updates.length > 0
      ? `- #${p.number}: ${p.updates.map((u) => `${u.name} ${u.from} → ${u.to}`).join(", ")}`
      : `- #${p.number}: ${p.title} (open the PR to see the versions)`,
  );
  const numbers = opts.prs.map((p) => `#${p.number}`).join(", ");
  return [
    `In ${opts.fullName}, apply the dependency updates from these open Dependabot PRs in one single commit on ${opts.defaultBranch}, instead of merging them one by one:`,
    ...list,
    "",
    "How to do it:",
    `1. Start from an up-to-date ${opts.defaultBranch}. Use the package manager the project already uses (look at the lockfile) and don't switch it.`,
    "2. For packages listed in package.json, update them to the versions above (or a newer version in the same major), keeping the existing version-range style. For packages that are only indirect dependencies, update them in the lockfile (pnpm: `pnpm update <name>`; npm: `npm update <name>`), and only if that can't reach the version, add an override pinned to it.",
    "3. Install once, then run the build, the type check and the tests. Fix whatever the updates broke. Don't change unrelated code.",
    `4. Make one commit, with a message like "chore(deps): apply Dependabot ${numbers}", and push it to ${opts.defaultBranch}. One push means one deploy. ${NO_ATTRIBUTION}`,
    `5. Don't merge, edit or close the PRs: Dependabot closes them by itself once ${opts.defaultBranch} has these versions.`,
    "",
    "At the end, tell me which updates you applied, any you skipped, and why.",
  ].join("\n");
}
