import type { CiSummary } from "./types";

export type MergeReadiness = { canMerge: boolean; reason: string };

/**
 * Decides whether the Merge button is enabled. Patchboard only merges when
 * every check on the PR has passed AND GitHub itself reports the PR as
 * cleanly mergeable (which includes branch protection rules).
 */
export function mergeReadiness(input: {
  draft: boolean;
  checks: CiSummary;
  mergeableState: string | null | undefined;
}): MergeReadiness {
  const { draft, checks, mergeableState } = input;
  if (draft) return { canMerge: false, reason: "This PR is a draft." };
  if (checks.state === "error") {
    return { canMerge: false, reason: "Couldn't load this PR's checks, so it can't be verified." };
  }
  if (checks.state === "none") {
    return {
      canMerge: false,
      reason: "No checks ran on this PR, so there's no proof it works. Add CI with “Onboard repo”.",
    };
  }
  if (checks.state === "pending") {
    return { canMerge: false, reason: `Checks are still running (${checks.pending} of ${checks.total}).` };
  }
  if (checks.state === "failing") {
    const names = checks.failingNames.slice(0, 3).join(", ");
    return { canMerge: false, reason: `${checks.failing} check${checks.failing === 1 ? "" : "s"} failed: ${names}.` };
  }
  switch (mergeableState) {
    case "clean":
    case "has_hooks":
      return { canMerge: true, reason: "All checks passed." };
    case "dirty":
      return {
        canMerge: false,
        reason: "This PR has merge conflicts. Renovate or Dependabot usually fixes this automatically soon.",
      };
    case "behind":
      return {
        canMerge: false,
        reason: "The PR is behind the default branch. Update the branch on GitHub, then wait for checks.",
      };
    case "blocked":
      return {
        canMerge: false,
        reason: "GitHub is blocking this merge (a required review or required check is missing).",
      };
    case "unstable":
      return { canMerge: false, reason: "GitHub reports failing or pending commit statuses." };
    case "draft":
      return { canMerge: false, reason: "This PR is a draft." };
    default:
      return {
        canMerge: false,
        reason: "GitHub is still working out whether this PR can merge. Refresh in a moment.",
      };
  }
}
