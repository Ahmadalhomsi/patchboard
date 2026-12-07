import { describe, expect, it } from "vitest";
import { classifyUpdatePr, compareUpdateType, detectBot, explainAlert, explainUpdate, extractUpdates } from "@/lib/github/risk";

const pr = (title: string, extra: Partial<{ headRef: string; labels: string[]; body: string }> = {}) => ({
  title,
  headRef: extra.headRef ?? "renovate/x",
  labels: extra.labels ?? [],
  body: extra.body ?? "",
});

describe("explainAlert", () => {
  it("calls dev-only alerts low risk", () => {
    const e = explainAlert({ severity: "critical", scope: "development", packageName: "vite", patchedVersion: "5.1.0" });
    expect(e.headline).toBe("Build-time tool, low risk");
    expect(e.tone).toBe("attention");
    expect(e.fix).toContain("5.1.0");
  });

  it("calls high runtime alerts urgent", () => {
    const e = explainAlert({ severity: "high", scope: "runtime", packageName: "next", patchedVersion: null });
    expect(e.headline).toBe("Runs in production, fix soon");
    expect(e.tone).toBe("risk");
    expect(e.fix).toContain("No fixed version");
  });

  it("treats unknown scope as possibly production", () => {
    expect(explainAlert({ severity: "critical", scope: "unknown", packageName: "x", patchedVersion: null }).tone).toBe("risk");
    expect(explainAlert({ severity: "low", scope: "runtime", packageName: "x", patchedVersion: null }).tone).toBe("attention");
  });
});

describe("compareUpdateType", () => {
  it("compares semver", () => {
    expect(compareUpdateType("1.2.3", "2.0.0")).toBe("major");
    expect(compareUpdateType("1.2.3", "1.3.0")).toBe("minor");
    expect(compareUpdateType("1.2.3", "1.2.4")).toBe("patch");
    expect(compareUpdateType("0.2.3", "0.3.0")).toBe("major");
    expect(compareUpdateType("abc", "1.0.0")).toBe("unknown");
  });
});

describe("classifyUpdatePr", () => {
  it("detects Renovate majors from the title", () => {
    const c = classifyUpdatePr(pr("Update dependency next to v17"));
    expect(c).toMatchObject({ kind: "major", updateType: "major", packages: ["next"] });
  });

  it("detects grouped non-major updates", () => {
    expect(classifyUpdatePr(pr("Update all non-major dependencies")).updateType).toBe("minor");
  });

  it("reads Renovate body tables for type and dev scope", () => {
    const body = [
      "| Package | Type | Update | Change |",
      "|---|---|---|---|",
      "| [eslint](https://eslint.org) | devDependencies | minor | `9.1.0` -> `9.2.0` |",
    ].join("\n");
    const c = classifyUpdatePr(pr("Update dependency eslint to v9.2.0", { body }));
    expect(c).toMatchObject({ kind: "dev", updateType: "minor" });
    expect(explainUpdate(c).headline).toBe("Build-time tool, low risk");
  });

  it("handles Dependabot titles", () => {
    const c = classifyUpdatePr(pr("Bump express from 4.18.2 to 4.19.2", { headRef: "dependabot/npm_and_yarn/express-4.19.2" }));
    expect(c).toMatchObject({ kind: "runtime", updateType: "minor", packages: ["express"] });
    expect(explainUpdate(c).headline).toBe("Runs in production, small update");

    const dev = classifyUpdatePr(pr("chore(deps-dev): bump typescript from 5.8.2 to 5.8.3"));
    expect(dev.kind).toBe("dev");
  });

  it("recognises security, lockfile and CI updates", () => {
    expect(classifyUpdatePr(pr("Update dependency next to v16.5.1 [SECURITY]")).kind).toBe("security");
    expect(classifyUpdatePr(pr("Update x", { labels: ["security"] })).kind).toBe("security");
    expect(classifyUpdatePr(pr("Lock file maintenance")).kind).toBe("lockfile");
    expect(
      classifyUpdatePr(pr("Bump actions/checkout from 6.0.0 to 6.1.0", { headRef: "dependabot/github_actions/actions/checkout-6.1.0" })).kind,
    ).toBe("ci");
  });

  it("falls back to unknown", () => {
    const c = classifyUpdatePr(pr("Configure stuff"));
    expect(c.kind).toBe("unknown");
    expect(explainUpdate(c).tone).toBe("neutral");
  });
});

describe("detectBot", () => {
  it("recognises Renovate and Dependabot by author or branch", () => {
    expect(detectBot("renovate[bot]", "main", "a/b", "a/b")).toBe("renovate");
    expect(detectBot("my-org-bot", "renovate/react-19.x", "A/B", "a/b")).toBe("renovate");
    expect(detectBot("dependabot[bot]", "x", "a/b", "a/b")).toBe("dependabot");
    expect(detectBot("alice", "feature/x", "a/b", "a/b")).toBeNull();
  });

  it("rejects look-alike branches from forks", () => {
    expect(detectBot("mallory", "renovate/evil", "mallory/b", "a/b")).toBeNull();
    expect(detectBot("renovate[bot]", "renovate/x", null, "a/b")).toBeNull();
  });
});

describe("classifyUpdatePr: Dependabot groups", () => {
  const body = [
    "Bumps the npm_and_yarn group with 3 updates in the / directory: [next](https://github.com/vercel/next.js), [axios](https://github.com/axios/axios) and [braces](https://github.com/micromatch/braces).",
    "",
    "Updates `next` from 14.1.0 to 14.2.10",
    "<details>",
    "</details>",
    "",
    "Updates `axios` from 1.6.0 to 1.7.4",
    "",
    "Updates `braces` from 3.0.2 to 3.0.3",
  ].join("\n");
  const grouped = pr("Bump the npm_and_yarn group across 1 directory with 3 updates", {
    headRef: "dependabot/npm_and_yarn/npm_and_yarn-abc123",
    body,
  });

  it("reads the packages and the biggest version jump", () => {
    const c = classifyUpdatePr(grouped);
    expect(c.packages).toEqual(["next", "axios", "braces"]);
    expect(c.updateType).toBe("minor");
    expect(c.kind).toBe("runtime");
  });

  it("is a security fix when it updates a package with an open alert", () => {
    expect(classifyUpdatePr(grouped, new Set(["axios"])).kind).toBe("security");
    expect(classifyUpdatePr(grouped, new Set(["lodash"])).kind).toBe("runtime");
  });
});

describe("extractUpdates", () => {
  it("reads exact versions from Dependabot groups and titles", () => {
    expect(
      extractUpdates(
        "Bump the npm_and_yarn group across 1 directory with 2 updates",
        "Updates `next` from 16.2.12 to 16.3.6\n\nUpdates `@img/sharp` from 0.34.5 to 0.35.5\n",
      ),
    ).toEqual([
      { name: "next", from: "16.2.12", to: "16.3.6" },
      { name: "@img/sharp", from: "0.34.5", to: "0.35.5" },
    ]);
    expect(extractUpdates("Bump fastify from 5.4.0 to 5.5.0", "")).toEqual([{ name: "fastify", from: "5.4.0", to: "5.5.0" }]);
    expect(extractUpdates("Update dependency next to v17", "")).toEqual([]);
  });
});
