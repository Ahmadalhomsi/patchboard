import type { Metadata } from "next";
import { StatusText } from "@/components/status";
import { ExternalLinkIcon, PlusIcon } from "@/components/icons";
import { getConfigChecks, getGithubConfig, type ConfigCheck } from "@/lib/config";
import { PROJECT_DOCS_URL } from "@/lib/constants";
import { getCoolifyState } from "@/lib/coolify";
import { databaseIsReachable } from "@/lib/db";
import { getAppInfo, listInstallations, type AppInfo, type InstallationInfo } from "@/lib/github/app";
import { toFriendlyError } from "@/lib/github/errors";
import { checkPermissions } from "@/lib/github/permissions";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Setup" };

const CHECK_STATE: Record<ConfigCheck["state"], { state: "ok" | "fail" | "warn" | "none"; label: string }> = {
  ok: { state: "ok", label: "Configured" },
  missing: { state: "fail", label: "Missing" },
  invalid: { state: "warn", label: "Needs fixing" },
  optional: { state: "none", label: "Not set (optional)" },
};

export default async function SetupPage() {
  await requireUser();
  const checks = getConfigChecks();
  const [dbOk, coolify] = await Promise.all([
    process.env.DATABASE_URL ? databaseIsReachable() : Promise.resolve(false),
    getCoolifyState(),
  ]);

  let app: AppInfo | null = null;
  let installations: InstallationInfo[] = [];
  let githubError: string | null = null;
  if (getGithubConfig().ok) {
    try {
      [app, installations] = await Promise.all([getAppInfo(), listInstallations()]);
    } catch (err) {
      githubError = toFriendlyError(err).message;
    }
  }

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Setup</h1>
        <p className="mt-1 max-w-2xl text-fg-muted">
          Everything Patchboard needs, and whether it&apos;s working. Settings are environment variables on your
          server (for example in Coolify). Values are never shown here.{" "}
          <a className="pb-link" href={PROJECT_DOCS_URL} rel="noreferrer">
            Read the setup guide
          </a>
        </p>
      </div>

      <section aria-label="Configuration" className="pb-card divide-y divide-border">
        {checks.map((c) => (
          <div key={c.name} className="flex flex-wrap items-start gap-x-6 gap-y-2 p-4 sm:px-5">
            <div className="min-w-[14rem] flex-1">
              <div className="font-medium">{c.label}</div>
              <code className="text-xs text-fg-subtle">{c.name}</code>
            </div>
            <div className="w-40">
              <StatusText state={CHECK_STATE[c.state].state}>{CHECK_STATE[c.state].label}</StatusText>
            </div>
            <p className="min-w-[14rem] flex-[2] text-sm text-fg-muted">{c.hint}</p>
          </div>
        ))}
        <div className="flex flex-wrap items-start gap-x-6 gap-y-2 p-4 sm:px-5">
          <div className="min-w-[14rem] flex-1">
            <div className="font-medium">Database reachable</div>
            <code className="text-xs text-fg-subtle">live check</code>
          </div>
          <div className="w-40">
            {dbOk ? <StatusText state="ok">Connected</StatusText> : <StatusText state="fail">Unreachable</StatusText>}
          </div>
          <p className="min-w-[14rem] flex-[2] text-sm text-fg-muted">
            {dbOk ? "The activity log is being recorded." : "Write actions are disabled until the database is reachable, because every action must be logged."}
          </p>
        </div>
      </section>

      {getGithubConfig().ok ? (
        <section aria-label="GitHub App" className="space-y-4">
          <h2 className="text-lg font-semibold tracking-tight">GitHub App</h2>
          {githubError ? (
            <div className="pb-card p-5">
              <StatusText state="fail">{githubError}</StatusText>
            </div>
          ) : app ? (
            <>
              <div className="pb-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <StatusText state="ok">
                    Connected as <strong>{app.name}</strong>
                  </StatusText>
                  <p className="mt-1 text-sm text-fg-muted">
                    Installed on {installations.length} account{installations.length === 1 ? "" : "s"}
                    {installations.length > 0 ? `: ${installations.map((i) => i.account).join(", ")}` : ""}.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={app.installUrl} className="pb-btn pb-btn-primary" rel="noreferrer">
                    <PlusIcon size={16} />
                    Install on more repos
                  </a>
                  <a href={app.htmlUrl} className="pb-btn pb-btn-secondary" rel="noreferrer">
                    <ExternalLinkIcon size={16} />
                    App page
                  </a>
                </div>
              </div>

              <div className="pb-card overflow-x-auto">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <caption className="sr-only">GitHub App permissions</caption>
                  <thead className="border-b border-border bg-surface-muted text-xs font-semibold uppercase tracking-wide text-fg-muted">
                    <tr>
                      <th scope="col" className="px-5 py-3">Permission</th>
                      <th scope="col" className="px-4 py-3">Needed</th>
                      <th scope="col" className="px-4 py-3">Status</th>
                      <th scope="col" className="px-4 py-3">Why</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {checkPermissions(app.permissions).map((p) => (
                      <tr key={p.key} className="align-top">
                        <th scope="row" className="px-5 py-3 font-medium">{p.label}</th>
                        <td className="px-4 py-3 capitalize">
                          {p.level}
                          {p.optional ? <span className="text-fg-subtle"> (optional)</span> : null}
                        </td>
                        <td className="px-4 py-3">
                          {p.ok ? (
                            <StatusText state="ok">Granted</StatusText>
                          ) : p.optional ? (
                            <StatusText state="warn">Not granted</StatusText>
                          ) : (
                            <StatusText state="fail">Missing</StatusText>
                          )}
                        </td>
                        <td className="px-4 py-3 text-fg-muted">{p.why}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {installations
                .filter((i) => checkPermissions(i.permissions).some((p) => !p.ok && !p.optional))
                .map((i) => (
                  <div key={i.id} className="pb-card p-5">
                    <StatusText state="warn">
                      The installation on <strong>{i.account}</strong> hasn&apos;t accepted all permissions yet.
                    </StatusText>
                    <p className="mt-1 text-sm text-fg-muted">
                      When you add permissions to a GitHub App, each installation must approve them.{" "}
                      <a className="pb-link" href={i.htmlUrl} rel="noreferrer">
                        Review and accept
                      </a>
                    </p>
                  </div>
                ))}
            </>
          ) : null}
        </section>
      ) : null}

      {coolify.enabled ? (
        <section aria-label="Coolify" className="space-y-4">
          <h2 className="text-lg font-semibold tracking-tight">Coolify</h2>
          <div className="pb-card p-5">
            {coolify.error ? (
              <StatusText state="fail">{coolify.error}</StatusText>
            ) : (
              <>
                <StatusText state="ok">
                  Connected to <strong>{new URL(coolify.baseUrl).host}</strong>
                </StatusText>
                <p className="mt-1 text-sm text-fg-muted">
                  {coolify.apps.length} application{coolify.apps.length === 1 ? "" : "s"} linked to a Git repository.
                  Patchboard only reads deployment status; it never starts a deployment.
                </p>
              </>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
