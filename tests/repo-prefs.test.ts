import { describe, expect, it } from "vitest";
import { describePrefsChange, resolvePref, savePrefsSchema, type BoardPrefs } from "@/lib/repo-prefs";

const prefs = (trackNewRepos: boolean, entries: [string, boolean, "high" | "normal" | "low"][] = []): BoardPrefs => ({
  trackNewRepos,
  repos: new Map(entries.map(([n, tracked, priority]) => [n.toLowerCase(), { tracked, priority }])),
});

describe("resolvePref", () => {
  it("uses the saved preference, case-insensitively", () => {
    expect(resolvePref(prefs(true, [["acme/api", false, "low"]]), "Acme/API")).toEqual({
      tracked: false,
      priority: "low",
      isNew: false,
    });
  });

  it("treats unknown repositories as new and follows trackNewRepos", () => {
    expect(resolvePref(prefs(true), "acme/new")).toEqual({ tracked: true, priority: "normal", isNew: true });
    expect(resolvePref(prefs(false), "acme/new").tracked).toBe(false);
  });
});

describe("describePrefsChange", () => {
  it("summarizes tracked, ignored and priority changes", () => {
    const before = prefs(true, [
      ["acme/a", true, "normal"],
      ["acme/b", true, "normal"],
      ["acme/c", false, "normal"],
    ]);
    const { summary, changed } = describePrefsChange(before, {
      trackNewRepos: false,
      repos: [
        { fullName: "acme/a", tracked: true, priority: "high" },
        { fullName: "acme/b", tracked: false, priority: "normal" },
        { fullName: "acme/c", tracked: true, priority: "normal" },
      ],
    });
    expect(changed).toBe(4);
    expect(summary).toBe(
      "Tracked 1 repository, ignored 1 repository, changed priority of 1 repository, new repositories are now ignored. Tracking 2 of 3.",
    );
  });

  it("says when nothing changed", () => {
    const before = prefs(true, [["acme/a", true, "normal"]]);
    const result = describePrefsChange(before, {
      trackNewRepos: true,
      repos: [{ fullName: "acme/a", tracked: true, priority: "normal" }],
    });
    expect(result).toEqual({ summary: "No changes. Tracking 1 of 1.", changed: 0 });
  });
});

describe("savePrefsSchema", () => {
  it("rejects malformed names and priorities", () => {
    const ok = { trackNewRepos: true, repos: [{ fullName: "acme/api", tracked: true, priority: "high" }] };
    expect(savePrefsSchema.safeParse(ok).success).toBe(true);
    expect(
      savePrefsSchema.safeParse({ ...ok, repos: [{ fullName: "../etc", tracked: true, priority: "high" }] }).success,
    ).toBe(false);
    expect(
      savePrefsSchema.safeParse({ ...ok, repos: [{ fullName: "acme/api", tracked: true, priority: "urgent" }] }).success,
    ).toBe(false);
  });
});
