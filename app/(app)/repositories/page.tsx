import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, ErrorPanel } from "@/components/empty-state";
import { RepoManager, type ManagedRepo } from "@/components/repo-manager";
import { getGithubConfig } from "@/lib/config";
import { listRepos, GithubNotConfiguredError } from "@/lib/github/app";
import { toFriendlyError } from "@/lib/github/errors";
import { logError } from "@/lib/log";
import { resolvePref } from "@/lib/repo-prefs";
import { getBoardPrefs } from "@/lib/repo-settings";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Repositories" };

export default async function RepositoriesPage() {
  await requireUser();

  if (!(await getGithubConfig()).ok) {
    return (
      <EmptyState
        title="Connect GitHub first"
        actions={
          <Link href="/setup" className="pb-btn pb-btn-primary">
            Connect GitHub
          </Link>
        }
      >
        Once the GitHub App is connected, every repository it can see is listed here.
      </EmptyState>
    );
  }

  let repos: ManagedRepo[];
  let trackNewRepos: boolean;
  let databaseAvailable: boolean;
  try {
    const [all, prefs] = await Promise.all([listRepos(), getBoardPrefs()]);
    trackNewRepos = prefs.trackNewRepos;
    databaseAvailable = prefs.available;
    repos = all.map((r) => {
      const pref = resolvePref(prefs, r.fullName);
      return {
        fullName: r.fullName,
        owner: r.owner,
        name: r.name,
        isPrivate: r.isPrivate,
        fork: r.fork,
        pushedAt: r.pushedAt,
        tracked: pref.tracked,
        priority: pref.priority,
        // "New" only matters once the user has saved preferences at least once.
        isNew: pref.isNew && prefs.repos.size > 0,
      };
    });
  } catch (err) {
    if (!(err instanceof GithubNotConfiguredError)) logError("repositories", err);
    return <ErrorPanel title="Couldn't load your repositories" message={toFriendlyError(err).message} />;
  }

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Repositories</h1>
        <p className="mt-1 max-w-2xl text-fg-muted">
          Choose which repositories appear on the board and which come first. Ignored repositories aren&apos;t
          checked at all, so the board also loads faster. Archived repositories are always left out.
        </p>
      </div>
      <RepoManager repos={repos} trackNewRepos={trackNewRepos} databaseAvailable={databaseAvailable} />
    </div>
  );
}
