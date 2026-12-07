import type { CoolifyApp, CoolifyState } from "@/lib/coolify";
import { relativeTime } from "@/lib/format";
import { ExternalLinkIcon, RocketIcon } from "./icons";
import { Badge, StatusText } from "./status";

/** Board cell: the latest deployment of the app(s) built from this repo. */
export function DeploymentCell({ apps }: { apps: CoolifyApp[] }) {
  if (apps.length === 0) return <span className="text-sm text-fg-subtle">Not on Coolify</span>;
  return (
    <ul className="space-y-1.5">
      {apps.slice(0, 2).map((app) => (
        <li key={app.uuid} className="text-sm">
          {app.latest ? (
            <a href={app.latest.logsUrl} className="group inline-flex flex-col" rel="noreferrer" title={`Open ${app.name} logs in Coolify`}>
              <Badge tone={app.latest.tone}>{app.latest.label}</Badge>
              <span className="mt-0.5 text-xs text-fg-subtle group-hover:text-fg">
                {app.name} · {relativeTime(app.latest.createdAt)}
              </span>
            </a>
          ) : (
            <span className="text-xs text-fg-subtle">{app.name}: no deployments yet</span>
          )}
        </li>
      ))}
      {apps.length > 2 ? <li className="text-xs text-fg-subtle">+{apps.length - 2} more</li> : null}
    </ul>
  );
}

/** Repo page section listing every Coolify app built from this repo. */
export function DeploymentsSection({ state, apps }: { state: CoolifyState; apps: CoolifyApp[] }) {
  if (!state.enabled) return null;
  return (
    <section aria-label="Deployments">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          Deployments <span className="font-normal text-fg-subtle">(Coolify, read-only)</span>
        </h2>
      </div>
      {state.error ? (
        <div className="pb-card p-5">
          <StatusText state="unknown">{state.error}</StatusText>
        </div>
      ) : apps.length === 0 ? (
        <div className="pb-card p-5 text-sm text-fg-muted">
          No Coolify application is built from this repository.
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {apps.map((app) => (
            <li key={app.uuid} className="pb-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <RocketIcon size={16} className="shrink-0 text-fg-subtle" />
                    <span className="truncate">{app.name}</span>
                  </h3>
                  <p className="mt-1 text-xs text-fg-subtle">
                    {app.branch ? `Deploys from ${app.branch}` : "Branch unknown"} · {app.appStatus}
                    {app.autoDeploy === false ? " · auto-deploy off" : ""}
                  </p>
                </div>
                {app.latest ? <Badge tone={app.latest.tone}>{app.latest.label}</Badge> : null}
              </div>
              {app.latest ? (
                <div className="mt-3 text-sm">
                  <p className="truncate text-fg-muted" title={app.latest.commitMessage ?? undefined}>
                    {app.latest.commit ? <code className="mr-1.5 font-mono text-xs">{app.latest.commit}</code> : null}
                    {app.latest.commitMessage ?? "No commit message"}
                  </p>
                  <p className="mt-1 text-xs text-fg-subtle">{relativeTime(app.latest.createdAt)}</p>
                </div>
              ) : (
                <p className="mt-3 text-sm text-fg-muted">No deployments yet.</p>
              )}
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {app.latest ? (
                  <a href={app.latest.logsUrl} className="pb-link inline-flex items-center gap-1" rel="noreferrer">
                    View logs in Coolify <ExternalLinkIcon size={12} />
                  </a>
                ) : null}
                {app.url ? (
                  <a href={app.url} className="pb-link inline-flex items-center gap-1" rel="noreferrer">
                    Open app <ExternalLinkIcon size={12} />
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
