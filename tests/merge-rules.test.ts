import { describe, expect, it } from "vitest";
import { conflictHelp, mergeReadiness } from "@/lib/github/merge-rules";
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

describe("conflicts", () => {
  it("flags conflicted PRs", () => {
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: "dirty" }).conflicted).toBe(true);
    expect(mergeReadiness({ draft: false, checks: passing, mergeableState: "clean" }).conflicted).toBeUndefined();
  });

  it("tells you to ask Dependabot, and why when it gave up", () => {
    expect(conflictHelp("dependabot", 95)).toMatchObject({ command: "@dependabot rebase" });
    expect(conflictHelp("dependabot", 95).text).toContain("30 days");
    expect(conflictHelp("dependabot", 3).text).not.toContain("30 days");
    expect(conflictHelp("renovate", 95).command).toBeNull();
  });
});
