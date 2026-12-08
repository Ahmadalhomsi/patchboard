import { describe, expect, it } from "vitest";
import {
  isBotCommit,
  latestBotAsk,
  mergeReadiness,
  stuckStep,
  tickRenovateRebase,
  unsavedCommits,
  type PrCommit,
} from "@/lib/github/merge-rules";
import type { CiSummary } from "@/lib/github/types";

const passing: CiSummary = { state: "passing", total: 3, failing: 0, pending: 0, failingNames: [] };

describe("mergeReadiness", () => {
  it("only allows merging when checks passed and GitHub says clean", () => {
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: "clean" }).canMerge).toBe(true);
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: "has_hooks" }).canMerge).toBe(true);
  });

  it.each([
    ["blocked"],
    ["dirty"],
    ["behind"],
    ["unstable"],
    ["unknown"],
    [null],
  ])("refuses when mergeable_state is %s", (state) => {
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: state }).canMerge).toBe(false);
  });

  it("refuses with no checks, pending, failing or errored checks", () => {
    const none: CiSummary = { state: "none", total: 0, failing: 0, pending: 0, failingNames: [] };
    const pending: CiSummary = { state: "pending", total: 2, failing: 0, pending: 1, failingNames: [] };
    const failing: CiSummary = { state: "failing", total: 2, failing: 1, pending: 0, failingNames: ["build"] };
    for (const checks of [none, pending, failing, { state: "error", message: "x" } as CiSummary]) {
      expect(mergeReadiness({ draft: false, checks, mergeableState: "clean" }).canMerge).toBe(false);
    }
    expect(mergeReadiness({ draft: false, checks: failing, mergeableState: "clean" }).reason).toContain("build");
  });

  it("refuses drafts", () => {
    expect(mergeReadiness({ draft: true, checks: passing, mergeableState: "clean" }).canMerge).toBe(false);
  });
});

describe("stuck PRs", () => {
  it("flags conflicted and behind PRs", () => {
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: "dirty" }).stuck).toBe("conflicts");
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: "behind" }).stuck).toBe("behind");
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: "clean" }).stuck).toBeUndefined();
  });

  it("ticks Renovate's rebase box once", () => {
    const body = "Some text\n\n---\n\n - [ ] <!-- rebase-check -->If you want to rebase/retry this PR, check this box\n";
    const ticked = tickRenovateRebase(body);
    expect(ticked).toContain("- [x] <!-- rebase-check -->");
    expect(tickRenovateRebase(ticked as string)).toBe("already");
    expect(tickRenovateRebase("no box here")).toBeNull();
    expect(tickRenovateRebase(null)).toBeNull();
  });
});

describe("guided fix for stuck PRs", () => {
  const at = (min: number) => new Date(Date.UTC(2026, 11, 7, 12, min)).toISOString();
  const now = new Date(Date.UTC(2026, 11, 7, 13, 0));

  it("finds the last ask and Dependabot's answer to it", () => {
    const ask = latestBotAsk([
      { body: "@dependabot rebase", user: { login: "me" }, created_at: at(0) },
      { body: "Some chat", user: { login: "me" }, created_at: at(1) },
      { body: "@dependabot recreate", user: { login: "me" }, created_at: at(2) },
      { body: "Looks like this PR is <b>already</b> up-to-date", user: { login: "dependabot[bot]" }, created_at: at(3) },
    ]);
    expect(ask).toEqual({ command: "recreate", at: at(2), reply: "Looks like this PR is already up-to-date", seen: true });
    const reacted = latestBotAsk([{ body: "@dependabot rebase", created_at: at(0), reactions: { "+1": 1 } }]);
    expect(reacted?.seen).toBe(true);
    expect(latestBotAsk([{ body: "@dependabot rebase", created_at: at(0), reactions: { "+1": 0 } }])?.seen).toBe(false);
    expect(latestBotAsk([{ body: "lgtm", user: { login: "me" }, created_at: at(0) }])).toBeNull();
  });

  it("moves from fix to waiting to start over to manual", () => {
    expect(stuckStep("dependabot", null, false, now)).toBe("fix");
    expect(stuckStep("dependabot", { command: "rebase", at: at(55), reply: null, seen: true }, false, now)).toBe("waiting");
    expect(stuckStep("dependabot", { command: "rebase", at: at(0), reply: null, seen: true }, false, now)).toBe("start-over");
    expect(stuckStep("dependabot", { command: "recreate", at: at(55), reply: null, seen: true }, false, now)).toBe("waiting");
    expect(stuckStep("dependabot", { command: "recreate", at: at(0), reply: null, seen: true }, false, now)).toBe("manual");
    expect(stuckStep("renovate", null, false, now)).toBe("fix");
    expect(stuckStep("renovate", null, true, now)).toBe("waiting");
  });
});

describe("bot PRs that someone else committed to", () => {
  const now = new Date(Date.UTC(2026, 11, 7, 13, 0));
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

  it("refuses to merge them, even with passing checks and a clean state", () => {
    const r = mergeReadiness({ draft: false, checks: passing, mergeableState: "clean", foreignCommits: 4 });
    expect(r).toMatchObject({ canMerge: false, stuck: "edited" });
    expect(r.reason).toContain("4 commits");
  });

  it("tells the bot's commits from everyone else's", () => {
    expect(isBotCommit("dependabot", "dependabot[bot]", "dependabot[bot]")).toBe(true);
    expect(isBotCommit("dependabot", null, "dependabot[bot]")).toBe(true);
    expect(isBotCommit("dependabot", "Ahmadalhomsi", "Ahmad")).toBe(false);
    expect(isBotCommit("renovate", "renovate[bot]", null)).toBe(true);
  });

  it("only offers a recreate: a rebase is ignored on edited PRs", () => {
    expect(stuckStep("dependabot", null, false, now, true)).toBe("edited");
    expect(stuckStep("dependabot", { command: "rebase", at: minsAgo(60), reply: null, seen: false }, false, now, true)).toBe("edited");
    expect(stuckStep("dependabot", { command: "recreate", at: minsAgo(5), reply: null, seen: true }, false, now, true)).toBe("waiting");
    expect(stuckStep("dependabot", { command: "recreate", at: minsAgo(60), reply: null, seen: true }, false, now, true)).toBe("manual");
  });

  it("counts only real work that isn't on the base branch yet", () => {
    const c = (sha: string, onBase: boolean | null, isMerge = false): PrCommit => ({
      sha, message: sha, author: "me", htmlUrl: "", isMerge, onBase,
    });
    expect(unsavedCommits([c("a", true), c("b", false), c("m", false, true), c("d", null)]).map((x) => x.sha)).toEqual(["b", "d"]);
  });
});

describe("right after another merge", () => {
  it("says the bot is rebuilding the PR instead of a vague 'still working out'", () => {
    const fresh = mergeReadiness({ draft: false, checks: passing, mergeableState: "unknown", recentlyUpdated: true });
    expect(fresh.canMerge).toBe(false);
    expect(fresh.reason).toContain("rebuilding this PR after the last merge");
    const old = mergeReadiness({ draft: false, checks: passing, mergeableState: "unknown" });
    expect(old.reason).toContain("still working out");
  });
});
