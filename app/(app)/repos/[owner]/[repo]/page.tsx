import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Callout } from "@/components/confirm-dialog";
import { DeploymentsSection } from "@/components/deployments";
import { ErrorPanel } from "@/components/empty-state";
import { AlertTriangleIcon, ArrowLeftIcon, ClockIcon, ExternalLinkIcon, PullRequestIcon, ShieldAlertIcon } from "@/components/icons";
import { MergeButton } from "@/components/merge-button";
import { OnboardPanel } from "@/components/onboard-panel";
import { RefreshButton } from "@/components/refresh-button";
import { Badge, HealthBadge, SeverityBadge, StatusText } from "@/components/status";
import { CiCell, LastMergedCell } from "@/components/repo-cells";
import { BotRebase } from "@/components/bot-rebase";
import { EnableDependabotButton } from "@/components/enable-dependabot-button";
import { dependabotManager, getDependabotStatuses } from "@/lib/github/dependabot-settings";
import type { DependabotStatus } from "@/lib/dependabot";
import { FixPromptButton } from "@/components/fix-prompt";
import { buildBundlePrompt, buildFixPrompt } from "@/lib/fix-prompt";
import { appsForRepo, deployNoteFor, getCoolifyState, type CoolifyApp, type CoolifyState } from "@/lib/coolify";
import { daysSince, relativeTime } from "@/lib/format";
import { getGithubUserToken, getGithubWebUrl } from "@/lib/config";
import { findRepo } from "@/lib/github/app";
import { toFriendlyError } from "@/lib/github/errors";
import { branchProtectionHelp } from "@/lib/github/onboarding-files";
import { getRepoDetail, type AlertView, type RepoDetail, type UpdatePrView } from "@/lib/github/repo-data";
import { logError } from "@/lib/log";
import { requireUser } from "@/lib/session";
import { repoRefSchema } from "@/lib/validation";

export async function generateMetadata({ params }: PageProps<"/repos/[owner]/[repo]">): Promise<Metadata> {
  const { owner, repo } = await params;
  return { title: `${owner}/${repo}` };
}

export default async function RepoPage({ params }: PageProps<"/repos/[owner]/[repo]">) {
  await requireUser();
  const parsed = repoRefSchema.safeParse(await params);
  if (!parsed.success) notFound();

  let detail: RepoDetail;
  let coolify: CoolifyState;
  let dependabot: DependabotStatus | undefined;
  let canEnableDependabot = false;
  try {
    const repo = await findRepo(parsed.data.owner, parsed.data.repo);
    if (!repo) notFound();
    let manager: Awaited<ReturnType<typeof dependabotManager>>;
    [detail, coolify, dependabot, manager] = await Promise.all([
      getRepoDetail(repo),
      getCoolifyState(),
      // Only used to explain an empty "Update pull requests" list; never fails the page.
      getDependabotStatuses([repo]).then((s) => s[0]).catch(() => undefined),
      dependabotManager().catch(() => null),
    ]);
    canEnableDependabot = manager !== null;
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err; // let notFound() through
    logError("repo detail", err);
    return <ErrorPanel title="Couldn't load this repository" message={toFriendlyError(err).message} />;
  }

  const { overview } = detail;
  const { repo } = overview;
  const apps = appsForRepo(coolify, repo.fullName);
  const fixPrompt =
    detail.alerts.length > 0
      ? buildFixPrompt({
          fullName: repo.fullName,
          defaultBranch: repo.defaultBranch,
          alerts: detail.alerts,
          stuckPrs: detail.updatePrs
            .filter((p) => p.stuck)
            .map((p) => ({ number: p.number, title: p.title, updates: p.classification.updates })),
        })
      : null;

  return (
    <div className="space-y-10">
      <div>
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
          <ArrowLeftIcon size={16} />
          All repositories
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight">
              <span className="text-fg-muted">{repo.owner}/</span>
              {repo.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <HealthBadge level={overview.health.level} />
              <span className="text-sm text-fg-muted">{overview.health.reason}</span>
            </div>
            {overview.health.others.length > 0 ? (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-fg-muted marker:text-fg-subtle">
                {overview.health.others.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={repo.htmlUrl} className="pb-btn pb-btn-secondary" target="_blank" rel="noopener noreferrer">
              <ExternalLinkIcon size={16} />
              Open on GitHub
            </a>
            <RefreshButton />
          </div>
        </div>
      </div>

      <dl className="grid gap-3 sm:grid-cols-3">
        <Fact label={`CI on ${repo.defaultBranch}`}>
          <CiCell ci={overview.ci} branch={repo.defaultBranch} />
        </Fact>
        <Fact label="Required checks before merge">
          {detail.requiredChecks === true ? (
            <StatusText state="ok">On</StatusText>
          ) : detail.requiredChecks === false && detail.automergeBot ? (
            <StatusText state="warn">Off: automerge isn&apos;t protected</StatusText>
          ) : detail.requiredChecks === false ? (
            <span
              className="text-fg-muted"
              title="Nothing merges here on its own, so this is optional. You merge update PRs yourself, and Patchboard only offers Merge when checks pass."
            >
              Off <span className="text-fg-subtle">· optional, no bot automerges here</span>
            </span>
          ) : (
            <StatusText state="unknown">Couldn&apos;t check</StatusText>
          )}
        </Fact>
        <Fact label="Last update merged">
          <LastMergedCell lastMerged={overview.lastMerged} />
        </Fact>
      </dl>

      {detail.requiredChecks === false && detail.automergeBot ? <ProtectionCallout htmlUrl={repo.htmlUrl} branch={repo.defaultBranch} /> : null}

      <UpdatesSection
        detail={detail}
        apps={apps}
        fixPrompt={fixPrompt}
        dependabot={dependabot}
        canEnableDependabot={canEnableDependabot}
      />
      <OnboardPanel owner={repo.owner} repo={repo.name} defaultBranch={repo.defaultBranch} />
      <DeploymentsSection state={coolify} apps={apps} />
      <AlertsSection detail={detail} fixPrompt={fixPrompt} />
    </div>
  );
}

function ProtectionCallout({ htmlUrl, branch }: { htmlUrl: string; branch: string }) {
  const help = branchProtectionHelp(htmlUrl, branch);
  return (
    <Callout tone="warn" icon={<ShieldAlertIcon size={18} />}>
      <p className="font-semibold">{branch} doesn&apos;t require checks to pass before merging.</p>
      <p className="mt-1">
        Renovate is set up to automerge here, and nothing stops it from merging an update that breaks the build. Require
        checks so it only merges when CI passes. You can still push to {branch} yourself (step 3).
      </p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        {help.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <a href={help.url} className="mt-2 inline-flex items-center gap-1 font-semibold underline" target="_blank" rel="noopener noreferrer">
        Open branch settings <ExternalLinkIcon size={12} />
      </a>
    </Callout>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pb-card p-4">
      <dt className="text-xs font-medium text-fg-muted">{label}</dt>
      <dd className="mt-1.5">{children}</dd>
    </div>
  );
}

function SectionHeading({ title, count, children }: { title: string; count?: number; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <h2 className="text-lg font-semibold tracking-tight">
        {title}
        {count !== undefined ? <span className="ml-2 text-fg-subtle tabular-nums">{count}</span> : null}
      </h2>
      {children}
    </div>
  );
}

function AlertsSection({ detail, fixPrompt }: { detail: RepoDetail; fixPrompt: string | null }) {
  const { alertsSummary, alerts, overview } = detail;
  const settingsUrl = `${overview.repo.htmlUrl}/settings/security_analysis`;
  return (
    <section aria-label="Security alerts">
      <SectionHeading title="Security alerts" count={alertsSummary.state === "ok" ? alerts.length : undefined} />
      {alertsSummary.state === "disabled" ? (
        <div className="pb-card p-5">
          <StatusText state="warn">Dependabot alerts are turned off for this repository.</StatusText>
          <p className="mt-2 text-sm text-fg-muted">
            Without them, nobody tells you when a dependency has a known vulnerability. Turning them on is free and
            doesn&apos;t change your code.{" "}
            <a href={settingsUrl} className="pb-link" target="_blank" rel="noopener noreferrer">
              Turn on Dependabot alerts
            </a>
          </p>
        </div>
      ) : alertsSummary.state === "error" ? (
        <div className="pb-card p-5">
          <StatusText state="unknown">{alertsSummary.message}</StatusText>
        </div>
      ) : alerts.length === 0 ? (
        <div className="pb-card p-5">
          <StatusText state="ok">No open security alerts. Nice.</StatusText>
        </div>
      ) : (
        <>
          <FixGuide detail={detail} settingsUrl={settingsUrl} fixPrompt={fixPrompt} />
          <ul className="space-y-3">
            {alerts.map((a) => (
              <AlertItem key={a.number} alert={a} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * Alerts are fixed by updating the package. Patchboard doesn't edit code: a bot
 * opens the fix PRs and you merge them here.
 */
function FixGuide({
  detail,
  settingsUrl,
  fixPrompt,
}: {
  detail: RepoDetail;
  settingsUrl: string;
  fixPrompt: string | null;
}) {
  const { alerts, updatePrs, overview } = detail;
  const fixable = alerts.filter((a) => a.patchedVersion).length;
  const securityPrs = updatePrs.filter((p) => p.classification.kind === "security");
  const ready = securityPrs.filter((p) => p.readiness.canMerge).length;
  return (
    <div className="pb-card mb-4 p-5">
      <h3 className="font-semibold">How to fix these</h3>
      <p className="mt-1 text-sm text-fg-muted">
        {fixable === alerts.length
          ? alerts.length === 1
            ? "It has a fixed version: updating the package closes the alert."
            : `All ${alerts.length} have a fixed version: updating the package closes the alert.`
          : `${fixable} of ${alerts.length} have a fixed version. The rest can't be fixed by updating yet; their cards say what to do.`}
        {securityPrs.length > 0
          ? ` ${securityPrs.length} security fix ${securityPrs.length === 1 ? "PR is" : "PRs are"} already open above${
              ready > 0 ? `, ${ready} ready to merge` : ""
            }.`
          : ""}
      </p>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
        <li>
          <span className="font-medium">Let a bot open the fix PRs.</span>{" "}
          <span className="text-fg-muted">
            Quickest: turn on <em>Dependabot security updates</em> in the{" "}
            <a href={settingsUrl} className="pb-link" target="_blank" rel="noopener noreferrer">
              repository&apos;s security settings
            </a>
            ; GitHub then opens a pull request for each fixable alert. To turn it on for all your repositories at once,
            use{" "}
            <a href={`${getGithubWebUrl()}/settings/security_analysis`} className="pb-link" target="_blank" rel="noopener noreferrer">
              your account&apos;s security settings
            </a>{" "}
            (<em>Enable all</em>). Or use <em>Onboard repo</em> above and install the Renovate app: Renovate opens
            security fixes too, and keeps every other dependency up to date.
          </span>
        </li>
        <li>
          <span className="font-medium">Review and merge them here.</span>{" "}
          <span className="text-fg-muted">
            Fix PRs show up under <em>Update PRs</em>, marked as security fixes. When their checks pass, use{" "}
            <em>Merge</em>.
          </span>
        </li>
        <li>
          <span className="font-medium">The alert closes by itself</span>{" "}
          <span className="text-fg-muted">
            once the fix is on {overview.repo.defaultBranch}. Press Refresh to see it here.
          </span>
        </li>
      </ol>
      {fixPrompt ? (
        <div className="mt-4 border-t border-border pt-4">
          <p className="text-sm">
            <span className="font-medium">Bots stuck, or want it all done at once?</span>{" "}
            <span className="text-fg-muted">
              Copy this prompt into Claude Code (or another coding agent) opened in the project. It updates the packages
              for every alert above, checks the build, pushes to {overview.repo.defaultBranch}, and tells you what it
              couldn&apos;t fix.
            </span>
          </p>
          <div className="mt-3">
            <FixPromptButton prompt={fixPrompt} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AlertItem({ alert }: { alert: AlertView }) {
  const e = alert.explanation;
  return (
    <li className="pb-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={alert.severity} />
        <Badge tone={e.tone}>{e.headline}</Badge>
        <span className="ml-auto text-xs text-fg-subtle">opened {relativeTime(alert.createdAt)}</span>
      </div>
      <h3 className="mt-3 font-semibold">
        <code className="font-mono text-[0.95em]">{alert.packageName}</code>
        <span className="font-normal text-fg-muted">: {alert.summary || alert.ghsaId}</span>
      </h3>
      <p className="mt-2 text-sm text-fg-muted">{e.detail}</p>
      <p className="mt-1.5 text-sm text-fg">{e.fix}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-subtle">
        <span>{alert.ecosystem}</span>
        {alert.manifestPath ? <span className="font-mono">{alert.manifestPath}</span> : null}
        {alert.vulnerableRange ? <span>affected: {alert.vulnerableRange}</span> : null}
        <span>{alert.cveId ?? alert.ghsaId}</span>
        <a href={alert.htmlUrl} className="pb-link ml-auto inline-flex items-center gap-1" target="_blank" rel="noopener noreferrer">
          View on GitHub <ExternalLinkIcon size={12} />
        </a>
      </div>
    </li>
  );
}

function UpdatesSection({
  detail,
  apps,
  fixPrompt,
  dependabot,
  canEnableDependabot,
}: {
  detail: RepoDetail;
  apps: CoolifyApp[];
  fixPrompt: string | null;
  dependabot: DependabotStatus | undefined;
  canEnableDependabot: boolean;
}) {
  const { updatePrs, updatePrsError, overview } = detail;
  // Plain Dependabot PRs (no one else's commits) that could be applied together.
  const bundle = updatePrs.filter((p) => p.bot === "dependabot" && p.foreignCommits.length === 0);
  return (
    <section aria-label="Update pull requests">
      <SectionHeading title="Update pull requests" count={updatePrsError ? undefined : updatePrs.length} />
      {updatePrsError ? (
        <div className="pb-card p-5">
          <StatusText state="unknown">{updatePrsError}</StatusText>
        </div>
      ) : updatePrs.length === 0 ? (
        <NoUpdatePrs detail={detail} dependabot={dependabot} canEnable={canEnableDependabot} hasPrompt={Boolean(fixPrompt)} />
      ) : (
        <>
          {bundle.length >= 2 ? (
            <div className="pb-card mb-3 space-y-3 p-4 text-sm">
              <p>
                <span className="font-medium">{bundle.length} Dependabot PRs.</span>{" "}
                <span className="text-fg-muted">
                  Merging them one by one is slow: they change the same lockfile, so after each merge Dependabot
                  rebuilds the others, and every merge to {overview.repo.defaultBranch} triggers a new deploy. To do
                  them all in one commit (one deploy), copy this prompt into Claude Code opened in the project. Dependabot
                  then closes these PRs by itself.
                </span>
              </p>
              <FixPromptButton
                prompt={buildBundlePrompt({
                  fullName: overview.repo.fullName,
                  defaultBranch: overview.repo.defaultBranch,
                  prs: bundle.map((p) => ({ number: p.number, title: p.title, updates: p.classification.updates })),
                })}
                label={`Copy prompt: all ${bundle.length} in one commit`}
              />
              {dependabot?.grouped === false ? (
                <div className="space-y-2 border-t border-border pt-3">
                  <p className="text-fg-muted">
                    To stop this from happening again: group fix PRs, so Dependabot opens one PR per package manager
                    (one Merge, one deploy). Adds <code className="font-mono">.github/dependabot.yml</code> in one commit.
                  </p>
                  <EnableDependabotButton fullName={overview.repo.fullName} mode="group" />
                </div>
              ) : null}
            </div>
          ) : null}
          <ul className="space-y-3">
            {updatePrs.map((pr) => (
              <UpdateItem
                key={pr.number}
                pr={pr}
                owner={overview.repo.owner}
                repo={overview.repo.name}
                deployNote={deployNoteFor(apps, pr.baseRef)}
                fixPrompt={fixPrompt}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function UpdateItem({
  pr,
  owner,
  repo,
  deployNote,
  fixPrompt,
}: {
  pr: UpdatePrView;
  owner: string;
  repo: string;
  deployNote: string | null;
  fixPrompt: string | null;
}) {
  const e = pr.explanation;
  return (
    <li className="pb-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={e.tone}>{e.headline}</Badge>
        {pr.classification.updateType !== "unknown" ? (
          <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
            {pr.classification.updateType}
          </span>
        ) : null}
        <span className="ml-auto text-xs text-fg-subtle">
          {pr.bot === "renovate" ? "Renovate" : "Dependabot"} · opened {relativeTime(pr.createdAt)}
        </span>
      </div>
      <h3 className="mt-3 flex items-start gap-2 font-semibold">
        <PullRequestIcon size={18} className="mt-0.5 shrink-0 text-fg-subtle" />
        <a href={pr.htmlUrl} className="hover:text-accent hover:underline" target="_blank" rel="noopener noreferrer">
          {pr.title} <span className="font-normal text-fg-subtle">#{pr.number}</span>
        </a>
      </h3>
      <p className="mt-2 text-sm text-fg-muted">{e.detail}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <CiCell ci={pr.checks} />
          <span className="text-sm text-fg-muted">{pr.readiness.reason}</span>
        </div>
        <MergeButton
          owner={owner}
          repo={repo}
          number={pr.number}
          headSha={pr.headSha}
          title={pr.title}
          baseRef={pr.baseRef}
          canMerge={pr.readiness.canMerge}
          reason={pr.readiness.reason}
          riskHeadline={e.headline}
          riskTone={e.tone}
          deployNote={deployNote}
        />
      </div>
      {pr.stuck && pr.bot !== "other" ? (
        <BotRebase
          owner={owner}
          repo={repo}
          number={pr.number}
          htmlUrl={pr.htmlUrl}
          baseRef={pr.baseRef}
          bot={pr.bot}
          step={pr.stuck.step}
          ask={pr.stuck.ask}
          ageDays={daysSince(pr.createdAt)}
          foreign={pr.foreignCommits}
          updates={pr.classification.updates}
          fixPrompt={fixPrompt}
          oneClick={pr.bot === "renovate" || Boolean(getGithubUserToken())}
        />
      ) : null}
    </li>
  );
}


/**
 * An empty PR list means different things: nothing to fix, fix PRs still on
 * their way, or no bot set up to open them. Say which, and what to do.
 */
function NoUpdatePrs({
  detail,
  dependabot,
  canEnable,
  hasPrompt,
}: {
  detail: RepoDetail;
  dependabot: DependabotStatus | undefined;
  canEnable: boolean;
  hasPrompt: boolean;
}) {
  const { repo } = detail.overview;
  const alerts = detail.alertsSummary.state === "ok" ? detail.alertsSummary.total : 0;
  const settingsUrl = `${repo.htmlUrl}/settings/security_analysis`;
  const promptHint = hasPrompt ? " The fix prompt under the alerts below doesn't need to wait." : "";
  if (alerts === 0) {
    return (
      <div className="pb-card p-5">
        <StatusText state="ok">No open Renovate or Dependabot PRs.</StatusText>
      </div>
    );
  }
  const updates = dependabot?.securityUpdates ?? null;
  return (
    <div className="pb-card space-y-3 p-5 text-sm">
      {updates === true && dependabot?.paused ? (
        <p className="flex items-start gap-1.5">
          <AlertTriangleIcon size={16} className="mt-0.5 shrink-0 text-warn" />
          <span>
            No fix PRs: Dependabot security updates are <strong className="font-semibold">paused</strong> for this
            repository. Turn them back on in the{" "}
            <a href={settingsUrl} className="pb-link" target="_blank" rel="noopener noreferrer">
              repository&apos;s security settings
            </a>
            .{promptHint}
          </span>
        </p>
      ) : updates === true ? (
        <>
          <p className="flex items-start gap-1.5">
            <ClockIcon size={16} className="mt-0.5 shrink-0 text-fg-subtle" />
            <span>
              No fix PRs yet. Dependabot security updates are on, and Dependabot opens fix PRs in the background:
              usually within an hour of being turned on, sometimes longer with many alerts. Press{" "}
              <strong className="font-semibold">Refresh</strong> later. They&apos;ll appear here with a Merge button
              (and Fix this PR if one gets stuck).{promptHint}
            </span>
          </p>
          {alerts >= 2 && dependabot?.grouped === false ? (
            <div className="space-y-2 pl-6">
              <p className="text-fg-muted">
                With {alerts} alerts, group the fix PRs first: one PR per package manager instead of one per package, so
                one Merge and one deploy. (Adds <code className="font-mono">.github/dependabot.yml</code> in one commit.)
              </p>
              <EnableDependabotButton fullName={repo.fullName} mode="group" />
            </div>
          ) : null}
          <p className="pl-6 text-fg-muted">
            Dependabot skips alerts it can&apos;t fix with a simple update (for example, ones that need a new major
            version), so some alerts may never get a PR.
          </p>
        </>
      ) : updates === false ? (
        <>
          <p className="flex items-start gap-1.5">
            <AlertTriangleIcon size={16} className="mt-0.5 shrink-0 text-warn" />
            <span>
              No fix PRs will come: Dependabot security updates are <strong className="font-semibold">off</strong>{" "}
              for this repository, so nothing opens PRs for its {alerts === 1 ? "alert" : `${alerts} alerts`}.{promptHint}
            </span>
          </p>
          <div className="pl-6">
            {canEnable ? (
              <EnableDependabotButton fullName={repo.fullName} />
            ) : (
              <p className="text-fg-muted">
                Turn them on in the{" "}
                <a href={settingsUrl} className="pb-link" target="_blank" rel="noopener noreferrer">
                  repository&apos;s security settings
                </a>
                , or from the Repositories page once <code className="font-mono">GITHUB_USER_TOKEN</code> has
                Administration permission.
              </p>
            )}
          </div>
        </>
      ) : (
        <p className="flex items-start gap-1.5">
          <ClockIcon size={16} className="mt-0.5 shrink-0 text-fg-subtle" />
          <span>
            No fix PRs yet. If Dependabot security updates are on (check the{" "}
            <a href={settingsUrl} className="pb-link" target="_blank" rel="noopener noreferrer">
              repository&apos;s security settings
            </a>
            ), they appear here, usually within an hour. Press Refresh later.{promptHint}
          </span>
        </p>
      )}
    </div>
  );
}
