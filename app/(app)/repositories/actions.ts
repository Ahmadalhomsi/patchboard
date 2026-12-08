"use server";

import { revalidatePath } from "next/cache";
import {
  dependabotReposSchema,
  describeEnableResults,
  enableDependabotSchema,
  type DependabotStatus,
  type EnableResult,
} from "@/lib/dependabot";
import { listRepos } from "@/lib/github/app";
import {
  dependabotManager,
  enableDependabot,
  getDependabotStatuses,
  groupDependabot,
} from "@/lib/github/dependabot-settings";
import { toFriendlyError } from "@/lib/github/errors";
import { logError } from "@/lib/log";
import { readLimiter } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { describePrefsChange, prefKey, savePrefsSchema } from "@/lib/repo-prefs";
import { getBoardPrefs, saveBoardPrefs } from "@/lib/repo-settings";
import { runWriteAction, UserFacingError, type ActionResult } from "@/lib/write-action";

/** Saves which repositories are tracked and their priority (audited). */
export async function saveRepoPrefsAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  return runWriteAction({
    action: "repos.preferences",
    schema: savePrefsSchema,
    input,
    describe: (i) => ({ target: `${i.repos.filter((r) => r.tracked).length} of ${i.repos.length} repositories` }),
    run: async (i, user) => {
      // Only accept repositories the GitHub App can actually see.
      const known = new Set((await listRepos()).map((r) => prefKey(r.fullName)));
      const repos = i.repos.filter((r) => known.has(prefKey(r.fullName)));
      if (repos.length === 0 && i.repos.length > 0) {
        throw new UserFacingError("None of these repositories are visible to the GitHub App any more. Refresh the page.");
      }
      const before = await getBoardPrefs();
      if (!before.available) {
        throw new UserFacingError("Patchboard couldn't reach its database, so nothing was saved.");
      }
      const next = { trackNewRepos: i.trackNewRepos, repos };
      const { summary } = describePrefsChange(before, next);
      await saveBoardPrefs(next, user.email);
      revalidatePath("/", "layout");
      return { data: { message: summary }, detail: summary };
    },
  });
}

async function knownRepos(names: string[]) {
  const wanted = new Set(names.map(prefKey));
  return (await listRepos()).filter((r) => wanted.has(prefKey(r.fullName)));
}

/** Read-only: whether Dependabot is on for these repositories. No audit row needed. */
export async function getDependabotStatusAction(input: unknown): Promise<ActionResult<DependabotStatus[]>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has ended. Please sign in again." };
  if (!readLimiter().check(`dependabot-status:${user.email}`).ok) {
    return { ok: false, error: "Too many requests. Wait a minute and try again." };
  }
  const parsed = dependabotReposSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That request wasn't valid." };
  try {
    return { ok: true, data: await getDependabotStatuses(await knownRepos(parsed.data.repos)) };
  } catch (err) {
    logError("dependabot status", err);
    return { ok: false, error: toFriendlyError(err).message };
  }
}

/** Turns on Dependabot alerts and security updates for the chosen repositories (audited). */
export async function enableDependabotAction(
  input: unknown,
): Promise<ActionResult<{ message: string; results: EnableResult[] }>> {
  return runWriteAction({
    action: "repos.dependabot",
    schema: enableDependabotSchema,
    input,
    describe: (i) => ({ target: `${i.repos.length} ${i.repos.length === 1 ? "repository" : "repositories"}` }),
    run: async (i) => {
      const repos = await knownRepos(i.repos);
      if (repos.length === 0) throw new UserFacingError("The GitHub App can't see these repositories. Refresh the page.");
      const manager = await dependabotManager();
      if (!manager) {
        throw new UserFacingError(
          "Turning on Dependabot needs admin rights on the repositories. Give GITHUB_USER_TOKEN “Administration: Read and write” (see Setup).",
        );
      }
      const results = await enableDependabot(repos, { group: i.group });
      const message = describeEnableResults(results, manager.kind === "token" ? `as @${manager.login}` : "with the GitHub App");
      revalidatePath("/", "layout");
      if (results.every((r) => !r.ok)) throw new UserFacingError(message);
      return { data: { message, results }, detail: message };
    },
  });
}

/**
 * Groups Dependabot fix PRs (one per package manager) by adding
 * .github/dependabot.yml to each repository. Only needs the App's Contents
 * permission. Audited.
 */
export async function groupDependabotAction(
  input: unknown,
): Promise<ActionResult<{ message: string; results: EnableResult[] }>> {
  return runWriteAction({
    action: "repos.dependabot-group",
    schema: dependabotReposSchema,
    input,
    describe: (i) => ({ target: `${i.repos.length} ${i.repos.length === 1 ? "repository" : "repositories"}` }),
    run: async (i) => {
      const repos = await knownRepos(i.repos);
      if (repos.length === 0) throw new UserFacingError("The GitHub App can't see these repositories. Refresh the page.");
      const results = await groupDependabot(repos);
      const message = describeEnableResults(results, "added .github/dependabot.yml", "Grouped fix PRs for");
      revalidatePath("/", "layout");
      if (results.every((r) => !r.ok)) throw new UserFacingError(message);
      return { data: { message, results }, detail: message };
    },
  });
}
