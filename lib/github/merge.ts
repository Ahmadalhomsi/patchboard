import "server-only";
import { invalidate } from "@/lib/cache";
import { UserFacingError } from "@/lib/write-action";
import { installationOctokit, type RepoInfo } from "./app";
import { allChecksPassed, summarizeCheckRuns } from "./health";
import { isBotCommit, mergeReadiness } from "./merge-rules";
import { detectBot } from "./risk";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Merges an update PR after re-verifying everything server-side. Never trusts
 * what the browser says about the PR's state.
 */
export async function mergeUpdatePr(
  repo: RepoInfo,
  number: number,
  expectedHeadSha: string,
): Promise<{ message: string; title: string; mergeSha: string }> {
  const octokit = await installationOctokit(repo.installationId);
  const params = { owner: repo.owner, repo: repo.name, pull_number: number };

  let { data: pr } = await octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", params);
  if (pr.mergeable === null) {
    // GitHub computes mergeability in the background; give it a moment.
    await sleep(1500);
    ({ data: pr } = await octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", params));
  }

  if (pr.state !== "open" || pr.merged) throw new UserFacingError("This PR is no longer open.");
  if (!detectBot(pr.user?.login ?? "", pr.head.ref, pr.head.repo?.full_name, repo.fullName)) {
    throw new UserFacingError("Patchboard only merges Renovate and Dependabot update PRs.");
  }
  if (pr.head.sha !== expectedHeadSha) {
    throw new UserFacingError(
      "This PR got new commits since you loaded the page. Refresh and review it again before merging.",
    );
  }

  // A bot PR someone else committed to is no longer "just an update".
  const commits = await octokit.paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/commits", { ...params, per_page: 100 });
  const bot = detectBot(pr.user?.login ?? "", pr.head.ref, pr.head.repo?.full_name, repo.fullName);
  const foreign = commits.filter((c) => !isBotCommit(bot ?? "other", c.author?.login, c.commit.author?.name)).length;

  const runs = await octokit.paginate("GET /repos/{owner}/{repo}/commits/{ref}/check-runs", {
    owner: repo.owner,
    repo: repo.name,
    ref: pr.head.sha,
    per_page: 100,
    filter: "latest",
  });
  const simplified = runs.map((r) => ({ name: r.name, status: r.status, conclusion: r.conclusion ?? null }));
  const readiness = mergeReadiness({
    draft: Boolean(pr.draft),
    checks: summarizeCheckRuns(simplified),
    mergeableState: pr.mergeable_state,
    foreignCommits: foreign,
  });
  if (!readiness.canMerge || !allChecksPassed(simplified)) {
    throw new UserFacingError(`Not merged: ${readiness.reason}`);
  }

  const { data: repoData } = await octokit.request("GET /repos/{owner}/{repo}", {
    owner: repo.owner,
    repo: repo.name,
  });
  const method = repoData.allow_squash_merge
    ? "squash"
    : repoData.allow_merge_commit
      ? "merge"
      : repoData.allow_rebase_merge
        ? "rebase"
        : null;
  if (!method) throw new UserFacingError("This repository doesn't allow merging pull requests through the API.");

  const { data: result } = await octokit.request("PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge", {
    ...params,
    // GitHub refuses the merge if the PR head moved after our checks.
    sha: expectedHeadSha,
    merge_method: method,
  });
  if (!result.merged) throw new UserFacingError(result.message || "GitHub didn't merge the PR.");

  invalidate(`gh:overview:${repo.fullName.toLowerCase()}`);
  invalidate(`gh:detail:${repo.fullName.toLowerCase()}`);

  return {
    message: `Merged #${number} into ${pr.base.ref} (${method}).`,
    title: pr.title,
    mergeSha: result.sha,
  };
}
