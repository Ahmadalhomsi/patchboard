"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  enableDependabotAction,
  getDependabotStatusAction,
  groupDependabotAction,
  saveRepoPrefsAction,
} from "@/app/(app)/repositories/actions";
import {
  canGroup,
  DEPENDABOT_STATE_LABEL,
  dependabotState,
  needsTurningOn,
  type DependabotStatus,
} from "@/lib/dependabot";
import { relativeTime } from "@/lib/format";
import { PRIORITIES, PRIORITY_LABEL, type Priority } from "@/lib/repo-prefs";
import { ConfirmDialog } from "./confirm-dialog";
import { AlertTriangleIcon, CheckCircleIcon, LockIcon, SearchIcon } from "./icons";

export type DependabotManager = { kind: "token"; login: string } | { kind: "app" } | null;

export type ManagedRepo = {
  fullName: string;
  owner: string;
  name: string;
  isPrivate: boolean;
  fork: boolean;
  pushedAt: string | null;
  tracked: boolean;
  priority: Priority;
  isNew: boolean;
};

type Pref = { tracked: boolean; priority: Priority };
type View = "all" | "tracked" | "ignored";

const INACTIVE_DAYS = 180;

function isInactive(r: ManagedRepo, now: number): boolean {
  return !r.pushedAt || now - new Date(r.pushedAt).getTime() > INACTIVE_DAYS * 86_400_000;
}

export function RepoManager({
  repos,
  trackNewRepos: initialTrackNew,
  databaseAvailable,
  dependabotManager,
}: {
  repos: ManagedRepo[];
  trackNewRepos: boolean;
  databaseAvailable: boolean;
  dependabotManager: DependabotManager;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(() => toPrefs(repos));
  const [prefs, setPrefs] = useState(saved);
  const [savedTrackNew, setSavedTrackNew] = useState(initialTrackNew);
  const [trackNew, setTrackNew] = useState(initialTrackNew);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("all");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [now] = useState(() => Date.now());

  // Dependabot status loads after the page, so a long repository list stays fast.
  const [dependabot, setDependabot] = useState<Record<string, DependabotStatus> | null>(null);
  const [dependabotError, setDependabotError] = useState<string | null>(null);
  const [enableTargets, setEnableTargets] = useState<string[] | null>(null);
  const [enabling, startEnabling] = useTransition();
  const [enableMessage, setEnableMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [groupToo, setGroupToo] = useState(true);
  const [groupTargets, setGroupTargets] = useState<string[] | null>(null);

  const loadDependabot = async (names: string[]) => {
    const res = await getDependabotStatusAction({ repos: names });
    if (!res.ok) {
      setDependabotError(res.error);
      return;
    }
    setDependabot((prev) => ({ ...(prev ?? {}), ...Object.fromEntries(res.data.map((d) => [d.fullName, d])) }));
  };

  useEffect(() => {
    if (repos.length === 0) return;
    let cancelled = false;
    getDependabotStatusAction({ repos: repos.slice(0, 500).map((r) => r.fullName) }).then((res) => {
      if (cancelled) return;
      if (res.ok) setDependabot(Object.fromEntries(res.data.map((d) => [d.fullName, d])));
      else setDependabotError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [repos]);

  const enable = (names: string[]) =>
    startEnabling(async () => {
      setEnableMessage(null);
      const res = await enableDependabotAction({ repos: names, group: groupToo });
      // Reload the statuses first, so the message and the table agree.
      await loadDependabot(names);
      setEnableTargets(null);
      setEnableMessage(res.ok ? { ok: true, text: res.data.message } : { ok: false, text: res.error });
    });

  const showOwner = useMemo(() => new Set(repos.map((r) => r.owner.toLowerCase())).size > 1, [repos]);
  const trackedCount = repos.filter((r) => prefs[r.fullName].tracked).length;

  const visible = repos.filter((r) => {
    const p = prefs[r.fullName];
    if (view === "tracked" && !p.tracked) return false;
    if (view === "ignored" && p.tracked) return false;
    return !query || r.fullName.toLowerCase().includes(query.toLowerCase());
  });
  const inactiveTracked = repos.filter((r) => prefs[r.fullName].tracked && isInactive(r, now));
  const group = (names: string[]) =>
    startEnabling(async () => {
      setEnableMessage(null);
      const res = await groupDependabotAction({ repos: names });
      await loadDependabot(names);
      setGroupTargets(null);
      setEnableMessage(res.ok ? { ok: true, text: res.data.message } : { ok: false, text: res.error });
    });

  const visibleUngrouped = dependabot ? visible.filter((r) => canGroup(dependabot[r.fullName])).map((r) => r.fullName) : [];
  const visibleWithoutDependabot = dependabot
    ? visible.filter((r) => needsTurningOn(dependabot[r.fullName])).map((r) => r.fullName)
    : [];

  const changes =
    repos.filter((r) => {
      const a = prefs[r.fullName];
      const b = saved[r.fullName];
      return a.tracked !== b.tracked || a.priority !== b.priority;
    }).length + Number(trackNew !== savedTrackNew);

  const update = (names: string[], patch: Partial<Pref>) => {
    setMessage(null);
    setPrefs((prev) => {
      const next = { ...prev };
      for (const n of names) next[n] = { ...next[n], ...patch };
      return next;
    });
  };

  const save = () => {
    startTransition(async () => {
      const result = await saveRepoPrefsAction({
        trackNewRepos: trackNew,
        repos: repos.map((r) => ({ fullName: r.fullName, ...prefs[r.fullName] })),
      });
      if (result.ok) {
        setSaved(prefs);
        setSavedTrackNew(trackNew);
        setMessage({ ok: true, text: result.data.message });
        router.refresh();
      } else {
        setMessage({ ok: false, text: result.error });
      }
    });
  };

  const discard = () => {
    setPrefs(saved);
    setTrackNew(savedTrackNew);
    setMessage(null);
  };

  return (
    <div className="space-y-5">
      {!databaseAvailable ? (
        <p role="alert" className="rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-warn-strong">
          Patchboard can&apos;t reach its database, so changes can&apos;t be saved right now. Every repository is shown
          on the board until it can.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show" className="flex gap-1">
          {(
            [
              ["all", "All", repos.length],
              ["tracked", "Tracked", trackedCount],
              ["ignored", "Ignored", repos.length - trackedCount],
            ] as const
          ).map(([v, label, n]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[0.8125rem] transition-colors ${
                view === v
                  ? "border-border-strong bg-surface text-fg"
                  : "border-transparent text-fg-muted hover:bg-surface-muted hover:text-fg"
              }`}
            >
              {label}
              <span className="tabular text-fg-subtle">{n}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <SearchIcon size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <label htmlFor="repo-search" className="sr-only">
              Search repositories
            </label>
            <input
              id="repo-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search repositories"
              className="pb-input w-60 pl-8"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-fg-muted">
        <span>Bulk:</span>
        <button
          type="button"
          className="pb-btn pb-btn-secondary pb-btn-sm"
          onClick={() => update(visible.map((r) => r.fullName), { tracked: true })}
          disabled={visible.length === 0}
        >
          Track {visible.length === repos.length ? "all" : `${visible.length} shown`}
        </button>
        <button
          type="button"
          className="pb-btn pb-btn-secondary pb-btn-sm"
          onClick={() => update(visible.map((r) => r.fullName), { tracked: false })}
          disabled={visible.length === 0}
        >
          Ignore {visible.length === repos.length ? "all" : `${visible.length} shown`}
        </button>
        <button
          type="button"
          className="pb-btn pb-btn-secondary pb-btn-sm"
          onClick={() => update(inactiveTracked.map((r) => r.fullName), { tracked: false })}
          disabled={inactiveTracked.length === 0}
          title={`Repositories with no push in the last ${INACTIVE_DAYS} days`}
        >
          Ignore inactive ({inactiveTracked.length})
        </button>
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
        <button
          type="button"
          className="pb-btn pb-btn-secondary pb-btn-sm"
          onClick={() => setEnableTargets(visibleWithoutDependabot)}
          disabled={!dependabotManager || visibleWithoutDependabot.length === 0 || enabling}
          title={
            dependabotManager
              ? "Turn on Dependabot alerts and security updates for the shown repositories that don't have them"
              : "Needs admin rights: see the note below"
          }
        >
          {enabling
            ? "Turning on…"
            : dependabot
              ? `Turn on Dependabot (${visibleWithoutDependabot.length})`
              : "Turn on Dependabot"}
        </button>
        <button
          type="button"
          className="pb-btn pb-btn-secondary pb-btn-sm"
          onClick={() => setGroupTargets(visibleUngrouped)}
          disabled={visibleUngrouped.length === 0 || enabling}
          title="Have Dependabot open one fix PR per package manager instead of one per package"
        >
          Group fix PRs{dependabot ? ` (${visibleUngrouped.length})` : ""}
        </button>
      </div>

      {enableMessage ? (
        <p
          role="status"
          className={`flex items-start gap-1.5 text-[0.8125rem] ${enableMessage.ok ? "text-fg" : "text-risk"}`}
        >
          {enableMessage.ok ? (
            <CheckCircleIcon size={14} className="mt-0.5 shrink-0 text-ok" />
          ) : (
            <AlertTriangleIcon size={14} className="mt-0.5 shrink-0" />
          )}
          {enableMessage.text}
        </p>
      ) : null}
      {!dependabotManager && visibleWithoutDependabot.length > 0 ? (
        <p className="text-[0.8125rem] text-fg-muted">
          To turn on Dependabot from here, Patchboard needs admin rights on those repositories. On GitHub, edit the
          fine-grained token you use as <code className="font-mono">GITHUB_USER_TOKEN</code> and add{" "}
          <strong className="font-medium text-fg">Administration: Read and write</strong> (or create one with Pull
          requests and Administration). Setup shows when it works.
        </p>
      ) : null}
      {dependabotError ? (
        <p className="text-[0.8125rem] text-fg-muted">Couldn&apos;t load Dependabot status: {dependabotError}</p>
      ) : null}

      <div className="overflow-x-auto rounded-card border border-border bg-surface">
        <table className="pb-table w-full min-w-[48rem]">
          <caption className="sr-only">Repositories the GitHub App can see</caption>
          <thead className="border-b border-border">
            <tr>
              <th scope="col" className="w-12 py-2.5 pl-4 pr-1">
                <span className="sr-only">On board</span>
              </th>
              <th scope="col" className="px-3 py-2.5">Repository</th>
              <th scope="col" className="w-36 px-3 py-2.5">Last push</th>
              <th scope="col" className="w-48 px-3 py-2.5">Dependabot</th>
              <th scope="col" className="w-36 py-2.5 pl-3 pr-4">Priority</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-fg-muted">
                  No repositories match.
                </td>
              </tr>
            ) : (
              visible.map((r) => {
                const p = prefs[r.fullName];
                const changed = p.tracked !== saved[r.fullName].tracked || p.priority !== saved[r.fullName].priority;
                const id = `track-${r.fullName.replace(/[^\w-]/g, "_")}`;
                return (
                  <tr key={r.fullName} className={p.tracked ? undefined : "bg-surface-muted/40"}>
                    <td className="py-2 pl-4 pr-1">
                      <input
                        id={id}
                        type="checkbox"
                        aria-label={`Show ${r.fullName} on the board`}
                        checked={p.tracked}
                        onChange={(e) => update([r.fullName], { tracked: e.target.checked })}
                        className="size-4 accent-[var(--pb-fg)]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <label htmlFor={id} className="inline-flex cursor-pointer items-center gap-1.5">
                        <span className={p.tracked ? "font-medium text-fg" : "text-fg-muted"}>
                          {showOwner ? <span className="font-normal text-fg-subtle">{r.owner}/</span> : null}
                          {r.name}
                        </span>
                        {r.isPrivate ? (
                          <LockIcon size={12} className="text-fg-subtle" aria-label="Private" aria-hidden={false} role="img" />
                        ) : null}
                        {r.fork ? <span className="text-xs text-fg-subtle">fork</span> : null}
                        {r.isNew ? (
                          <span className="rounded-sm bg-accent-soft px-1 text-[0.6875rem] font-medium text-accent-soft-fg">
                            New
                          </span>
                        ) : null}
                        {changed ? <span className="text-xs text-warn">· unsaved</span> : null}
                      </label>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-fg-muted">
                      <span suppressHydrationWarning className={isInactive(r, now) ? "text-fg-subtle" : undefined}>
                        {r.pushedAt ? relativeTime(r.pushedAt) : "never"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <DependabotCell
                        status={dependabot?.[r.fullName]}
                        loading={dependabot === null && !dependabotError}
                        canEnable={Boolean(dependabotManager) && !enabling}
                        onEnable={() => setEnableTargets([r.fullName])}
                        onGroup={enabling ? undefined : () => setGroupTargets([r.fullName])}
                      />
                    </td>
                    <td className="py-2 pl-3 pr-4">
                      <label htmlFor={`${id}-priority`} className="sr-only">
                        Priority of {r.fullName}
                      </label>
                      <select
                        id={`${id}-priority`}
                        value={p.priority}
                        disabled={!p.tracked}
                        onChange={(e) => update([r.fullName], { priority: e.target.value as Priority })}
                        className="pb-input h-7 w-28 pr-6 disabled:opacity-50"
                      >
                        {PRIORITIES.map((pr) => (
                          <option key={pr} value={pr}>
                            {PRIORITY_LABEL[pr]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={enableTargets !== null}
        title={`Turn on Dependabot for ${enableTargets?.length ?? 0} ${enableTargets?.length === 1 ? "repository" : "repositories"}?`}
        confirmLabel="Turn on"
        busy={enabling}
        onConfirm={() => enableTargets && enable(enableTargets)}
        onClose={() => setEnableTargets(null)}
      >
        <div className="space-y-3 text-sm text-fg-muted">
          <p>For each repository, GitHub turns on:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <span className="text-fg">Dependabot alerts</span> (and the dependency graph): you see known
              vulnerabilities in its dependencies.
            </li>
            <li>
              <span className="text-fg">Dependabot security updates</span>: Dependabot opens a pull request to fix each
              alert it can. Nothing is merged without you.
            </li>
          </ul>
          <p>
            Your app&apos;s code isn&apos;t changed, and only these repositories are affected, not your whole account.{" "}
            {dependabotManager?.kind === "token"
              ? `GitHub records the change as @${dependabotManager.login}.`
              : "The change is made with Patchboard's GitHub App."}{" "}
            You can turn it off again in each repository&apos;s settings.
          </p>
          <label className="flex items-start gap-2 rounded-md border border-border p-3 text-fg">
            <input
              type="checkbox"
              checked={groupToo}
              onChange={(e) => setGroupToo(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--pb-fg)]"
            />
            <span>
              Also group fix PRs: one PR per package manager instead of one per package, so one merge and one deploy.
              <span className="block text-xs text-fg-muted">
                Adds <code className="font-mono">.github/dependabot.yml</code> to each default branch (one commit each;
                a repo Coolify deploys on push rebuilds once). Repos with their own file are left alone.
              </span>
            </span>
          </label>
          {enableTargets && enableTargets.length > 1 ? (
            <p className="text-xs text-fg-subtle">
              {enableTargets.slice(0, 8).join(", ")}
              {enableTargets.length > 8 ? ` and ${enableTargets.length - 8} more` : ""}
            </p>
          ) : null}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={groupTargets !== null}
        title={`Group fix PRs for ${groupTargets?.length ?? 0} ${groupTargets?.length === 1 ? "repository" : "repositories"}?`}
        confirmLabel="Group fix PRs"
        busy={enabling}
        onConfirm={() => groupTargets && group(groupTargets)}
        onClose={() => setGroupTargets(null)}
      >
        <div className="space-y-3 text-sm text-fg-muted">
          <p>
            Dependabot then opens <span className="text-fg">one fix PR per package manager</span> instead of one per
            package: one merge, one deploy, and no waiting for the others to be rebuilt.
          </p>
          <p>
            GitHub has no API for its &ldquo;Grouped security updates&rdquo; switch, so Patchboard adds a small{" "}
            <code className="font-mono">.github/dependabot.yml</code> to each repository&apos;s default branch (one commit
            each). It only groups security fixes; it doesn&apos;t turn on routine version updates. Delete the file to undo.
          </p>
          <p>
            If Coolify deploys one of these repositories on every push, it rebuilds once for this commit. Repositories
            that already have their own <code className="font-mono">dependabot.yml</code> are left alone and listed.
          </p>
          {groupTargets && groupTargets.length > 1 ? (
            <p className="text-xs text-fg-subtle">
              {groupTargets.slice(0, 8).join(", ")}
              {groupTargets.length > 8 ? ` and ${groupTargets.length - 8} more` : ""}
            </p>
          ) : null}
        </div>
      </ConfirmDialog>

      <fieldset className="rounded-card border border-border bg-surface px-4 py-3">
        <legend className="px-1 text-[0.8125rem] font-medium">New repositories</legend>
        <p className="text-fg-muted">When the GitHub App gets access to a repository you haven&apos;t seen here yet:</p>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          <label className="inline-flex items-center gap-2">
            <input
              type="radio"
              name="track-new"
              checked={trackNew}
              onChange={() => setTrackNew(true)}
              className="accent-[var(--pb-fg)]"
            />
            Show it on the board
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="radio"
              name="track-new"
              checked={!trackNew}
              onChange={() => setTrackNew(false)}
              className="accent-[var(--pb-fg)]"
            />
            Ignore it until I track it here
          </label>
        </div>
      </fieldset>

      <div
        className={`sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-card border px-4 py-2.5 shadow-overlay ${
          changes > 0 ? "border-border-strong bg-surface" : "border-border bg-surface"
        }`}
      >
        <p role="status" className={message && !message.ok ? "text-risk" : "text-fg-muted"}>
          {message
            ? message.text
            : changes > 0
              ? `${changes} unsaved ${changes === 1 ? "change" : "changes"}`
              : `${trackedCount} of ${repos.length} repositories on the board. Ignored ones aren't checked at all.`}
        </p>
        <div className="flex gap-2">
          <button type="button" className="pb-btn pb-btn-ghost" onClick={discard} disabled={changes === 0 || pending}>
            Discard
          </button>
          <button
            type="button"
            className="pb-btn pb-btn-primary"
            onClick={save}
            disabled={changes === 0 || pending || !databaseAvailable}
          >
            {pending ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

function toPrefs(repos: ManagedRepo[]): Record<string, Pref> {
  return Object.fromEntries(repos.map((r) => [r.fullName, { tracked: r.tracked, priority: r.priority }]));
}

function DependabotCell({
  status,
  loading,
  canEnable,
  onEnable,
  onGroup,
}: {
  status: DependabotStatus | undefined;
  loading: boolean;
  canEnable: boolean;
  onEnable: () => void;
  onGroup?: () => void;
}) {
  if (loading) return <span className="text-fg-subtle">Checking…</span>;
  const state = dependabotState(status);
  const tone =
    state === "on" ? "text-ok" : state === "partial" ? "text-warn" : state === "off" ? "text-fg-muted" : "text-fg-subtle";
  const title =
    state === "on"
      ? "Alerts and security updates are on"
      : state === "partial"
        ? status?.paused
          ? "Security updates are paused"
          : "Alerts are on, but Dependabot won't open fix PRs"
        : state === "off"
          ? "No Dependabot alerts or fix PRs"
          : status?.alerts === true
            ? "Alerts are on. Whether security updates are on can only be read with admin rights."
            : "Patchboard can't read this setting without admin rights";
  return (
    <span className="inline-flex items-center gap-2">
      <span className={tone} title={title}>
        {state === "unknown" && status?.alerts === true ? "Alerts on" : DEPENDABOT_STATE_LABEL[state]}
      </span>
      {state === "on" && status?.grouped ? (
        <span className="text-xs text-fg-subtle" title="Fix PRs are grouped: one per package manager">
          grouped
        </span>
      ) : null}
      {canGroup(status) && onGroup ? (
        <button type="button" className="text-xs text-fg-muted underline-offset-2 hover:text-fg hover:underline" onClick={onGroup}>
          Group
        </button>
      ) : null}
      {state !== "on" && canEnable ? (
        <button type="button" className="text-xs text-fg-muted underline-offset-2 hover:text-fg hover:underline" onClick={onEnable}>
          Turn on
        </button>
      ) : null}
    </span>
  );
}
