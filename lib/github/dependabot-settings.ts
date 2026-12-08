import "server-only";
import { cached, invalidate } from "@/lib/cache";
import { mapLimit } from "@/lib/concurrency";
import { getGithubUserToken } from "@/lib/config";
import type { DependabotStatus, EnableResult } from "@/lib/dependabot";
import {
  DEPENDABOT_CONFIG_PATHS,
  detectEcosystems,
  groupedSecurityConfig,
  groupsSecurityUpdates,
} from "@/lib/dependabot-config";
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

/** The repository's .github/dependabot.yml, read with the App (Contents permission). */
async function readConfig(repo: RepoInfo): Promise<{ path: string; text: string } | null> {
  const octokit = await installationOctokit(repo.installationId);
  for (const path of DEPENDABOT_CONFIG_PATHS) {
    try {
      const { data } = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", {
        owner: repo.owner,
        repo: repo.name,
        path,
        ref: repo.defaultBranch,
      });
      if (!Array.isArray(data) && data.type === "file" && "content" in data) {
        return { path, text: Buffer.from(data.content, "base64").toString("utf8") };
      }
    } catch (err) {
      if (toFriendlyError(err).kind !== "not-found") throw err;
    }
  }
  return null;
}

async function readGrouped(repo: RepoInfo): Promise<boolean | null> {
  try {
    const config = await readConfig(repo);
    if (!config) return false;
    // A repository with its own dependabot.yml is grouped only if that file says so;
    // otherwise "unknown" (null), since Patchboard won't edit someone's config.
    return groupsSecurityUpdates(config.text) ? true : null;
  } catch {
    return null;
  }
}

export async function getDependabotStatuses(repos: RepoInfo[]): Promise<DependabotStatus[]> {
  return mapLimit(repos, 8, (repo) =>
    cached(
      key(repo),
      600,
      async (): Promise<DependabotStatus> => {
        const [alerts, updates, grouped] = await Promise.all([
          readAlertsEnabled(repo),
          readSecurityUpdates(repo),
          readGrouped(repo),
        ]);
        return { fullName: repo.fullName, alerts, securityUpdates: updates.enabled, paused: updates.paused, grouped };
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

/**
 * Groups fix PRs by committing a .github/dependabot.yml with a security-updates
 * group to the default branch (GitHub has no API for the grouping switch).
 * Repositories with their own dependabot.yml are left alone.
 */
async function groupOne(repo: RepoInfo): Promise<EnableResult> {
  try {
    const existing = await readConfig(repo);
    if (existing) {
      return groupsSecurityUpdates(existing.text)
        ? { fullName: repo.fullName, ok: true }
        : {
            fullName: repo.fullName,
            ok: false,
            error: `It has its own ${existing.path}, which Patchboard doesn't change: add a security-updates group to it by hand.`,
          };
    }
    const octokit = await installationOctokit(repo.installationId);
    const list = async (path: string) => {
      try {
        const { data } = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", {
          owner: repo.owner,
          repo: repo.name,
          path,
          ref: repo.defaultBranch,
        });
        return Array.isArray(data) ? data.map((e) => e.name) : [];
      } catch (err) {
        if (toFriendlyError(err).kind === "not-found") return [];
        throw err;
      }
    };
    const root = await list("");
    const hasWorkflows = root.includes(".github") && (await list(".github")).includes("workflows");
    const ecosystems = detectEcosystems(root, hasWorkflows);
    if (ecosystems.length === 0) {
      return { fullName: repo.fullName, ok: false, error: "No package manager files found at the repository root." };
    }
    await octokit.request("PUT /repos/{owner}/{repo}/contents/{path}", {
      owner: repo.owner,
      repo: repo.name,
      path: DEPENDABOT_CONFIG_PATHS[0],
      branch: repo.defaultBranch,
      // [skip ci]: a config-only change doesn't need a CI run.
      message: "chore: group Dependabot security updates into one PR per package manager [skip ci]",
      content: Buffer.from(groupedSecurityConfig(ecosystems)).toString("base64"),
    });
    return { fullName: repo.fullName, ok: true };
  } catch (err) {
    const friendly = toFriendlyError(err);
    return {
      fullName: repo.fullName,
      ok: false,
      error:
        friendly.kind === "permission" || friendly.kind === "validation"
          ? `GitHub refused to add .github/dependabot.yml to ${repo.defaultBranch} (protected branch, or the App lacks Contents: write).`
          : friendly.message,
    };
  }
}

function invalidateRepo(repo: RepoInfo) {
  invalidate(key(repo));
  invalidate(`gh:overview:${repo.fullName.toLowerCase()}`);
  invalidate(`gh:detail:${repo.fullName.toLowerCase()}`);
}

export async function groupDependabot(repos: RepoInfo[]): Promise<EnableResult[]> {
  const results = await mapLimit(repos, 4, groupOne);
  repos.forEach(invalidateRepo);
  return results;
}

export async function enableDependabot(repos: RepoInfo[], opts: { group: boolean }): Promise<EnableResult[]> {
  const results = await mapLimit(repos, 4, async (repo) => {
    const on = await enableOne(repo);
    if (!on.ok || !opts.group) return on;
    const grouped = await groupOne(repo);
    return grouped.ok ? on : { ...grouped, error: `Turned on, but not grouped: ${grouped.error}` };
  });
  for (const repo of repos) {
    invalidate(key(repo));
    invalidate(`gh:overview:${repo.fullName.toLowerCase()}`);
    invalidate(`gh:detail:${repo.fullName.toLowerCase()}`);
  }
  return results;
}
