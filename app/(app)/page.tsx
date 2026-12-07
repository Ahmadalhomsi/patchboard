import type { Metadata } from "next";
import Link from "next/link";
import { DeploymentCell } from "@/components/deployments";
import { EmptyState, ErrorPanel } from "@/components/empty-state";
import { AlertTriangleIcon, CheckCircleIcon, ExternalLinkIcon, GridIcon, PlusIcon, ShieldAlertIcon } from "@/components/icons";
import { RefreshButton } from "@/components/refresh-button";
import { AlertsCell, CiCell, LastMergedCell, UpdatesCell } from "@/components/repo-cells";
import { HealthBadge } from "@/components/status";
import { getGithubConfig } from "@/lib/config";
import { appsForRepo, getCoolifyState, type CoolifyState } from "@/lib/coolify";
import { getAppInfo, GithubNotConfiguredError } from "@/lib/github/app";
import { toFriendlyError } from "@/lib/github/errors";
import { HEALTH_SORT } from "@/lib/github/health";
import { getOverview, type RepoOverview } from "@/lib/github/repo-data";
import { logError } from "@/lib/log";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Board" };

export default async function BoardPage() {
  await requireUser();

  if (!getGithubConfig().ok) {
    return (
      <EmptyState
        title="Connect your first repo"
        actions={
          <Link href="/setup" className="pb-btn pb-btn-primary">
            Open setup guide
          </Link>
        }
      >
        Patchboard reads your repositories through a GitHub App that you create and own. It takes about five
        minutes: create the App, add its ID and private key to Patchboard&apos;s settings, then install it on
        the repos you want to watch.
      </EmptyState>
    );
  }

  let rows: RepoOverview[];
  let coolify: CoolifyState;
  try {
    [rows, coolify] = await Promise.all([getOverview(), getCoolifyState()]);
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

  if (rows.length === 0) {
    const installUrl = await getAppInfo()
      .then((a) => a.installUrl)
      .catch(() => null);
    return (
      <EmptyState
        title="Connect your first repo"
        actions={
          <>
            {installUrl ? (
              <a href={installUrl} className="pb-btn pb-btn-primary" rel="noreferrer">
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

  rows.sort((a, b) => HEALTH_SORT[a.health.level] - HEALTH_SORT[b.health.level] || a.repo.fullName.localeCompare(b.repo.fullName));
  const count = (level: RepoOverview["health"]["level"]) => rows.filter((r) => r.health.level === level).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Your repositories</h1>
          <p className="mt-1 text-fg-muted">Security alerts, update PRs and CI for every repo, worst first.</p>
        </div>
        <RefreshButton />
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Repositories" value={rows.length} icon={<GridIcon size={18} />} tone="text-accent" />
        <Stat label="Security risk" value={count("risk")} icon={<ShieldAlertIcon size={18} />} tone="text-risk" />
        <Stat label="Needs attention" value={count("attention")} icon={<AlertTriangleIcon size={18} />} tone="text-warn" />
        <Stat label="Healthy" value={count("healthy")} icon={<CheckCircleIcon size={18} />} tone="text-ok" />
      </dl>

      {coolify.enabled && coolify.error ? (
        <p className="text-sm text-fg-muted" role="status">
          Coolify: {coolify.error}
        </p>
      ) : null}

      <div className="pb-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-left">
            <caption className="sr-only">Repositories sorted by health, most urgent first</caption>
            <thead className="border-b border-border bg-surface-muted text-xs font-semibold uppercase tracking-wide text-fg-muted">
              <tr>
                <th scope="col" className="px-5 py-3">Repository</th>
                <th scope="col" className="px-4 py-3">Health</th>
                <th scope="col" className="px-4 py-3">Security alerts</th>
                <th scope="col" className="px-4 py-3">Update PRs</th>
                <th scope="col" className="px-4 py-3">CI (default branch)</th>
                <th scope="col" className="px-4 py-3">Last update merged</th>
                {coolify.enabled ? <th scope="col" className="px-4 py-3">Deployment</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.repo.fullName} className="align-top transition-colors hover:bg-surface-muted/60">
                  <th scope="row" className="px-5 py-4 font-normal">
                    <Link
                      href={`/repos/${row.repo.owner}/${row.repo.name}`}
                      className="font-semibold text-fg hover:text-accent hover:underline"
                    >
                      <span className="text-fg-muted">{row.repo.owner}/</span>
                      {row.repo.name}
                    </Link>
                    <div className="mt-1 flex items-center gap-2 text-xs text-fg-subtle">
                      <span>{row.repo.isPrivate ? "Private" : "Public"}</span>
                      <span aria-hidden="true">·</span>
                      <span>{row.repo.defaultBranch}</span>
                      <a
                        href={row.repo.htmlUrl}
                        className="inline-flex items-center hover:text-fg"
                        aria-label={`Open ${row.repo.fullName} on GitHub`}
                        rel="noreferrer"
                      >
                        <ExternalLinkIcon size={12} />
                      </a>
                    </div>
                  </th>
                  <td className="max-w-[16rem] px-4 py-4">
                    <HealthBadge level={row.health.level} />
                    <p className="mt-1.5 text-xs leading-snug text-fg-muted">{row.health.reason}</p>
                  </td>
                  <td className="px-4 py-4">
                    <AlertsCell alerts={row.alerts} />
                  </td>
                  <td className="px-4 py-4">
                    <UpdatesCell updates={row.updates} />
                  </td>
                  <td className="px-4 py-4">
                    <CiCell ci={row.ci} />
                  </td>
                  <td className="px-4 py-4">
                    <LastMergedCell lastMerged={row.lastMerged} />
                  </td>
                  {coolify.enabled ? (
                    <td className="px-4 py-4">
                      <DeploymentCell apps={appsForRepo(coolify, row.repo.fullName)} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, icon, tone }: { label: string; value: number; icon: React.ReactNode; tone: string }) {
  return (
    <div className="pb-card flex items-center gap-3 p-4">
      <span className={`flex size-9 items-center justify-center rounded-md bg-surface-muted ${tone}`}>{icon}</span>
      <div>
        <dt className="text-xs font-medium text-fg-muted">{label}</dt>
        <dd className="text-xl font-bold tabular-nums">{value}</dd>
      </div>
    </div>
  );
}
