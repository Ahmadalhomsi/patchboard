"use server";

import { revalidatePath } from "next/cache";
import { findRepo } from "@/lib/github/app";
import { askBot } from "@/lib/github/bot-commands";
import { toFriendlyError } from "@/lib/github/errors";
import { mergeUpdatePr } from "@/lib/github/merge";
import { executeOnboarding, previewOnboarding, type OnboardingPreview } from "@/lib/github/onboarding";
import { logError } from "@/lib/log";
import { readLimiter } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { botCommandInputSchema, mergeInputSchema, repoRefSchema } from "@/lib/validation";
import { runWriteAction, UserFacingError, type ActionResult } from "@/lib/write-action";

async function repoOrThrow(owner: string, name: string) {
  const repo = await findRepo(owner, name);
  if (!repo) throw new UserFacingError("Patchboard's GitHub App can't see this repository.");
  return repo;
}

export async function mergePrAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  return runWriteAction({
    action: "pr.merge",
    schema: mergeInputSchema,
    input,
    describe: (i) => ({ repo: `${i.owner}/${i.repo}`, target: `PR #${i.number}` }),
    run: async (i) => {
      const repo = await repoOrThrow(i.owner, i.repo);
      const result = await mergeUpdatePr(repo, i.number, i.headSha);
      revalidatePath(`/repos/${repo.owner}/${repo.name}`);
      revalidatePath("/");
      return { data: { message: result.message }, detail: `${result.message} “${result.title}”` };
    },
  });
}

/** Asks Renovate or Dependabot to rebase or recreate one of its PRs. */
export async function askBotAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  return runWriteAction({
    action: "pr.bot-command",
    schema: botCommandInputSchema,
    input,
    describe: (i) => ({ repo: `${i.owner}/${i.repo}`, target: `PR #${i.number}` }),
    run: async (i) => {
      const repo = await repoOrThrow(i.owner, i.repo);
      const result = await askBot(repo, i.number, i.command);
      revalidatePath(`/repos/${repo.owner}/${repo.name}`);
      return {
        data: { message: result.message },
        detail: `Asked ${result.bot === "renovate" ? "Renovate" : "Dependabot"} to ${i.command} “${result.title}”`,
      };
    },
  });
}

/** Read-only: shows exactly what "Onboard repo" would add. No audit row needed. */
export async function previewOnboardingAction(input: unknown): Promise<ActionResult<OnboardingPreview>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has ended. Please sign in again." };
  if (!readLimiter().check(`preview:${user.email}`).ok) {
    return { ok: false, error: "Too many requests. Wait a minute and try again." };
  }
  const parsed = repoRefSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That request wasn't valid." };
  try {
    const repo = await repoOrThrow(parsed.data.owner, parsed.data.repo);
    return { ok: true, data: await previewOnboarding(repo) };
  } catch (err) {
    if (err instanceof UserFacingError) return { ok: false, error: err.message };
    logError("onboarding preview", err);
    return { ok: false, error: toFriendlyError(err).message };
  }
}

export async function onboardRepoAction(
  input: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof executeOnboarding>>>> {
  return runWriteAction({
    action: "repo.onboard",
    schema: repoRefSchema,
    input,
    describe: (i) => ({ repo: `${i.owner}/${i.repo}`, target: "Onboarding PR" }),
    run: async (i) => {
      const repo = await repoOrThrow(i.owner, i.repo);
      const result = await executeOnboarding(repo);
      revalidatePath(`/repos/${repo.owner}/${repo.name}`);
      return {
        data: result,
        detail: `Opened PR #${result.prNumber} adding ${result.files.join(", ")}${
          result.workflowSkipped ? " (CI workflow skipped: missing Workflows permission)" : ""
        }.`,
      };
    },
  });
}
