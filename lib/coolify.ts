import "server-only";
import { z } from "zod";
import { cached } from "./cache";
import { mapLimit } from "./concurrency";
import { getCoolifyConfig, getSettings } from "./config";
import { coolifyLink, describeAppStatus, describeDeployment, normalizeGitRepository } from "./coolify-utils";
import { logError } from "./log";
import type { Tone } from "./github/types";

/**
 * Read-only Coolify integration. Patchboard only lists applications and their
 * latest deployment; it never triggers deploys. Responses are parsed with
 * strict schemas, so unexpected fields (like full build logs, which may hold
 * secrets) are dropped and never reach the browser.
 */

const applicationSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  git_repository: z.string().nullish(),
  git_branch: z.string().nullish(),
  status: z.string().nullish(),
  fqdn: z.string().nullish(),
  is_auto_deploy_enabled: z.boolean().nullish(),
});

const deploymentSchema = z.object({
  deployment_uuid: z.string(),
  status: z.string(),
  commit: z.string().nullish(),
  commit_message: z.string().nullish(),
  created_at: z.string().nullish(),
  updated_at: z.string().nullish(),
  deployment_url: z.string().nullish(),
});

export type CoolifyApp = {
  uuid: string;
  name: string;
  repo: string | null;
  branch: string | null;
  appStatus: string;
  autoDeploy: boolean | null;
  url: string | null;
  latest: {
    status: string;
    tone: Tone;
    label: string;
    createdAt: string | null;
    commit: string | null;
    commitMessage: string | null;
    logsUrl: string;
  } | null;
};

export type CoolifyState =
  | { enabled: false; problem?: string }
  | { enabled: true; apps: CoolifyApp[]; error: string | null; baseUrl: string };

class CoolifyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CoolifyError";
  }
}

async function coolifyGet(baseUrl: string, token: string, path: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/v1${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
  } catch {
    throw new CoolifyError("Patchboard couldn't reach Coolify. Check COOLIFY_API_URL and that Coolify is running.");
  }
  if (res.status === 401 || res.status === 403) {
    throw new CoolifyError("Coolify rejected the API token. Check COOLIFY_API_TOKEN and its permissions.");
  }
  if (!res.ok) throw new CoolifyError(`Coolify answered with an error (HTTP ${res.status}).`);
  return res.json();
}

function firstUrl(fqdn: string | null | undefined): string | null {
  const first = fqdn?.split(",")[0]?.trim();
  if (!first) return null;
  try {
    const u = new URL(first);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

async function loadCoolify(baseUrl: string, token: string): Promise<CoolifyApp[]> {
  const parsed = z.array(applicationSchema).safeParse(await coolifyGet(baseUrl, token, "/applications"));
  if (!parsed.success) throw new CoolifyError("Coolify returned data Patchboard doesn't understand.");
  const apps = parsed.data.filter((a) => normalizeGitRepository(a.git_repository));

  return mapLimit(apps, 4, async (app): Promise<CoolifyApp> => {
    let latest: CoolifyApp["latest"] = null;
    try {
      const raw = await coolifyGet(baseUrl, token, `/deployments/applications/${encodeURIComponent(app.uuid)}?skip=0&take=1`);
      const list = z.object({ deployments: z.array(deploymentSchema) }).safeParse(raw);
      const d = list.success ? list.data.deployments[0] : undefined;
      if (d) {
        const meta = describeDeployment(d.status);
        latest = {
          status: d.status,
          tone: meta.tone,
          label: meta.label,
          createdAt: d.created_at ?? null,
          commit: d.commit ? d.commit.slice(0, 7) : null,
          commitMessage: d.commit_message?.split("\n")[0]?.slice(0, 140) ?? null,
          logsUrl: coolifyLink(baseUrl, d.deployment_url),
        };
      }
    } catch (err) {
      logError("coolify deployments", err);
    }
    return {
      uuid: app.uuid,
      name: app.name,
      repo: normalizeGitRepository(app.git_repository),
      branch: app.git_branch ?? null,
      appStatus: describeAppStatus(app.status),
      autoDeploy: app.is_auto_deploy_enabled ?? null,
      url: firstUrl(app.fqdn),
      latest,
    };
  });
}

export async function getCoolifyState(): Promise<CoolifyState> {
  const config = getCoolifyConfig();
  if (!config.enabled) return { enabled: false, problem: config.problem };
  const ttl = Math.max(30, Math.min(getSettings().cacheTtlSeconds, 120));
  try {
    const apps = await cached("coolify:apps", ttl, () => loadCoolify(config.url, config.token));
    return { enabled: true, apps, error: null, baseUrl: config.url };
  } catch (err) {
    if (!(err instanceof CoolifyError)) logError("coolify", err);
    return {
      enabled: true,
      apps: [],
      error: err instanceof CoolifyError ? err.message : "Couldn't load deployments from Coolify.",
      baseUrl: config.url,
    };
  }
}

export function appsForRepo(state: CoolifyState, fullName: string): CoolifyApp[] {
  if (!state.enabled) return [];
  const key = fullName.toLowerCase();
  return state.apps.filter((a) => a.repo === key);
}

/** A sentence for the merge dialog naming the exact app(s) that deploy from this branch. */
export function deployNoteFor(apps: CoolifyApp[], branch: string): string | null {
  const matching = apps.filter((a) => !a.branch || a.branch === branch);
  if (matching.length === 0) return null;
  const names = matching.map((a) => `“${a.name}”`).join(", ");
  const auto = matching.some((a) => a.autoDeploy === true);
  const off = matching.every((a) => a.autoDeploy === false);
  if (auto) return `Coolify app ${names} deploys automatically from ${branch}: merging will start a deployment.`;
  if (off) return `Coolify app ${names} uses ${branch}, but auto-deploy is off: nothing deploys until someone deploys it in Coolify.`;
  return `Coolify app ${names} deploys from ${branch}. If auto-deploy is on, merging will start a deployment.`;
}
