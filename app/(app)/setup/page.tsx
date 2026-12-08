import type { Metadata } from "next";
import { Callout } from "@/components/confirm-dialog";
import { ConnectGithub, DisconnectGithub } from "@/components/connect-github";
import { AlertTriangleIcon, CheckCircleIcon, ExternalLinkIcon, PlusIcon } from "@/components/icons";
import { StatusText } from "@/components/status";
import { getConfigChecks, getGithubConfig, getGithubWebUrl, type ConfigCheck } from "@/lib/config";
import { PROJECT_DOCS_URL } from "@/lib/constants";
import { getCoolifyState } from "@/lib/coolify";
import { databaseIsReachable } from "@/lib/db";
import { getAppInfo, listInstallations, type AppInfo, type InstallationInfo } from "@/lib/github/app";
import { checkUserToken } from "@/lib/github/bot-commands";
import { getStoredApp } from "@/lib/github/credentials";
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

const CONNECT_ERRORS: Record<string, string> = {
  state: "That setup link expired or was opened in another browser. Start again below.",
  env: "GitHub is configured with environment variables, which take precedence over one-click setup.",
  audit: "Patchboard couldn't write to its activity log (is the database up?), so nothing was saved.",
  exchange:
    "Patchboard couldn't fetch the new App's key from GitHub (the link is only valid for one hour). Delete the half-created App on GitHub, then try again.",
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SetupPage({ searchParams }: PageProps<"/setup">) {
  await requireUser();
  const params = await searchParams;
  const connectError =
    first(params.github) === "error"
      ? (CONNECT_ERRORS[first(params.reason) ?? ""] ?? "Connecting GitHub failed. Please try again.")
      : null;
  const justInstalled = ["install", "update"].includes(first(params.setup_action) ?? "");

  const [rawChecks, gh, dbOk, coolify, userToken] = await Promise.all([
    getConfigChecks(),
    getGithubConfig(),
    process.env.DATABASE_URL ? databaseIsReachable() : Promise.resolve(false),
    getCoolifyState(),
    checkUserToken(),
  ]);
  // GITHUB_USER_TOKEN gets a live test, not just "is it set".
  const checks: ConfigCheck[] = rawChecks.map((c) =>
    c.name !== "GITHUB_USER_TOKEN" || userToken.state === "none"
      ? c
      : userToken.state === "ok"
        ? {
            ...c,
            state: "ok",
            hint: `Works: Patchboard acts as @${userToken.login}. “Pull requests: Read and write” powers the Fix this PR buttons; “Administration: Read and write” lets the Repositories page turn on Dependabot.`,
          }
        : { ...c, state: "invalid", hint: userToken.message },
  );
  const stored = gh.source === "database" ? await getStoredApp() : null;

  let app: AppInfo | null = null;
  let installations: InstallationInfo[] = [];
  let githubError: string | null = null;
  if (gh.ok) {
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
          Everything Patchboard needs, and whether it&apos;s working. Secret values are never shown here.{" "}
          <a className="pb-link" href={PROJECT_DOCS_URL} target="_blank" rel="noopener noreferrer">
            Read the setup guide
          </a>
        </p>
      </div>

      <section aria-label="GitHub" className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">GitHub</h2>

        {connectError ? (
          <Callout tone="risk" icon={<AlertTriangleIcon size={18} />}>
            {connectError}
          </Callout>
        ) : null}
        {justInstalled && gh.ok ? (
          <Callout tone="ok" icon={<CheckCircleIcon size={18} />}>
            GitHub is connected and installed. Your repositories are now on the board.
          </Callout>
        ) : null}

        {!gh.ok && gh.source === "none" ? (
          dbOk ? (
            <ConnectGithub webHost={new URL(getGithubWebUrl()).host} />
          ) : (
            <div className="pb-card p-5">
              <StatusText state="fail">
                Connect the database first: one-click setup stores the GitHub App there.
              </StatusText>
            </div>
          )
        ) : null}

        {!gh.ok && gh.source !== "none" ? (
          <div className="pb-card flex flex-wrap items-center justify-between gap-4 p-5">
            <StatusText state="fail">{gh.problems.join(" ")}</StatusText>
            {gh.source === "database" && stored ? (
              <DisconnectGithub appName={stored.name} appUrl={stored.htmlUrl} />
            ) : null}
          </div>
        ) : null}

        {gh.ok && githubError ? (
          <div className="pb-card p-5">
            <StatusText state="fail">{githubError}</StatusText>
          </div>
        ) : null}

        {gh.ok && app ? (
          <>
            <div className="pb-card flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <StatusText state="ok">
                  Connected as <strong>{app.name}</strong>
                </StatusText>
                <p className="mt-1 text-sm text-fg-muted">
                  {gh.source === "env" ? "Set with environment variables. " : "Connected with one-click setup. "}
                  Installed on {installations.length} account{installations.length === 1 ? "" : "s"}
                  {installations.length > 0 ? `: ${installations.map((i) => i.account).join(", ")}` : ""}.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={app.installUrl} className="pb-btn pb-btn-primary" target="_blank" rel="noopener noreferrer">
                  <PlusIcon size={16} />
                  {installations.length === 0 ? "Install on your repos" : "Install on more repos"}
                </a>
                <a href={app.htmlUrl} className="pb-btn pb-btn-secondary" target="_blank" rel="noopener noreferrer">
                  <ExternalLinkIcon size={16} />
                  App page
                </a>
                {gh.source === "database" ? <DisconnectGithub appName={app.name} appUrl={app.htmlUrl} /> : null}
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
                    <a className="pb-link" href={i.htmlUrl} target="_blank" rel="noopener noreferrer">
                      Review and accept
                    </a>
                  </p>
                </div>
              ))}
          </>
        ) : null}
      </section>

      <section aria-label="Configuration" className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">Configuration</h2>
        <p className="max-w-2xl text-sm text-fg-muted">
          These are environment variables on your server (for example in Coolify).
        </p>
        <div className="pb-card divide-y divide-border">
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
              {dbOk
                ? "The activity log is being recorded."
                : "Write actions are disabled until the database is reachable, because every action must be logged."}
            </p>
          </div>
        </div>
      </section>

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
