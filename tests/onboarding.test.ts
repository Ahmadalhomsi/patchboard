import { describe, expect, it } from "vitest";
import {
  addPackageManager,
  ciWorkflow,
  onboardingPrBody,
  planOnboarding,
  renovateConfig,
  type RepoFacts,
} from "@/lib/github/onboarding-files";

const pkg = (extra: Record<string, unknown> = {}) =>
  `${JSON.stringify({ name: "app", scripts: { build: "next build", typecheck: "tsc --noEmit" }, ...extra }, null, 2)}\n`;

const facts = (over: Partial<RepoFacts> = {}): RepoFacts => ({
  defaultBranch: "main",
  rootFiles: ["package.json", "pnpm-lock.yaml", "tsconfig.json"],
  githubFiles: [],
  hasCiWorkflow: false,
  packageJsonText: pkg(),
  pnpmVersion: "10.34.9",
  ...over,
});

describe("renovate config", () => {
  it("groups and automerges minor/patch, never majors, weekly lockfile maintenance, security label", () => {
    const cfg = renovateConfig();
    const minorPatch = cfg.packageRules.find((r) => r.matchUpdateTypes.includes("minor"))!;
    expect(minorPatch).toMatchObject({ automerge: true, groupName: "all non-major dependencies" });
    expect(minorPatch.matchUpdateTypes).toEqual(["minor", "patch"]);
    const major = cfg.packageRules.find((r) => r.matchUpdateTypes.includes("major"))!;
    expect(major.automerge).toBe(false);
    expect(cfg.lockFileMaintenance).toEqual({ enabled: true, schedule: ["before 6am on monday"] });
    expect(cfg.vulnerabilityAlerts.labels).toEqual(["security"]);
    expect(cfg.ignoreTests).toBe(false);
  });
});

describe("ci workflow", () => {
  it("installs with a frozen lockfile, type-checks and builds", () => {
    const yml = ciWorkflow({ defaultBranch: "main", nodeVersionFile: null, typecheck: { kind: "script", script: "typecheck" }, hasBuildScript: true });
    expect(yml).toContain("pnpm install --frozen-lockfile");
    expect(yml).toContain("run: pnpm run typecheck");
    expect(yml).toContain("run: pnpm run build");
    expect(yml).toContain('branches: ["main"]');
    expect(yml).toContain("permissions:\n  contents: read");
    expect(yml).toContain("name: Build");
  });

  it("falls back to tsc and honours .nvmrc", () => {
    const yml = ciWorkflow({ defaultBranch: "trunk", nodeVersionFile: ".nvmrc", typecheck: { kind: "tsc" }, hasBuildScript: false });
    expect(yml).toContain("pnpm exec tsc --noEmit");
    expect(yml).toContain("node-version-file: .nvmrc");
    expect(yml).not.toContain("pnpm run build");
  });
});

describe("addPackageManager", () => {
  it("adds the field and keeps indentation and trailing newline", () => {
    const tabbed = '{\n\t"name": "x"\n}\n';
    expect(addPackageManager(tabbed, "pnpm@10.34.9")).toBe('{\n\t"name": "x",\n\t"packageManager": "pnpm@10.34.9"\n}\n');
  });

  it("returns null when already present", () => {
    expect(addPackageManager(pkg({ packageManager: "pnpm@9.0.0" }), "pnpm@10.0.0")).toBeNull();
  });
});

describe("planOnboarding", () => {
  it("plans all three changes for a plain pnpm repo", () => {
    const plan = planOnboarding(facts());
    expect(plan.files.map((f) => f.path)).toEqual(["renovate.json", ".github/workflows/ci.yml", "package.json"]);
    expect(plan.files.find((f) => f.path === "package.json")!.content).toContain('"packageManager": "pnpm@10.34.9"');
    expect(plan.files.find((f) => f.isWorkflow)?.path).toBe(".github/workflows/ci.yml");
  });

  it("skips what already exists", () => {
    const plan = planOnboarding(
      facts({ githubFiles: ["renovate.json"], hasCiWorkflow: true, packageJsonText: pkg({ packageManager: "pnpm@9.15.0" }) }),
    );
    expect(plan.files).toEqual([]);
    expect(plan.skipped.map((s) => s.title)).toEqual(["Renovate config", "CI workflow", "packageManager field"]);
  });

  it("detects a renovate key in package.json", () => {
    const plan = planOnboarding(facts({ packageJsonText: pkg({ renovate: { extends: ["config:base"] } }) }));
    expect(plan.files.some((f) => f.path === "renovate.json")).toBe(false);
  });

  it("does not add pnpm CI to npm or yarn repos", () => {
    const plan = planOnboarding(facts({ rootFiles: ["package.json", "package-lock.json"] }));
    expect(plan.files.map((f) => f.path)).toEqual(["renovate.json"]);
    expect(plan.skipped.find((s) => s.title === "CI workflow")!.reason).toContain("npm");
  });

  it("only adds renovate.json to non-JS repos", () => {
    const plan = planOnboarding(facts({ rootFiles: ["go.mod"], packageJsonText: null }));
    expect(plan.files.map((f) => f.path)).toEqual(["renovate.json"]);
  });

  it("never targets the default branch in the PR body and explains branch protection", () => {
    const plan = planOnboarding(facts());
    const body = onboardingPrBody(plan, { repoHtmlUrl: "https://github.com/a/b", defaultBranch: "main", workflowSkipped: true });
    expect(body).toContain("https://github.com/a/b/settings/branches");
    expect(body).toContain("Require status checks to pass before merging");
    expect(body).toContain("Workflows");
  });
});
