import "server-only";
import { Octokit } from "octokit";
import { cached, invalidate } from "@/lib/cache";
import { getGithubApiUrl, getGithubUserToken } from "@/lib/config";
import { UserFacingError } from "@/lib/write-action";
import { installationOctokit, type RepoInfo } from "./app";
import { toFriendlyError } from "./errors";
import { BOT_COMMANDS, tickRenovateRebase, type BotCommand } from "./merge-rules";
import { detectBot } from "./risk";

/**
 * Asks the bot that opened an update PR to rebuild it.
 *
 * - Dependabot: posts "@dependabot <command>" as the GITHUB_USER_TOKEN owner.
 *   Dependabot ignores commands from GitHub Apps, so the App can't do this.
 * - Renovate: ticks the "rebase/retry" box in the PR description (the App can).
 */
export async function askBot(
  repo: RepoInfo,
  number: number,
  command: BotCommand,
): Promise<{ message: string; bot: "dependabot" | "renovate"; title: string }> {
  const octokit = await installationOctokit(repo.installationId);
  const { data: pr } = await octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
    owner: repo.owner,
    repo: repo.name,
    pull_number: number,
  });
  if (pr.state !== "open" || pr.merged) throw new UserFacingError("This PR is no longer open.");
  const bot = detectBot(pr.user?.login ?? "", pr.head.ref, pr.head.repo?.full_name, repo.fullName);
  if (!bot) throw new UserFacingError("This isn't a Renovate or Dependabot PR.");
  if (!BOT_COMMANDS[bot].includes(command)) {
    throw new UserFacingError(`${bot === "renovate" ? "Renovate" : "Dependabot"} can't be asked to ${command} from here.`);
  }

  let message: string;
  if (bot === "dependabot") {
    const token = getGithubUserToken();
    if (!token) {
      throw new UserFacingError(
        "Set GITHUB_USER_TOKEN to use this button. Dependabot only listens to people, not to Patchboard's GitHub App.",
      );
    }
    const apiUrl = getGithubApiUrl();
    const user = userOctokit(token, apiUrl);
    try {
      await user.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", {
        owner: repo.owner,
        repo: repo.name,
        issue_number: number,
        body: `@dependabot ${command}`,
      });
    } catch (err) {
      const friendly = toFriendlyError(err);
      if (friendly.kind === "not-found" || friendly.kind === "permission" || friendly.kind === "auth") {
        throw new UserFacingError(
          "GitHub refused GITHUB_USER_TOKEN. Check that it hasn't expired and has “Pull requests: Read and write” for this repository.",
        );
      }
      throw err;
    }
    message =
      command === "recreate"
        ? "Asked Dependabot to recreate this PR. It takes a few minutes; press Refresh then."
        : "Asked Dependabot to rebase this PR. It takes a few minutes; press Refresh then.";
  } else {
    const next = tickRenovateRebase(pr.body);
    if (next === null) {
      throw new UserFacingError("This PR has no rebase checkbox. Open it on GitHub to see what Renovate offers.");
    }
    if (next === "already") {
      message = "Renovate was already asked to rebase this PR. It does so on its next run.";
    } else {
      await octokit.request("PATCH /repos/{owner}/{repo}/pulls/{pull_number}", {
        owner: repo.owner,
        repo: repo.name,
        pull_number: number,
        body: next,
      });
      message = "Asked Renovate to rebase this PR. It does so on its next run, usually within minutes.";
    }
  }

  invalidate(`gh:detail:${repo.fullName.toLowerCase()}`);
  return { message, bot, title: pr.title };
}

/** An Octokit that acts as the GITHUB_USER_TOKEN owner. */
export function userOctokit(token: string, apiUrl: string | undefined = getGithubApiUrl()) {
  return new Octokit({ auth: token, userAgent: "patchboard", ...(apiUrl ? { baseUrl: apiUrl } : {}) });
}

export type UserTokenStatus =
  | { state: "none" }
  | { state: "ok"; login: string }
  | { state: "invalid"; message: string };

/** Live check for the Setup page: does GITHUB_USER_TOKEN work, and whose is it? */
export async function checkUserToken(): Promise<UserTokenStatus> {
  const token = getGithubUserToken();
  if (!token) return { state: "none" };
  return cached(`gh:user-token`, 300, async (): Promise<UserTokenStatus> => {
    const apiUrl = getGithubApiUrl();
    const user = userOctokit(token, apiUrl);
    try {
      const { data } = await user.request("GET /user");
      return { state: "ok", login: data.login };
    } catch (err) {
      const friendly = toFriendlyError(err);
      return {
        state: "invalid",
        message:
          friendly.kind === "auth"
            ? "GitHub rejected this token. It may be mistyped or expired: create a new one and replace it."
            : friendly.message,
      };
    }
  });
}
