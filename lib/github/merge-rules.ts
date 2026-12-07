import type { CiSummary, UpdateBot } from "./types";

export type MergeReadiness = {
  canMerge: boolean;
  reason: string;
  /** Set when the bot has to rebuild the PR before it can merge. */
  stuck?: "conflicts" | "behind";
};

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
        reason: "This PR has merge conflicts, so it can't be merged as it is.",
        stuck: "conflicts",
      };
    case "behind":
      return {
        canMerge: false,
        reason: "The PR is behind its base branch, so it has to be rebuilt first.",
        stuck: "behind",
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

/** Dependabot stops rebasing its PRs once they are this old. */
export const DEPENDABOT_REBASE_DAYS = 30;

/** What each bot can be asked to do from Patchboard. */
export type BotCommand = "rebase" | "recreate";
export const BOT_COMMANDS: Record<UpdateBot, BotCommand[]> = {
  dependabot: ["rebase", "recreate"],
  renovate: ["rebase"],
  other: [],
};

/** What asking the bot does for a stuck PR. The reason line above it already says why it's stuck. */
export function stuckHelp(bot: UpdateBot, ageDays: number, stuck: "conflicts" | "behind"): string {
  if (bot === "dependabot") {
    return ageDays > DEPENDABOT_REBASE_DAYS && stuck === "conflicts"
      ? `Dependabot stops fixing PRs older than ${DEPENDABOT_REBASE_DAYS} days by itself. Ask it to rebase: it rebuilds the PR in a few minutes and checks run again.`
      : "Dependabot usually fixes this by itself. Ask it to rebase to do it now.";
  }
  if (bot === "renovate") return "Renovate fixes this on its next run. Ask it to rebase to do it now.";
  return "Fix it on GitHub, then Merge here.";
}

const RENOVATE_UNCHECKED = "- [ ] <!-- rebase-check -->";
const RENOVATE_CHECKED = "- [x] <!-- rebase-check -->";

/**
 * Renovate rebases a PR when the "rebase/retry" box in its description is
 * ticked. Returns the new body, "already" if it is ticked, or null if the PR
 * has no such box.
 */
export function tickRenovateRebase(body: string | null | undefined): string | "already" | null {
  if (!body) return null;
  if (body.includes(RENOVATE_CHECKED)) return "already";
  if (!body.includes(RENOVATE_UNCHECKED)) return null;
  return body.replace(RENOVATE_UNCHECKED, RENOVATE_CHECKED);
}
