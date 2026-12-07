"use server";

import { revalidatePath } from "next/cache";
import { listRepos } from "@/lib/github/app";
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
