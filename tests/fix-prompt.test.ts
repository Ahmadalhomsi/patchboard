import { describe, expect, it } from "vitest";
import { buildBundlePrompt, buildFixPrompt, fixTargets } from "@/lib/fix-prompt";
import type { SecurityAlert } from "@/lib/github/types";

const alert = (over: Partial<SecurityAlert>): SecurityAlert => ({
  number: 1,
  severity: "high",
  scope: "runtime",
  packageName: "next",
  ecosystem: "npm",
  manifestPath: "pnpm-lock.yaml",
  summary: "x",
  ghsaId: "GHSA-aaaa",
  cveId: null,
  vulnerableRange: "< 16.3.6",
  patchedVersion: "16.3.6",
  htmlUrl: "",
  createdAt: "2026-09-01T00:00:00Z",
  ...over,
});

describe("fixTargets", () => {
  it("merges alerts per package, keeping the worst severity and highest fix", () => {
    const t = fixTargets([
      alert({ severity: "high", patchedVersion: "16.2.9", ghsaId: "GHSA-1" }),
      alert({ severity: "critical", patchedVersion: "16.3.6", ghsaId: "GHSA-2" }),
      alert({ packageName: "sharp", severity: "medium", scope: "development", patchedVersion: "0.35.5", ghsaId: "GHSA-3" }),
      alert({ packageName: "tar", severity: "low", patchedVersion: null, ghsaId: "GHSA-4" }),
    ]);
    expect(t.map((x) => [x.packageName, x.severity, x.fixedIn])).toEqual([
      ["next", "critical", "16.3.6"],
      ["sharp", "medium", "0.35.5"],
      ["tar", "low", null],
    ]);
    expect(t[0].advisories).toEqual(["GHSA-1", "GHSA-2"]);
  });

  it("compares versions numerically, not as text", () => {
    const t = fixTargets([alert({ patchedVersion: "16.10.0" }), alert({ patchedVersion: "16.9.2" })]);
    expect(t[0].fixedIn).toBe("16.10.0");
  });
});

describe("buildFixPrompt", () => {
  it("lists what to fix, how, and the stuck PRs it replaces", () => {
    const p = buildFixPrompt({
      fullName: "acme/site",
      defaultBranch: "master",
      alerts: [alert({}), alert({ packageName: "tar", patchedVersion: null, ghsaId: "GHSA-4" })],
      stuckPrs: [
        { number: 2, title: "Bump the npm_and_yarn group", updates: [{ name: "sharp", from: "0.34.5", to: "0.35.5" }] },
        { number: 3, title: "Bump undici from 6.19.0 to 6.21.1", updates: [] },
      ],
    });
    expect(p).toContain("acme/site, on the master branch");
    expect(p).toContain("- next (npm, pnpm-lock.yaml): high, production. Needs at least 16.3.6.");
    expect(p).toContain("No fixed version exists yet.");
    expect(p).toContain("pnpm audit --fix=update");
    expect(p).toContain("never `--force`");
    expect(p).toContain("   - #2: sharp to 0.35.5");
    expect(p).toContain("   - #3: Bump undici from 6.19.0 to 6.21.1");
    expect(p).toContain("push to master");
    expect(p).toContain("Don't add a Co-Authored-By line");
  });
});

describe("buildBundlePrompt", () => {
  it("asks for one commit covering every PR", () => {
    const p = buildBundlePrompt({
      fullName: "acme/site",
      defaultBranch: "master",
      prs: [
        { number: 1, title: "Bump cross-spawn", updates: [{ name: "cross-spawn", from: "7.0.6", to: "7.1.2" }] },
        { number: 2, title: "Bump fast-xml-parser and minio", updates: [] },
      ],
    });
    expect(p).toContain("- #1: cross-spawn 7.0.6 → 7.1.2");
    expect(p).toContain("- #2: Bump fast-xml-parser and minio (open the PR to see the versions)");
    expect(p).toContain("chore(deps): apply Dependabot #1, #2");
    expect(p).toContain("One push means one deploy");
    expect(p).toContain("Don't add a Co-Authored-By line");
  });
});
