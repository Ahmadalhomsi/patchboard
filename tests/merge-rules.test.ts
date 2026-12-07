import { describe, expect, it } from "vitest";
import { mergeReadiness, stuckHelp, tickRenovateRebase } from "@/lib/github/merge-rules";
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

  it("explains that Dependabot gave up on old PRs", () => {
    expect(stuckHelp("dependabot", 95, "conflicts")).toContain("30 days");
    expect(stuckHelp("dependabot", 3, "conflicts")).not.toContain("30 days");
    expect(stuckHelp("renovate", 95, "behind")).toContain("Renovate");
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
