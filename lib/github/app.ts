import "server-only";
import { App, Octokit } from "octokit";
import { cached } from "@/lib/cache";
import { getGithubConfig, getSettings } from "@/lib/config";
import { logWarn } from "@/lib/log";

export type InstallationOctokit = InstanceType<typeof Octokit>;

export type RepoInfo = {
  owner: string;
  name: string;
  fullName: string;
  installationId: number;
  defaultBranch: string;
  isPrivate: boolean;
  archived: boolean;
  fork: boolean;
  htmlUrl: string;
  pushedAt: string | null;
};

export type InstallationInfo = {
  id: number;
  account: string;
  accountType: string;
  htmlUrl: string;
  suspended: boolean;
  permissions: Record<string, string>;
  repositorySelection: string;
};

export type AppInfo = {
  slug: string;
  name: string;
  htmlUrl: string;
  installUrl: string;
  permissions: Record<string, string>;
};

/**
 * Octokit with sensible rate-limit handling: wait and retry once for short
 * waits, otherwise fail fast so the UI can explain what happened.
 */
const PatchboardOctokit = Octokit.defaults({
  userAgent: "patchboard",
  throttle: {
    onRateLimit: (retryAfter: number, options: { method: string; url: string }, _o: unknown, retryCount: number) => {
      logWarn("github", `rate limit hit for ${options.method} ${options.url}, retry after ${retryAfter}s`);
      return retryCount < 1 && retryAfter <= 30;
    },
    onSecondaryRateLimit: (retryAfter: number, options: { method: string; url: string }, _o: unknown, retryCount: number) => {
      logWarn("github", `secondary rate limit for ${options.method} ${options.url}, retry after ${retryAfter}s`);
      return retryCount < 1 && retryAfter <= 30;
    },
  },
  log: {
    debug: () => {},
    info: () => {},
    warn: (message: string) => logWarn("octokit", message),
    error: (message: string) => logWarn("octokit", message),
  },
});

const globalForApp = globalThis as unknown as { __patchboardApp?: App };

export class GithubNotConfiguredError extends Error {
  constructor(public readonly problems: string[]) {
    super("The GitHub App is not configured.");
    this.name = "GithubNotConfiguredError";
  }
}

export function githubApp(): App {
  if (globalForApp.__patchboardApp) return globalForApp.__patchboardApp;
  const config = getGithubConfig();
  if (!config.ok) throw new GithubNotConfiguredError(config.problems);
  globalForApp.__patchboardApp = new App({
    appId: config.appId,
    privateKey: config.privateKey,
    // GITHUB_API_URL supports GitHub Enterprise Server.
    Octokit: config.apiUrl ? PatchboardOctokit.defaults({ baseUrl: config.apiUrl }) : PatchboardOctokit,
  });
  return globalForApp.__patchboardApp;
}

export async function getAppInfo(): Promise<AppInfo> {
  return cached("gh:app", 3600, async () => {
    const { data } = await githubApp().octokit.request("GET /app");
    if (!data) throw new Error("GitHub returned no App data.");
    const slug = data.slug ?? "";
    return {
      slug,
      name: data.name,
      htmlUrl: data.html_url,
      installUrl: `${data.html_url.replace(/\/+$/, "")}/installations/new`,
      permissions: (data.permissions ?? {}) as Record<string, string>,
    };
  });
}

export async function listInstallations(): Promise<InstallationInfo[]> {
  const { cacheTtlSeconds } = getSettings();
  return cached("gh:installations", cacheTtlSeconds, async () => {
    const config = getGithubConfig();
    const owners = config.ok ? config.allowedOwners : null;
    const installations = await githubApp().octokit.paginate("GET /app/installations", { per_page: 100 });
    return installations
      .map((i) => {
        const acc = i.account as { login?: string; slug?: string; name?: string } | null;
        const account = acc?.login ?? acc?.slug ?? acc?.name ?? "unknown";
        return {
          id: i.id,
          account,
          accountType: i.target_type,
          htmlUrl: i.html_url,
          suspended: Boolean(i.suspended_at),
          permissions: (i.permissions ?? {}) as Record<string, string>,
          repositorySelection: i.repository_selection,
        };
      })
      .filter((i) => !owners || owners.has(i.account.toLowerCase()));
  });
}

export async function installationOctokit(installationId: number): Promise<InstallationOctokit> {
  return (await githubApp().getInstallationOctokit(installationId)) as unknown as InstallationOctokit;
}

/** Every non-archived repository the App can see, across allowed installations. */
export async function listRepos(): Promise<RepoInfo[]> {
  const { cacheTtlSeconds } = getSettings();
  return cached("gh:repos", cacheTtlSeconds, async () => {
    const installations = (await listInstallations()).filter((i) => !i.suspended);
    const all: RepoInfo[] = [];
    for (const inst of installations) {
      const octokit = await installationOctokit(inst.id);
      const repos = await octokit.paginate("GET /installation/repositories", { per_page: 100 });
      for (const r of repos) {
        all.push({
          owner: r.owner.login,
          name: r.name,
          fullName: r.full_name,
          installationId: inst.id,
          defaultBranch: r.default_branch,
          isPrivate: r.private,
          archived: r.archived,
          fork: r.fork,
          htmlUrl: r.html_url,
          pushedAt: r.pushed_at ?? null,
        });
      }
    }
    return all
      .filter((r) => !r.archived)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  });
}

/**
 * Looks a repo up among the installations Patchboard is allowed to see.
 * Returns null for anything else, so URLs can't be used to probe other repos.
 */
export async function findRepo(owner: string, name: string): Promise<RepoInfo | null> {
  const full = `${owner}/${name}`.toLowerCase();
  return (await listRepos()).find((r) => r.fullName.toLowerCase() === full) ?? null;
}
