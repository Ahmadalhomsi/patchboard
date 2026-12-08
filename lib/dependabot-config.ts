/**
 * Grouped Dependabot security updates through .github/dependabot.yml: GitHub
 * has no API for the "Grouped security updates" switch, but a config file with
 * a security-updates group does the same, per repository, in bulk.
 * https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/configure-security-updates
 */

export const DEPENDABOT_CONFIG_PATHS = [".github/dependabot.yml", ".github/dependabot.yaml"];

/** Root files that tell which Dependabot ecosystem a repository uses. */
const ECOSYSTEM_BY_FILE: Record<string, string> = {
  "package.json": "npm",
  "requirements.txt": "pip",
  "pyproject.toml": "pip",
  Pipfile: "pip",
  "setup.py": "pip",
  "composer.json": "composer",
  "go.mod": "gomod",
  Gemfile: "bundler",
  "Cargo.toml": "cargo",
  "pom.xml": "maven",
  "build.gradle": "gradle",
  "build.gradle.kts": "gradle",
  "pubspec.yaml": "pub",
  "mix.exs": "mix",
};

/** Ecosystems to configure, from the root file names (and whether .github/workflows exists). */
export function detectEcosystems(rootFiles: string[], hasWorkflows: boolean): string[] {
  const found = new Set<string>();
  for (const f of rootFiles) {
    const eco = ECOSYSTEM_BY_FILE[f];
    if (eco) found.add(eco);
  }
  if (hasWorkflows) found.add("github-actions");
  return [...found];
}

/** Whether a dependabot.yml already groups security updates. */
export function groupsSecurityUpdates(config: string): boolean {
  return /applies-to:\s*["']?security-updates/.test(config);
}

export function groupedSecurityConfig(ecosystems: string[]): string {
  const entries = ecosystems.map((eco) =>
    [
      `  - package-ecosystem: "${eco}"`,
      `    directory: "/"`,
      `    schedule:`,
      `      interval: "weekly"`,
      `    # 0 = no routine version-update PRs; security fixes are still opened.`,
      `    open-pull-requests-limit: 0`,
      `    groups:`,
      `      security-fixes:`,
      `        applies-to: security-updates`,
      `        patterns:`,
      `          - "*"`,
    ].join("\n"),
  );
  return [
    "# Added by Patchboard: Dependabot puts all security fixes for each package",
    "# manager into one pull request, instead of one pull request per package.",
    "# Version updates stay off. Delete this file to go back to GitHub's defaults.",
    "version: 2",
    "updates:",
    ...entries,
    "",
  ].join("\n");
}
