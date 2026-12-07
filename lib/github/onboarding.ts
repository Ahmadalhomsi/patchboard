import "server-only";
import { invalidate } from "@/lib/cache";
import { getSettings } from "@/lib/config";
import { UserFacingError } from "@/lib/write-action";
import { installationOctokit, type InstallationOctokit, type RepoInfo } from "./app";
import { toFriendlyError } from "./errors";
import {
  branchProtectionHelp,
  CI_WORKFLOW_PATH,
  ONBOARDING_BRANCH_PREFIX,
  onboardingPrBody,
  planOnboarding,
  type OnboardingPlan,
  type PlannedFile,
  type RepoFacts,
} from "./onboarding-files";

export type OnboardingPreview = {
  plan: OnboardingPlan;
  existingPr: { number: number; htmlUrl: string } | null;
  defaultBranch: string;
  protection: ReturnType<typeof branchProtectionHelp>;
};

async function listDir(octokit: InstallationOctokit, repo: RepoInfo, path: string): Promise<string[] | null> {
  try {
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", {
      owner: repo.owner,
      repo: repo.name,
      path,
      ref: repo.defaultBranch,
    });
    return Array.isArray(data) ? data.map((e) => e.name) : null;
  } catch (err) {
    if (toFriendlyError(err).kind === "not-found") return null;
    throw err;
  }
}

async function readFile(octokit: InstallationOctokit, repo: RepoInfo, path: string): Promise<string | null> {
  try {
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", {
      owner: repo.owner,
      repo: repo.name,
      path,
      ref: repo.defaultBranch,
    });
    if (Array.isArray(data) || data.type !== "file" || !("content" in data)) return null;
    return Buffer.from(data.content, "base64").toString("utf8");
  } catch (err) {
    if (toFriendlyError(err).kind === "not-found") return null;
    throw err;
  }
}

async function gatherFacts(octokit: InstallationOctokit, repo: RepoInfo): Promise<RepoFacts> {
  const rootFiles = await listDir(octokit, repo, "");
  if (rootFiles === null) throw new UserFacingError("This repository is empty, so there's nothing to onboard yet.");
  const [githubFiles, workflows, packageJsonText] = await Promise.all([
    rootFiles.includes(".github") ? listDir(octokit, repo, ".github") : Promise.resolve([]),
    rootFiles.includes(".github") ? listDir(octokit, repo, ".github/workflows") : Promise.resolve([]),
    rootFiles.includes("package.json") ? readFile(octokit, repo, "package.json") : Promise.resolve(null),
  ]);
  return {
    defaultBranch: repo.defaultBranch,
    rootFiles,
    githubFiles: githubFiles ?? [],
    hasCiWorkflow: (workflows ?? []).includes("ci.yml"),
    packageJsonText,
    pnpmVersion: getSettings().onboardPnpmVersion,
  };
}

async function findOpenOnboardingPr(octokit: InstallationOctokit, repo: RepoInfo) {
  const pulls = await octokit.paginate("GET /repos/{owner}/{repo}/pulls", {
    owner: repo.owner,
    repo: repo.name,
    state: "open",
    per_page: 100,
  });
  const pr = pulls.find((p) => p.head.ref.startsWith(ONBOARDING_BRANCH_PREFIX));
  return pr ? { number: pr.number, htmlUrl: pr.html_url } : null;
}

export async function previewOnboarding(repo: RepoInfo): Promise<OnboardingPreview> {
  const octokit = await installationOctokit(repo.installationId);
  const [facts, existingPr] = await Promise.all([gatherFacts(octokit, repo), findOpenOnboardingPr(octokit, repo)]);
  return {
    plan: planOnboarding(facts),
    existingPr,
    defaultBranch: repo.defaultBranch,
    protection: branchProtectionHelp(repo.htmlUrl, repo.defaultBranch),
  };
}

function branchName(now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
  return `${ONBOARDING_BRANCH_PREFIX}${stamp}`;
}

async function createBranchWithFiles(
  octokit: InstallationOctokit,
  repo: RepoInfo,
  baseSha: string,
  baseTreeSha: string,
  files: PlannedFile[],
  branch: string,
) {
  const owner = repo.owner;
  const name = repo.name;
  const { data: tree } = await octokit.request("POST /repos/{owner}/{repo}/git/trees", {
    owner,
    repo: name,
    base_tree: baseTreeSha,
    tree: files.map((f) => ({ path: f.path, mode: "100644" as const, type: "blob" as const, content: f.content })),
  });
  const { data: commit } = await octokit.request("POST /repos/{owner}/{repo}/git/commits", {
    owner,
    repo: name,
    message: `chore: set up Renovate and CI (via Patchboard)\n\n${files.map((f) => `- ${f.path}`).join("\n")}`,
    tree: tree.sha,
    parents: [baseSha],
  });
  await octokit.request("POST /repos/{owner}/{repo}/git/refs", {
    owner,
    repo: name,
    ref: `refs/heads/${branch}`,
    sha: commit.sha,
  });
}

/**
 * Opens the onboarding PR. Only ever creates a NEW branch named
 * patchboard/onboarding-*; it never writes to the default branch.
 */
export async function executeOnboarding(repo: RepoInfo): Promise<{
  prNumber: number;
  prUrl: string;
  files: string[];
  workflowSkipped: boolean;
  workflowContent: string | null;
}> {
  const octokit = await installationOctokit(repo.installationId);
  const existing = await findOpenOnboardingPr(octokit, repo);
  if (existing) {
    throw new UserFacingError(`An onboarding PR is already open: #${existing.number}. Review or close it first.`);
  }

  const plan = planOnboarding(await gatherFacts(octokit, repo));
  if (plan.files.length === 0) throw new UserFacingError("This repository is already onboarded. Nothing to add.");

  const branch = branchName();
  if (!branch.startsWith(ONBOARDING_BRANCH_PREFIX) || branch === repo.defaultBranch) {
    throw new UserFacingError("Refusing to write to this branch.");
  }

  const { data: ref } = await octokit.request("GET /repos/{owner}/{repo}/git/ref/{ref}", {
    owner: repo.owner,
    repo: repo.name,
    ref: `heads/${repo.defaultBranch}`,
  });
  const baseSha = ref.object.sha;
  const { data: baseCommit } = await octokit.request("GET /repos/{owner}/{repo}/git/commits/{commit_sha}", {
    owner: repo.owner,
    repo: repo.name,
    commit_sha: baseSha,
  });

  let files = plan.files;
  let workflowSkipped = false;
  try {
    await createBranchWithFiles(octokit, repo, baseSha, baseCommit.tree.sha, files, branch);
  } catch (err) {
    const message = (err as { message?: string }).message ?? "";
    const hasWorkflow = files.some((f) => f.isWorkflow);
    if (!hasWorkflow || !/workflow/i.test(message)) throw err;
    // The App lacks the "Workflows" permission: open the PR without the CI file.
    files = files.filter((f) => !f.isWorkflow);
    workflowSkipped = true;
    if (files.length === 0) {
      throw new UserFacingError(
        "The only thing left to add is the CI workflow, and the GitHub App needs the “Workflows” permission to add it.",
      );
    }
    await createBranchWithFiles(octokit, repo, baseSha, baseCommit.tree.sha, files, branch);
  }

  const { data: pr } = await octokit.request("POST /repos/{owner}/{repo}/pulls", {
    owner: repo.owner,
    repo: repo.name,
    head: branch,
    base: repo.defaultBranch,
    title: "Set up automatic dependency updates (Renovate + CI)",
    body: onboardingPrBody(
      { ...plan, files },
      { repoHtmlUrl: repo.htmlUrl, defaultBranch: repo.defaultBranch, workflowSkipped },
    ),
  });

  invalidate(`gh:overview:${repo.fullName.toLowerCase()}`);
  invalidate(`gh:detail:${repo.fullName.toLowerCase()}`);

  return {
    prNumber: pr.number,
    prUrl: pr.html_url,
    files: files.map((f) => f.path),
    workflowSkipped,
    workflowContent: workflowSkipped ? (plan.files.find((f) => f.path === CI_WORKFLOW_PATH)?.content ?? null) : null,
  };
}
