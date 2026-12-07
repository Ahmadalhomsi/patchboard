import { PROJECT_URL } from "@/lib/constants";

/**
 * Pure generators for the "Onboard repo" pull request. Kept free of I/O so the
 * exact files Patchboard proposes are easy to test and review.
 */

export const RENOVATE_CONFIG_PATHS = [
  "renovate.json",
  "renovate.json5",
  ".github/renovate.json",
  ".github/renovate.json5",
  ".gitlab/renovate.json",
  ".renovaterc",
  ".renovaterc.json",
  ".renovaterc.json5",
];

export const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";
export const ONBOARDING_BRANCH_PREFIX = "patchboard/onboarding-";

export function renovateConfig() {
  return {
    $schema: "https://docs.renovatebot.com/renovate-schema.json",
    extends: ["config:recommended"],
    labels: ["dependencies"],
    // Wait a few days after a release before proposing it: broken or malicious
    // releases are usually pulled or fixed by then.
    minimumReleaseAge: "3 days",
    // Automerge only ever happens after every status check has passed.
    ignoreTests: false,
    packageRules: [
      {
        description: "Group minor and patch updates into one PR and automerge it once all checks pass (not for 0.x packages).",
        matchUpdateTypes: ["minor", "patch"],
        matchCurrentVersion: "!/^0/",
        groupName: "all non-major dependencies",
        groupSlug: "all-minor-patch",
        automerge: true,
      },
      {
        description: "Major updates can contain breaking changes: never automerge them.",
        matchUpdateTypes: ["major"],
        automerge: false,
        labels: ["dependencies", "major"],
      },
    ],
    lockFileMaintenance: {
      enabled: true,
      schedule: ["before 6am on monday"],
    },
    vulnerabilityAlerts: {
      enabled: true,
      labels: ["security"],
    },
  };
}

export function renovateJson(): string {
  return `${JSON.stringify(renovateConfig(), null, 2)}\n`;
}

export type TypecheckStep = { kind: "script"; script: string } | { kind: "tsc" } | null;

export function ciWorkflow(opts: {
  defaultBranch: string;
  nodeVersionFile: string | null;
  typecheck: TypecheckStep;
  hasBuildScript: boolean;
}): string {
  const branch = JSON.stringify(opts.defaultBranch);
  const node = opts.nodeVersionFile
    ? `          node-version-file: ${opts.nodeVersionFile}`
    : "          node-version: lts/*";
  const steps = [
    "      - uses: actions/checkout@v7",
    "      - uses: pnpm/action-setup@v6",
    "      - uses: actions/setup-node@v7",
    "        with:",
    node,
    "          cache: pnpm",
    "      - name: Install dependencies",
    "        run: pnpm install --frozen-lockfile",
  ];
  if (opts.typecheck?.kind === "script") {
    steps.push("      - name: Type-check", `        run: pnpm run ${opts.typecheck.script}`);
  } else if (opts.typecheck?.kind === "tsc") {
    steps.push("      - name: Type-check", "        run: pnpm exec tsc --noEmit");
  }
  if (opts.hasBuildScript) {
    steps.push("      - name: Build", "        run: pnpm run build");
  }

  return [
    "# Added by Patchboard. Runs on every pull request so update PRs are",
    "# only merged (by you or by Renovate's automerge) when the project still builds.",
    "name: CI",
    "",
    "on:",
    "  push:",
    `    branches: [${branch}]`,
    "  pull_request:",
    "",
    "permissions:",
    "  contents: read",
    "",
    "concurrency:",
    "  group: ci-${{ github.ref }}",
    "  cancel-in-progress: true",
    "",
    "jobs:",
    "  build:",
    "    name: Build",
    "    runs-on: ubuntu-latest",
    "    timeout-minutes: 20",
    "    steps:",
    ...steps,
    "",
  ].join("\n");
}

/** Returns the updated package.json text, or null if packageManager is already set. */
export function addPackageManager(packageJsonText: string, packageManager: string): string | null {
  const pkg = JSON.parse(packageJsonText) as Record<string, unknown>;
  if (typeof pkg.packageManager === "string" && pkg.packageManager.length > 0) return null;
  const indentMatch = packageJsonText.match(/^([ \t]+)"/m);
  const indent = indentMatch ? indentMatch[1] : "  ";
  const trailingNewline = packageJsonText.endsWith("\n");
  const updated = JSON.stringify({ ...pkg, packageManager }, null, indent);
  return trailingNewline ? `${updated}\n` : updated;
}

export function detectTypecheck(scripts: Record<string, unknown>, hasTsconfig: boolean): TypecheckStep {
  for (const name of ["typecheck", "type-check", "check-types", "types:check", "tsc"]) {
    if (typeof scripts[name] === "string") return { kind: "script", script: name };
  }
  return hasTsconfig ? { kind: "tsc" } : null;
}

export type RepoFacts = {
  defaultBranch: string;
  rootFiles: string[];
  githubFiles: string[];
  hasCiWorkflow: boolean;
  packageJsonText: string | null;
  pnpmVersion: string;
};

export type PlannedFile = {
  path: string;
  content: string;
  action: "create" | "update";
  title: string;
  description: string;
  isWorkflow: boolean;
};

export type OnboardingPlan = {
  files: PlannedFile[];
  skipped: { title: string; reason: string }[];
  warnings: string[];
};

export function planOnboarding(facts: RepoFacts): OnboardingPlan {
  const files: PlannedFile[] = [];
  const skipped: OnboardingPlan["skipped"] = [];
  const warnings: string[] = [];
  const root = new Set(facts.rootFiles);
  const github = new Set(facts.githubFiles.map((f) => `.github/${f}`));

  let pkg: Record<string, unknown> | null = null;
  if (facts.packageJsonText) {
    try {
      pkg = JSON.parse(facts.packageJsonText) as Record<string, unknown>;
    } catch {
      warnings.push("package.json isn't valid JSON, so Patchboard won't touch it or add CI.");
    }
  }

  // 1) Renovate config
  const existingRenovate =
    RENOVATE_CONFIG_PATHS.find((p) => root.has(p) || github.has(p)) ??
    (pkg && "renovate" in pkg ? "package.json (\"renovate\" key)" : null);
  if (existingRenovate) {
    skipped.push({ title: "Renovate config", reason: `Already configured in ${existingRenovate}.` });
  } else {
    files.push({
      path: "renovate.json",
      content: renovateJson(),
      action: "create",
      title: "Renovate config",
      description:
        "Groups minor and patch updates into one PR that merges itself once all checks pass. Major updates always wait for you. Refreshes the lockfile every Monday and labels security fixes “security”.",
      isWorkflow: false,
    });
  }

  // Package manager detection
  const usesPnpm = root.has("pnpm-lock.yaml");
  const otherLock = root.has("package-lock.json")
    ? "npm"
    : root.has("yarn.lock")
      ? "Yarn"
      : root.has("bun.lockb") || root.has("bun.lock")
        ? "Bun"
        : null;
  const declaredPm = pkg && typeof pkg.packageManager === "string" ? pkg.packageManager : null;
  const pmIsPnpm = declaredPm ? declaredPm.startsWith("pnpm@") : usesPnpm;

  // 2) CI workflow
  if (!pkg) {
    skipped.push({
      title: "CI workflow",
      reason: facts.packageJsonText ? "package.json couldn't be read." : "No package.json at the repository root.",
    });
  } else if (facts.hasCiWorkflow) {
    skipped.push({ title: "CI workflow", reason: `${CI_WORKFLOW_PATH} already exists.` });
  } else if (!usesPnpm || !pmIsPnpm) {
    skipped.push({
      title: "CI workflow",
      reason: otherLock
        ? `This repo uses ${otherLock}; Patchboard's CI template is for pnpm.`
        : "No pnpm-lock.yaml found. Run `pnpm install`, commit the lockfile, then onboard again to add CI.",
    });
  } else {
    const scripts = (pkg.scripts ?? {}) as Record<string, unknown>;
    const typecheck = detectTypecheck(scripts, root.has("tsconfig.json"));
    const hasBuildScript = typeof scripts.build === "string";
    const nodeVersionFile = root.has(".nvmrc") ? ".nvmrc" : root.has(".node-version") ? ".node-version" : null;
    if (!typecheck) warnings.push("No TypeScript setup found, so CI skips the type-check step.");
    if (!hasBuildScript) warnings.push("No \"build\" script in package.json, so CI skips the build step.");
    files.push({
      path: CI_WORKFLOW_PATH,
      content: ciWorkflow({ defaultBranch: facts.defaultBranch, nodeVersionFile, typecheck, hasBuildScript }),
      action: "create",
      title: "CI workflow",
      description:
        "A GitHub Actions check named “Build” that installs dependencies exactly as locked, type-checks and builds on every PR. Automerge waits for it.",
      isWorkflow: true,
    });
  }

  // 3) packageManager field
  if (pkg && facts.packageJsonText) {
    if (declaredPm) {
      skipped.push({ title: "packageManager field", reason: `Already set to ${declaredPm}.` });
    } else if (!usesPnpm) {
      skipped.push({ title: "packageManager field", reason: "This repo doesn't use pnpm." });
    } else {
      const updated = addPackageManager(facts.packageJsonText, `pnpm@${facts.pnpmVersion}`);
      if (updated) {
        files.push({
          path: "package.json",
          content: updated,
          action: "update",
          title: "packageManager field",
          description: `Adds "packageManager": "pnpm@${facts.pnpmVersion}" so CI, Renovate and every developer use the same pnpm version.`,
          isWorkflow: false,
        });
      }
    }
  }

  return { files, skipped, warnings };
}

export function branchProtectionHelp(repoHtmlUrl: string, defaultBranch: string) {
  return {
    url: `${repoHtmlUrl}/settings/branches`,
    rulesetUrl: `${repoHtmlUrl}/settings/rules/new?target=branch&enforcement=active`,
    steps: [
      `Open Settings → Branches (or Rules → Rulesets) and add a rule for “${defaultBranch}”.`,
      "Turn on “Require status checks to pass before merging” and select the “Build” check (it appears after CI has run once).",
      "To keep pushing straight to the branch yourself: in a ruleset, add “Repository admin” to the bypass list; in a classic rule, leave “Do not allow bypassing the above settings” off.",
      "Save. Renovate's automerge now waits for passing checks.",
    ],
  };
}

export function onboardingPrBody(plan: OnboardingPlan, opts: { repoHtmlUrl: string; defaultBranch: string; workflowSkipped: boolean }): string {
  const help = branchProtectionHelp(opts.repoHtmlUrl, opts.defaultBranch);
  const lines = [
    `This PR was opened by [Patchboard](${PROJECT_URL}) to keep this repository patched automatically.`,
    "",
    "### What it adds",
    ...plan.files.map((f) => `- **${f.title}** (\`${f.path}\`): ${f.description}`),
  ];
  if (opts.workflowSkipped) {
    lines.push(
      "",
      `> ⚠️ The CI workflow (\`${CI_WORKFLOW_PATH}\`) could not be added because the GitHub App doesn't have the **Workflows** permission. Add it by hand (Patchboard shows the file), or grant the permission and onboard again.`,
    );
  }
  if (plan.skipped.length > 0) {
    lines.push("", "### Skipped", ...plan.skipped.map((s) => `- ${s.title}: ${s.reason}`));
  }
  lines.push(
    "",
    "### After merging",
    "1. Make sure the [Renovate GitHub App](https://github.com/apps/renovate) is installed on this repository.",
    `2. Protect \`${opts.defaultBranch}\` so automerge can only happen when checks pass ([branch settings](${help.url})):`,
    ...help.steps.map((s) => `   - ${s}`),
    "",
    "Nothing was pushed to the default branch. Review the changes and merge when you're happy.",
  );
  return lines.join("\n");
}
