import "server-only";
import { cached, invalidate } from "@/lib/cache";
import { mapLimit } from "@/lib/concurrency";
import { getGithubUserToken } from "@/lib/config";
import type { DependabotStatus, EnableResult } from "@/lib/dependabot";
import { installationOctokit, listInstallations, type InstallationOctokit, type RepoInfo } from "./app";
import { checkUserToken, userOctokit } from "./bot-commands";
import { toFriendlyError } from "./errors";

/**
 * Reads and turns on Dependabot alerts + security updates per repository.
 * GitHub only lets repository admins change these ("Administration"
 * permission). Patchboard's App doesn't ask for that by default, so this uses
 * GITHUB_USER_TOKEN when it has it, or the App if someone granted it.
 */

type AdminClient = { via: "token" | "app"; octokit: InstallationOctokit; canWrite: boolean };

async function adminClients(repo: RepoInfo): Promise<AdminClient[]> {
  const out: AdminClient[] = [];
  const token = getGithubUserToken();
  if (token) out.push({ via: "token", octokit: userOctokit(token) as unknown as InstallationOctokit, canWrite: true });
  const inst = (await listInstallations()).find((i) => i.id === repo.installationId);
  const level = inst?.permissions.administration;
  if (level === "read" || level === "write") {
    out.push({ via: "app", octokit: await installationOctokit(repo.installationId), canWrite: level === "write" });
  }
  return out;
}

/** Who would make the change, for the page to say before anyone clicks. */
export async function dependabotManager(): Promise<{ kind: "token"; login: string } | { kind: "app" } | null> {
  const token = await checkUserToken();
  if (token.state === "ok") return { kind: "token", login: token.login };
  const installs = await listInstallations();
  if (installs.some((i) => i.permissions.administration === "write")) return { kind: "app" };
  return null;
}

const key = (repo: RepoInfo) => `gh:dependabot:${repo.fullName.toLowerCase()}`;

async function readAlertsEnabled(repo: RepoInfo): Promise<boolean | null> {
  // The App can always tell this one: listing alerts fails with a clear message when they're off.
  try {
    const octokit = await installationOctokit(repo.installationId);
    await octokit.request("GET /repos/{owner}/{repo}/dependabot/alerts", {
      owner: repo.owner,
      repo: repo.name,
      per_page: 1,
    });
    return true;
  } catch (err) {
    return toFriendlyError(err).kind === "alerts-disabled" ? false : null;
  }
}

async function readSecurityUpdates(repo: RepoInfo): Promise<{ enabled: boolean | null; paused: boolean }> {
  for (const c of await adminClients(repo)) {
    try {
      const { data } = await c.octokit.request("GET /repos/{owner}/{repo}/automated-security-fixes", {
        owner: repo.owner,
        repo: repo.name,
      });
      return { enabled: data.enabled, paused: data.paused };
    } catch (err) {
      // 404 means "not enabled" for a client that is allowed to look.
      if (toFriendlyError(err).kind === "not-found") return { enabled: false, paused: false };
    }
  }
  return { enabled: null, paused: false };
}

export async function getDependabotStatuses(repos: RepoInfo[]): Promise<DependabotStatus[]> {
  return mapLimit(repos, 8, (repo) =>
    cached(
      key(repo),
      600,
      async (): Promise<DependabotStatus> => {
        const [alerts, updates] = await Promise.all([readAlertsEnabled(repo), readSecurityUpdates(repo)]);
        return { fullName: repo.fullName, alerts, securityUpdates: updates.enabled, paused: updates.paused };
      },
      { staleSeconds: 3600 },
    ),
  );
}

const NO_PERMISSION =
  "Needs admin rights on the repository: give GITHUB_USER_TOKEN “Administration: Read and write” (see Setup).";

/** Turns on Dependabot alerts, then security updates (which need alerts). */
async function enableOne(repo: RepoInfo): Promise<EnableResult> {
  const clients = (await adminClients(repo)).filter((c) => c.canWrite);
  if (clients.length === 0) return { fullName: repo.fullName, ok: false, error: NO_PERMISSION };
  let lastError = NO_PERMISSION;
  for (const c of clients) {
    const params = { owner: repo.owner, repo: repo.name };
    try {
      await c.octokit.request("PUT /repos/{owner}/{repo}/vulnerability-alerts", params);
      await c.octokit.request("PUT /repos/{owner}/{repo}/automated-security-fixes", params);
      return { fullName: repo.fullName, ok: true };
    } catch (err) {
      const friendly = toFriendlyError(err);
      lastError =
        friendly.kind === "permission" || friendly.kind === "not-found" || friendly.kind === "auth"
          ? c.via === "token"
            ? "GitHub refused: GITHUB_USER_TOKEN needs “Administration: Read and write” on this repository."
            : NO_PERMISSION
          : friendly.message;
    }
  }
  return { fullName: repo.fullName, ok: false, error: lastError };
}

export async function enableDependabot(repos: RepoInfo[]): Promise<EnableResult[]> {
  const results = await mapLimit(repos, 4, enableOne);
  for (const repo of repos) {
    invalidate(key(repo));
    invalidate(`gh:overview:${repo.fullName.toLowerCase()}`);
    invalidate(`gh:detail:${repo.fullName.toLowerCase()}`);
  }
  return results;
}
