import type { Metadata } from "next";
import Link from "next/link";
import { DeploymentCell } from "@/components/deployments";
import { EmptyState, ErrorPanel } from "@/components/empty-state";
import { ArrowDownIcon, ArrowUpIcon, LockIcon, PlusIcon, SearchIcon, ShieldAlertIcon } from "@/components/icons";
import { RefreshButton } from "@/components/refresh-button";
import { AlertsCell, CiCell, LastMergedCell, UpdatesCell } from "@/components/repo-cells";
import { HEALTH_META, HealthStatus, healthIcon } from "@/components/status";
import { getGithubConfig } from "@/lib/config";
import { appsForRepo, getCoolifyState, type CoolifyState } from "@/lib/coolify";
import { relativeTime } from "@/lib/format";
import { getAppInfo, GithubNotConfiguredError, listRepos, type RepoInfo } from "@/lib/github/app";
import { toFriendlyError } from "@/lib/github/errors";
import { HEALTH_SORT } from "@/lib/github/health";
import { getOverview, type RepoOverview } from "@/lib/github/repo-data";
import { logError } from "@/lib/log";
import { PRIORITIES, PRIORITY_LABEL, PRIORITY_SORT, resolvePref, type Priority } from "@/lib/repo-prefs";
import { getBoardPrefs } from "@/lib/repo-settings";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Board" };

const FILTERS = ["all", "critical", "risk", "attention", "unknown", "healthy"] as const;
type Filter = (typeof FILTERS)[number];

type Row = RepoOverview & { priority: Priority };

const criticalOf = (r: RepoOverview) => (r.alerts.state === "ok" ? r.alerts.counts.critical : 0);
const highOf = (r: RepoOverview) => (r.alerts.state === "ok" ? r.alerts.counts.high : 0);

/** Critical alerts and the repo is a security risk (critical/high in production): the row is highlighted. */
const isCriticalRisk = (r: RepoOverview) => criticalOf(r) > 0 && r.health.level === "risk";

function filterLabel(f: Filter) {
  if (f === "all") return { icon: null, label: "All" };
  if (f === "critical") {
    // The diamond is the "critical" mark used across the board.
    return { icon: <span aria-hidden="true" className="inline-block size-2 rotate-45 rounded-[1px] bg-risk" />, label: "Critical" };
  }
  return { icon: healthIcon(f, 13), label: HEALTH_META[f].label };
}

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function BoardPage({ searchParams }: PageProps<"/">) {
  await requireUser();
  const params = await searchParams;
  const filter: Filter = FILTERS.find((f) => f === one(params.status)) ?? "all";
  const query = (one(params.q) ?? "").trim().slice(0, 100);

  if (!(await getGithubConfig()).ok) {
    return (
      <EmptyState
        title="Connect your first repo"
        actions={
          <Link href="/setup" className="pb-btn pb-btn-primary">
            Connect GitHub
          </Link>
        }
      >
        Patchboard reads your repositories through a GitHub App that you own. Setup takes three clicks: Patchboard
        opens GitHub with the App already filled in, you create it, then pick the repositories to watch.
      </EmptyState>
    );
  }

  let all: RepoInfo[];
  let rows: Row[];
  let coolify: CoolifyState;
  try {
    const [repos, prefs] = await Promise.all([listRepos(), getBoardPrefs()]);
    all = repos;
    const tracked = repos
      .map((repo) => ({ repo, pref: resolvePref(prefs, repo.fullName) }))
      .filter((r) => r.pref.tracked);
    const priorities = new Map(tracked.map((r) => [r.repo.fullName, r.pref.priority]));
    let overviews: RepoOverview[];
    [overviews, coolify] = await Promise.all([getOverview(tracked.map((r) => r.repo)), getCoolifyState()]);
    rows = overviews.map((o) => ({ ...o, priority: priorities.get(o.repo.fullName) ?? "normal" }));
  } catch (err) {
    if (!(err instanceof GithubNotConfiguredError)) logError("board", err);
    return (
      <ErrorPanel title="Couldn't load your repositories" message={toFriendlyError(err).message}>
        <div className="flex gap-3">
          <RefreshButton />
          <Link href="/setup" className="pb-btn pb-btn-secondary">
            Check setup
          </Link>
        </div>
      </ErrorPanel>
    );
  }

  if (all.length === 0) {
    const installUrl = await getAppInfo()
      .then((a) => a.installUrl)
      .catch(() => null);
    return (
      <EmptyState
        title="Connect your first repo"
        actions={
          <>
            {installUrl ? (
              <a href={installUrl} className="pb-btn pb-btn-primary" target="_blank" rel="noopener noreferrer">
                <PlusIcon size={16} />
                Install the GitHub App on a repo
              </a>
            ) : null}
            <RefreshButton />
          </>
        }
      >
        Your GitHub App is set up, but it isn&apos;t installed on any repositories yet. Install it on the
        repositories you want Patchboard to watch, then come back and refresh.
      </EmptyState>
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title="No repositories on the board"
        actions={
          <Link href="/repositories" className="pb-btn pb-btn-primary">
            Choose repositories
          </Link>
        }
      >
        All {all.length} repositories the GitHub App can see are ignored. Pick the ones you want Patchboard to check.
      </EmptyState>
    );
  }

  const counts = Object.fromEntries(FILTERS.map((f) => [f, 0])) as Record<Filter, number>;
  for (const r of rows) {
    counts.all++;
    counts[r.health.level]++;
    if (criticalOf(r) > 0) counts.critical++;
  }
  const criticalRows = rows
    .filter(isCriticalRisk)
    .sort((a, b) => criticalOf(b) - criticalOf(a) || a.repo.fullName.localeCompare(b.repo.fullName));

  const needle = query.toLowerCase();
  const visible = rows
    .filter((r) => filter === "all" || (filter === "critical" ? criticalOf(r) > 0 : r.health.level === filter))
    .filter((r) => !needle || r.repo.fullName.toLowerCase().includes(needle))
    .sort(
      (a, b) =>
        PRIORITY_SORT[a.priority] - PRIORITY_SORT[b.priority] ||
        HEALTH_SORT[a.health.level] - HEALTH_SORT[b.health.level] ||
        criticalOf(b) - criticalOf(a) ||
        highOf(b) - highOf(a) ||
        a.repo.fullName.localeCompare(b.repo.fullName),
    );

  const groups = PRIORITIES.map((p) => ({ priority: p, rows: visible.filter((r) => r.priority === p) })).filter(
    (g) => g.rows.length > 0,
  );
  const showGroups = rows.some((r) => r.priority !== "normal");
  const showOwner = new Set(rows.map((r) => r.repo.owner.toLowerCase())).size > 1;
  const oldest = rows.reduce((min, r) => (r.fetchedAt < min ? r.fetchedAt : min), rows[0].fetchedAt);
  const ignored = all.length - rows.length;
  const columns = coolify.enabled ? 7 : 6;

  const href = (next: { status?: Filter; q?: string }) => {
    const sp = new URLSearchParams();
    const s = next.status ?? filter;
    const q = next.q ?? query;
    if (s !== "all") sp.set("status", s);
    if (q) sp.set("q", q);
    const str = sp.toString();
    return str ? `/?${str}` : "/";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Board</h1>
          <p className="mt-1 text-xs text-fg-subtle">
            {rows.length} tracked
            {ignored > 0 ? (
              <>
                {" · "}
                <Link href="/repositories" className="hover:text-fg hover:underline">
                  {ignored} ignored
                </Link>
              </>
            ) : null}
            {" · "}
            <span title="GitHub data is kept for a few minutes. Refresh loads it again.">
              updated {relativeTime(oldest)}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/repositories" className="pb-btn pb-btn-ghost">
            Manage repositories
          </Link>
          <RefreshButton />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
          {FILTERS.filter((f) => f === "all" || counts[f] > 0 || f === filter).map((f) => {
            const active = f === filter;
            return (
              <Link
                key={f}
                href={href({ status: f })}
                aria-current={active ? "page" : undefined}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[0.8125rem] transition-colors ${
                  active
                    ? "border-border-strong bg-surface text-fg"
                    : "border-transparent text-fg-muted hover:bg-surface-muted hover:text-fg"
                }`}
              >
                {filterLabel(f).icon}
                {filterLabel(f).label}
                <span className="tabular text-fg-subtle">{counts[f]}</span>
              </Link>
            );
          })}
        </nav>
        <form method="get" action="/" role="search" className="relative">
          {filter !== "all" ? <input type="hidden" name="status" value={filter} /> : null}
          <SearchIcon size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <label htmlFor="board-search" className="sr-only">
            Search repositories
          </label>
          <input
            id="board-search"
            name="q"
            type="search"
            defaultValue={query}
            placeholder="Search repositories"
            className="pb-input w-60 pl-8"
            maxLength={100}
          />
        </form>
      </div>

      {criticalRows.length > 0 ? (
        <section
          aria-label="Critical vulnerabilities"
          className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-card border border-risk/30 bg-risk-soft px-4 py-3 text-risk-strong"
        >
          <ShieldAlertIcon size={18} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              Critical vulnerabilities in production code: {criticalRows.length}{" "}
              {criticalRows.length === 1 ? "repository" : "repositories"}. Fix these first.
            </p>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {criticalRows.slice(0, 8).map((r) => (
                <li key={r.repo.fullName}>
                  <Link href={`/repos/${r.repo.owner}/${r.repo.name}`} className="underline underline-offset-2 hover:no-underline">
                    {r.repo.name}
                  </Link>{" "}
                  <span className="tabular opacity-80">· {criticalOf(r)} critical</span>
                </li>
              ))}
              {criticalRows.length > 8 ? <li className="opacity-80">+{criticalRows.length - 8} more</li> : null}
            </ul>
          </div>
          {filter !== "critical" ? (
            <Link href={href({ status: "critical" })} className="pb-btn pb-btn-secondary pb-btn-sm self-center">
              Show only these
            </Link>
          ) : null}
        </section>
      ) : null}

      {coolify.enabled && coolify.error ? (
        <p className="text-xs text-fg-muted" role="status">
          Coolify: {coolify.error}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-card border border-border bg-surface">
        <table className="pb-table w-full min-w-[60rem]">
          <caption className="sr-only">
            Tracked repositories{showGroups ? ", grouped by priority" : ""}, most urgent first
          </caption>
          <thead className="border-b border-border">
            <tr>
              <th scope="col" className="py-2.5 pl-4 pr-3">Repository</th>
              <th scope="col" className="px-3 py-2.5">Status</th>
              <th scope="col" className="px-3 py-2.5">Security alerts</th>
              <th scope="col" className="px-3 py-2.5">Update PRs</th>
              <th scope="col" className="px-3 py-2.5">
                <span title="GitHub Actions and other CI checks on the latest commit of the default branch">Checks</span>
              </th>
              <th scope="col" className="px-3 py-2.5">Last update merged</th>
              {coolify.enabled ? <th scope="col" className="py-2.5 pl-3 pr-4">Deployment</th> : null}
            </tr>
          </thead>
          {groups.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={columns} className="px-4 py-10 text-center text-fg-muted">
                  No repositories match.{" "}
                  <Link href="/" className="pb-link">
                    Clear filters
                  </Link>
                </td>
              </tr>
            </tbody>
          ) : (
            groups.map((g) => (
              <tbody key={g.priority} className="divide-y divide-border">
                {showGroups ? (
                  <tr className="bg-surface-muted/60">
                    <th scope="colgroup" colSpan={columns} className="py-1.5 pl-4 text-left text-xs font-medium text-fg-muted">
                      {PRIORITY_LABEL[g.priority]} priority
                      <span className="ml-1.5 tabular text-fg-subtle">{g.rows.length}</span>
                    </th>
                  </tr>
                ) : null}
                {g.rows.map((row) => (
                  <BoardRow key={row.repo.fullName} row={row} showOwner={showOwner} coolify={coolify} />
                ))}
              </tbody>
            ))
          )}
        </table>
      </div>

      <p className="text-xs text-fg-subtle">
        <span className="text-fg-muted">Checks</span> are the CI results (GitHub Actions and similar) on each
        repository&apos;s default branch, not deployments. Data from GitHub is reused for a few minutes; Refresh loads
        it again.
      </p>
    </div>
  );
}

function BoardRow({ row, showOwner, coolify }: { row: Row; showOwner: boolean; coolify: CoolifyState }) {
  const { repo, health } = row;
  const allIssues = [health.reason, ...health.others].join("\n");
  const critical = isCriticalRisk(row);
  return (
    <tr className={`transition-colors ${critical ? "bg-risk-soft/45 hover:bg-risk-soft/75" : "hover:bg-surface-muted/50"}`}>
      <th scope="row" className="py-2.5 pl-4 pr-3 text-left font-normal">
        <span className="inline-flex items-center gap-1.5">
          {row.priority === "high" ? (
            <ArrowUpIcon size={13} className="shrink-0 text-fg-muted" aria-label="High priority" aria-hidden={false} role="img" />
          ) : row.priority === "low" ? (
            <ArrowDownIcon size={13} className="shrink-0 text-fg-subtle" aria-label="Low priority" aria-hidden={false} role="img" />
          ) : null}
          <Link href={`/repos/${repo.owner}/${repo.name}`} className="whitespace-nowrap font-medium text-fg hover:underline">
            {showOwner ? <span className="font-normal text-fg-muted">{repo.owner}/</span> : null}
            {repo.name}
          </Link>
          {repo.isPrivate ? (
            <LockIcon size={12} className="shrink-0 text-fg-subtle" aria-label="Private" aria-hidden={false} role="img" />
          ) : null}
        </span>
      </th>
      <td className="max-w-[20rem] px-3 py-2.5">
        <HealthStatus level={health.level} />
        <p className="mt-0.5 truncate text-xs text-fg-muted" title={allIssues}>
          {health.reason}
          {health.others.length > 0 ? (
            <span className="text-fg-subtle">
              {" "}
              +{health.others.length}
              <span className="sr-only"> more: {health.others.join("; ")}</span>
            </span>
          ) : null}
        </p>
      </td>
      <td className="px-3 py-2.5">
        <AlertsCell alerts={row.alerts} />
      </td>
      <td className="px-3 py-2.5">
        <UpdatesCell updates={row.updates} />
      </td>
      <td className="px-3 py-2.5">
        <CiCell ci={row.ci} branch={repo.defaultBranch} />
      </td>
      <td className="px-3 py-2.5">
        <LastMergedCell lastMerged={row.lastMerged} />
      </td>
      {coolify.enabled ? (
        <td className="py-2.5 pl-3 pr-4">
          <DeploymentCell apps={appsForRepo(coolify, repo.fullName)} />
        </td>
      ) : null}
    </tr>
  );
}
