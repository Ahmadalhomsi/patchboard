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

/** The last time someone asked Dependabot to rebuild a PR, and what it answered. */
export type BotAsk = {
  command: BotCommand;
  at: string;
  reply: string | null;
  /** Dependabot reacts to a command it picked up (👍 or 👀) before it starts. */
  seen: boolean;
};

type Comment = {
  body?: string | null;
  user?: { login?: string } | null;
  created_at: string;
  reactions?: { "+1"?: number; eyes?: number; rocket?: number } | null;
};

const ASK_RE = /^\s*@dependabot\s+(rebase|recreate)\b/i;

export function latestBotAsk(comments: Comment[]): BotAsk | null {
  let ask: BotAsk | null = null;
  for (const c of [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const m = (c.body ?? "").match(ASK_RE);
    if (m) {
      const r = c.reactions ?? {};
      ask = {
        command: m[1].toLowerCase() as BotCommand,
        at: c.created_at,
        reply: null,
        seen: (r["+1"] ?? 0) + (r.eyes ?? 0) + (r.rocket ?? 0) > 0,
      };
    } else if (ask && !ask.reply && (c.user?.login ?? "").toLowerCase().startsWith("dependabot")) {
      const text = (c.body ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      ask.reply = text.length > 280 ? `${text.slice(0, 277)}…` : text;
      ask.seen = true;
    }
  }
  return ask;
}

/** How long to wait for the bot before suggesting the next step. */
export const BOT_WAIT_MINUTES = 15;

/**
 * Where a stuck PR is in the "get the bot to fix it" flow:
 * fix → (waiting) → start-over (Dependabot only) → (waiting) → manual.
 */
export type StuckStep = "fix" | "waiting" | "start-over" | "manual";

export function stuckStep(
  bot: UpdateBot,
  ask: BotAsk | null,
  renovateAsked: boolean,
  now: Date = new Date(),
): StuckStep {
  if (bot === "renovate") return renovateAsked ? "waiting" : "fix";
  if (bot !== "dependabot") return "manual";
  if (!ask) return "fix";
  const minutes = (now.getTime() - new Date(ask.at).getTime()) / 60_000;
  if (minutes < BOT_WAIT_MINUTES) return "waiting";
  return ask.command === "rebase" ? "start-over" : "manual";
}
