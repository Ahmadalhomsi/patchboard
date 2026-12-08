import "server-only";
import { cached } from "@/lib/cache";
import { mapLimit } from "@/lib/concurrency";
import { getSettings } from "@/lib/config";
import { installationOctokit, listRepos, type InstallationOctokit, type RepoInfo } from "./app";
import { toFriendlyError } from "./errors";
import { computeHealth, isStale, normalizeSeverity, summarizeAlerts, summarizeCheckRuns } from "./health";
import {
  isBotCommit,
  latestBotAsk,
  mergeReadiness,
  stuckStep,
  tickRenovateRebase,
  type BotAsk,
  type MergeReadiness,
  type PrCommit,
  type StuckStep,
} from "./merge-rules";
import { RENOVATE_CONFIG_PATHS } from "./onboarding-files";
import { classifyUpdatePr, detectBot, explainAlert, explainUpdate, type Explanation, type UpdateClassification } from "./risk";
import type {
  AlertsSummary,
  CiSummary,
  Health,
  MergedUpdate,
  SecurityAlert,
  Severity,
  UpdatePr,
} from "./types";

type Ctx = { octokit: InstallationOctokit; repo: RepoInfo };

/**
 * After the cache time, board data is still served instantly for up to an hour
 * while a fresh copy loads in the background. The board shows its age, and
 * Refresh always waits for fresh data.
 */
export const STALE_SECONDS = 3600;

// ---------------------------------------------------------------------------
// Individual fetchers. Each one turns failures into a value so one broken
// call never takes down the whole board.
// ---------------------------------------------------------------------------

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export async function fetchAlerts({ octokit, repo }: Ctx): Promise<{ summary: AlertsSummary; alerts: SecurityAlert[] }> {
  try {
    const raw = await octokit.paginate("GET /repos/{owner}/{repo}/dependabot/alerts", {
      owner: repo.owner,
      repo: repo.name,
      state: "open",
      per_page: 100,
    });
    const alerts: SecurityAlert[] = raw.map((a) => {
      const scope = a.dependency?.scope;
      return {
        number: a.number,
        severity: normalizeSeverity(a.security_advisory?.severity ?? a.security_vulnerability?.severity),
        scope: scope === "development" ? "development" : scope === "runtime" ? "runtime" : "unknown",
        packageName: a.dependency?.package?.name ?? "unknown package",
        ecosystem: a.dependency?.package?.ecosystem ?? "",
        manifestPath: a.dependency?.manifest_path ?? "",
        summary: a.security_advisory?.summary ?? "",
        ghsaId: a.security_advisory?.ghsa_id ?? "",
        cveId: a.security_advisory?.cve_id ?? null,
        vulnerableRange: a.security_vulnerability?.vulnerable_version_range ?? null,
        patchedVersion: a.security_vulnerability?.first_patched_version?.identifier ?? null,
        htmlUrl: a.html_url,
        createdAt: a.created_at,
      };
    });
    alerts.sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        Number(a.scope === "development") - Number(b.scope === "development"),
    );
    return { summary: summarizeAlerts(alerts), alerts };
  } catch (err) {
    const friendly = toFriendlyError(err);
    if (friendly.kind === "alerts-disabled") return { summary: { state: "disabled" }, alerts: [] };
    return { summary: { state: "error", message: friendly.message }, alerts: [] };
  }
}

export async function fetchOpenUpdatePrs({ octokit, repo }: Ctx): Promise<UpdatePr[]> {
  const pulls = await octokit.paginate("GET /repos/{owner}/{repo}/pulls", {
    owner: repo.owner,
    repo: repo.name,
    state: "open",
    per_page: 100,
  });
  const updates: UpdatePr[] = [];
  for (const p of pulls) {
    const author = p.user?.login ?? "";
    const bot = detectBot(author, p.head.ref, p.head.repo?.full_name, repo.fullName);
    if (!bot) continue;
    updates.push({
      number: p.number,
      title: p.title,
      htmlUrl: p.html_url,
      bot,
      author,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      headSha: p.head.sha,
      headRef: p.head.ref,
      baseRef: p.base.ref,
      labels: p.labels.map((l) => (typeof l === "string" ? l : (l.name ?? ""))).filter(Boolean),
      draft: Boolean(p.draft),
      body: (p.body ?? "").slice(0, 20_000),
    });
  }
  return updates.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function fetchChecks({ octokit, repo }: Ctx, ref: string): Promise<CiSummary> {
  try {
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/commits/{ref}/check-runs", {
      owner: repo.owner,
      repo: repo.name,
      ref,
      per_page: 100,
      filter: "latest",
    });
    return summarizeCheckRuns(
      data.check_runs.map((r) => ({ name: r.name, status: r.status, conclusion: r.conclusion ?? null })),
    );
  } catch (err) {
    const friendly = toFriendlyError(err);
    // Empty repositories have no commits to check.
    if (friendly.kind === "not-found" || friendly.kind === "validation") {
      return { state: "none", total: 0, failing: 0, pending: 0, failingNames: [] };
    }
    return { state: "error", message: friendly.message };
  }
}

export async function fetchLastMergedUpdate({ octokit, repo }: Ctx): Promise<MergedUpdate | null> {
  const { data } = await octokit.request("GET /repos/{owner}/{repo}/pulls", {
    owner: repo.owner,
    repo: repo.name,
    state: "closed",
    sort: "updated",
    direction: "desc",
    per_page: 50,
  });
  let latest: MergedUpdate | null = null;
  for (const p of data) {
    if (!p.merged_at || !detectBot(p.user?.login ?? "", p.head.ref, p.head.repo?.full_name, repo.fullName)) continue;
    if (!latest || p.merged_at > latest.mergedAt) {
      latest = { number: p.number, title: p.title, htmlUrl: p.html_url, mergedAt: p.merged_at };
    }
  }
  return latest;
}

/**
 * Whether the default branch requires status checks before merging (classic
 * branch protection or rulesets). null = couldn't tell.
 */
export async function fetchRequiredChecks({ octokit, repo }: Ctx): Promise<boolean | null> {
  let classic: boolean | null = null;
  let rules: boolean | null = null;
  try {
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/branches/{branch}", {
      owner: repo.owner,
      repo: repo.name,
      branch: repo.defaultBranch,
    });
    const rsc = data.protection?.required_status_checks;
    classic = Boolean(
      data.protected && rsc && ((rsc.contexts?.length ?? 0) > 0 || (rsc.checks?.length ?? 0) > 0),
    );
  } catch {
    classic = null;
  }
  try {
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/rules/branches/{branch}", {
      owner: repo.owner,
      repo: repo.name,
      branch: repo.defaultBranch,
      per_page: 100,
    });
    rules = data.some((r) => r.type === "required_status_checks");
  } catch {
    rules = null;
  }
  if (classic === true || rules === true) return true;
  if (classic === false && rules === false) return false;
  if (classic === null && rules === null) return null;
  return false;
}

/**
 * Whether a bot can automerge here: a Renovate config on the default branch.
 * Dependabot's own security PRs never automerge. null = couldn't tell.
 */
export async function fetchHasAutomergeBot({ octokit, repo }: Ctx): Promise<boolean | null> {
  const names = async (path: string): Promise<string[]> => {
    try {
      const { data } = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", {
        owner: repo.owner,
        repo: repo.name,
        path,
        ref: repo.defaultBranch,
      });
      return Array.isArray(data) ? data.map((e) => (path ? `${path}/${e.name}` : e.name)) : [];
    } catch (err) {
      if (toFriendlyError(err).kind === "not-found") return [];
      throw err;
    }
  };
  try {
    const root = await names("");
    const all = new Set(root.includes(".github") ? [...root, ...(await names(".github"))] : root);
    return RENOVATE_CONFIG_PATHS.some((p) => all.has(p));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Overview (one row per repo)
// ---------------------------------------------------------------------------

export type RepoOverview = {
  repo: RepoInfo;
  alerts: AlertsSummary;
  ci: CiSummary;
  updates: { state: "ok"; open: number; stale: number; oldestCreatedAt: string | null } | { state: "error"; message: string };
  lastMerged: MergedUpdate | null;
  health: Health;
  /** When this data was fetched from GitHub (it is cached for CACHE_TTL_SECONDS). */
  fetchedAt: string;
};

async function loadRepoOverview(repo: RepoInfo): Promise<RepoOverview> {
  const { stalePrDays } = getSettings();
  const octokit = await installationOctokit(repo.installationId);
  const ctx = { octokit, repo };
  const now = new Date();

  const [alerts, ci, updates, lastMerged] = await Promise.all([
    fetchAlerts(ctx),
    fetchChecks(ctx, repo.defaultBranch),
    fetchOpenUpdatePrs(ctx).then(
      (prs) => ({
        state: "ok" as const,
        open: prs.length,
        stale: prs.filter((p) => isStale(p, stalePrDays, now)).length,
        oldestCreatedAt: prs[0]?.createdAt ?? null,
      }),
      (err) => ({ state: "error" as const, message: toFriendlyError(err).message }),
    ),
    fetchLastMergedUpdate(ctx).catch(() => null),
  ]);

  const health = computeHealth({
    alerts: alerts.summary,
    ci,
    openUpdates: updates.state === "ok" ? updates.open : 0,
    staleUpdates: updates.state === "ok" ? updates.stale : 0,
    staleDays: stalePrDays,
    dataErrors: updates.state === "error",
  });

  return { repo, alerts: alerts.summary, ci, updates, lastMerged, health, fetchedAt: now.toISOString() };
}

export function getRepoOverview(repo: RepoInfo): Promise<RepoOverview> {
  const { cacheTtlSeconds } = getSettings();
  return cached(`gh:overview:${repo.fullName.toLowerCase()}`, cacheTtlSeconds, () => loadRepoOverview(repo), {
    staleSeconds: STALE_SECONDS,
  });
}

/** Overview rows for the given repositories (default: every repository the App can see). */
export async function getOverview(only?: RepoInfo[]): Promise<RepoOverview[]> {
  const repos = only ?? (await listRepos());
  // 8 repositories at a time, 4 requests each: well under GitHub's concurrency limits.
  return mapLimit(repos, 8, (repo) =>
    getRepoOverview(repo).catch(
      (err): RepoOverview => {
        const message = toFriendlyError(err).message;
        return {
          repo,
          alerts: { state: "error", message },
          ci: { state: "error", message },
          updates: { state: "error", message },
          lastMerged: null,
          health: { level: "unknown", reason: message, others: [] },
          fetchedAt: new Date().toISOString(),
        };
      },
    ),
  );
}

// ---------------------------------------------------------------------------
// Repo detail
// ---------------------------------------------------------------------------

export type AlertView = SecurityAlert & { explanation: ReturnType<typeof explainAlert> };

export type UpdatePrView = UpdatePr & {
  classification: UpdateClassification;
  explanation: Explanation;
  checks: CiSummary;
  readiness: MergeReadiness;
  /** For PRs that need rebuilding: where the guided fix is, and the last ask. */
  stuck: { step: StuckStep; ask: BotAsk | null } | null;
  /** Commits on this bot PR that someone else made (empty for a normal update PR). */
  foreignCommits: PrCommit[];
};

/** At most this many foreign commits are checked against the base branch. */
const FOREIGN_COMMITS_CHECKED = 20;

/** Commits on a bot PR that the bot didn't make, and whether each is already on the base branch. */
export async function fetchForeignCommits(ctx: Ctx, pr: Pick<UpdatePr, "number" | "bot" | "baseRef">): Promise<PrCommit[]> {
  const commits = await ctx.octokit.paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/commits", {
    owner: ctx.repo.owner,
    repo: ctx.repo.name,
    pull_number: pr.number,
    per_page: 100,
  });
  const foreign = commits.filter((c) => !isBotCommit(pr.bot, c.author?.login, c.commit.author?.name));
  return mapLimit(foreign.slice(0, FOREIGN_COMMITS_CHECKED), 4, async (c) => {
    let onBase: boolean | null = null;
    try {
      // "behind"/"identical": the commit is already in the base branch's history.
      const { data } = await ctx.octokit.request("GET /repos/{owner}/{repo}/compare/{basehead}", {
        owner: ctx.repo.owner,
        repo: ctx.repo.name,
        basehead: `${pr.baseRef}...${c.sha}`,
        per_page: 1,
      });
      onBase = data.status === "behind" || data.status === "identical";
    } catch {
      onBase = null;
    }
    return {
      sha: c.sha,
      message: c.commit.message.split("\n")[0] ?? "",
      author: c.author?.login ?? c.commit.author?.name ?? "unknown",
      htmlUrl: c.html_url,
      isMerge: (c.parents?.length ?? 0) > 1,
      onBase,
    };
  });
}

/** The last "@dependabot rebase/recreate" on a PR, so the page knows what was already tried. */
async function fetchBotAsk(ctx: Ctx, number: number): Promise<BotAsk | null> {
  try {
    const comments = await ctx.octokit.paginate("GET /repos/{owner}/{repo}/issues/{issue_number}/comments", {
      owner: ctx.repo.owner,
      repo: ctx.repo.name,
      issue_number: number,
      per_page: 100,
    });
    return latestBotAsk(comments);
  } catch {
    return null;
  }
}

export type RepoDetail = {
  overview: RepoOverview;
  alerts: AlertView[];
  alertsSummary: AlertsSummary;
  updatePrs: UpdatePrView[];
  updatePrsError: string | null;
  /** Whether the default branch requires checks before merging (null = couldn't tell). */
  requiredChecks: boolean | null;
  /** Whether a bot (Renovate) can automerge into the default branch (null = couldn't tell). */
  automergeBot: boolean | null;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How recently a PR must have changed to count as "being rebuilt". */
const RECENT_UPDATE_MINUTES = 10;

/**
 * GitHub works out whether a PR can merge in the background and answers
 * "unknown" until it's done, typically right after another PR was merged.
 * Asking a second time a moment later usually gets the real answer.
 */
async function fetchMergeable(ctx: Ctx, number: number): Promise<{ state: string; updatedAt: string } | null> {
  const get = () =>
    ctx.octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
      owner: ctx.repo.owner,
      repo: ctx.repo.name,
      pull_number: number,
    });
  try {
    let { data } = await get();
    if (data.mergeable === null || data.mergeable_state === "unknown") {
      await sleep(1500);
      ({ data } = await get());
    }
    return { state: data.mergeable_state as string, updatedAt: data.updated_at };
  } catch {
    return null;
  }
}

async function loadUpdatePrViews(ctx: Ctx, prs: UpdatePr[], alertPackages: ReadonlySet<string>): Promise<UpdatePrView[]> {
  return mapLimit(prs, 4, async (pr) => {
    const classification = classifyUpdatePr(pr, alertPackages);
    const [checks, mergeable, foreignCommits] = await Promise.all([
      fetchChecks(ctx, pr.headSha),
      fetchMergeable(ctx, pr.number),
      fetchForeignCommits(ctx, pr).catch(() => [] as PrCommit[]),
    ]);
    const updatedAt = mergeable?.updatedAt ?? pr.updatedAt;
    const readiness = mergeReadiness({
      draft: pr.draft,
      checks,
      mergeableState: mergeable?.state ?? null,
      foreignCommits: foreignCommits.length,
      recentlyUpdated: Date.now() - new Date(updatedAt).getTime() < RECENT_UPDATE_MINUTES * 60_000,
    });
    let stuck: UpdatePrView["stuck"] = null;
    if (readiness.stuck) {
      const ask = pr.bot === "dependabot" ? await fetchBotAsk(ctx, pr.number) : null;
      const edited = readiness.stuck === "edited";
      stuck = { step: stuckStep(pr.bot, ask, tickRenovateRebase(pr.body) === "already", new Date(), edited), ask };
    }
    const n = foreignCommits.length;
    const explanation: Explanation =
      n > 0
        ? {
            tone: "attention",
            headline: "Not just an update anymore",
            detail: "Besides the dependency updates, this PR now carries other changes. See below for what to do.",
          }
        : explainUpdate(classification);
    return {
      ...pr,
      classification,
      explanation,
      checks,
      readiness,
      stuck,
      foreignCommits,
    };
  });
}

export async function getRepoDetail(repo: RepoInfo): Promise<RepoDetail> {
  const { cacheTtlSeconds } = getSettings();
  return cached(`gh:detail:${repo.fullName.toLowerCase()}`, Math.min(cacheTtlSeconds, 60), async () => {
    const octokit = await installationOctokit(repo.installationId);
    const ctx = { octokit, repo };
    const [overview, alertResult, prs, requiredChecks, automergeBot] = await Promise.all([
      getRepoOverview(repo),
      fetchAlerts(ctx),
      fetchOpenUpdatePrs(ctx).then(
        (v) => ({ ok: true as const, prs: v }),
        (err) => ({ ok: false as const, message: toFriendlyError(err).message }),
      ),
      fetchRequiredChecks(ctx),
      fetchHasAutomergeBot(ctx),
    ]);
    const alertPackages = new Set(alertResult.alerts.map((a) => a.packageName.toLowerCase()));
    const updatePrs = prs.ok ? await loadUpdatePrViews(ctx, prs.prs, alertPackages) : [];
    return {
      overview,
      alerts: alertResult.alerts.map((a) => ({ ...a, explanation: explainAlert(a) })),
      alertsSummary: alertResult.summary,
      updatePrs,
      updatePrsError: prs.ok ? null : prs.message,
      requiredChecks,
      automergeBot,
    };
  });
}
