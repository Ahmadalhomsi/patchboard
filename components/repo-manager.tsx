"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { saveRepoPrefsAction } from "@/app/(app)/repositories/actions";
import { relativeTime } from "@/lib/format";
import { PRIORITIES, PRIORITY_LABEL, type Priority } from "@/lib/repo-prefs";
import { LockIcon, SearchIcon } from "./icons";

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
}: {
  repos: ManagedRepo[];
  trackNewRepos: boolean;
  databaseAvailable: boolean;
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

  const showOwner = useMemo(() => new Set(repos.map((r) => r.owner.toLowerCase())).size > 1, [repos]);
  const trackedCount = repos.filter((r) => prefs[r.fullName].tracked).length;

  const visible = repos.filter((r) => {
    const p = prefs[r.fullName];
    if (view === "tracked" && !p.tracked) return false;
    if (view === "ignored" && p.tracked) return false;
    return !query || r.fullName.toLowerCase().includes(query.toLowerCase());
  });
  const inactiveTracked = repos.filter((r) => prefs[r.fullName].tracked && isInactive(r, now));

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
      </div>

      <div className="overflow-x-auto rounded-card border border-border bg-surface">
        <table className="pb-table w-full min-w-[40rem]">
          <caption className="sr-only">Repositories the GitHub App can see</caption>
          <thead className="border-b border-border">
            <tr>
              <th scope="col" className="w-12 py-2.5 pl-4 pr-1">
                <span className="sr-only">On board</span>
              </th>
              <th scope="col" className="px-3 py-2.5">Repository</th>
              <th scope="col" className="w-36 px-3 py-2.5">Last push</th>
              <th scope="col" className="w-36 py-2.5 pl-3 pr-4">Priority</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-fg-muted">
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
