import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, ErrorPanel } from "@/components/empty-state";
import { StatusText } from "@/components/status";
import { db } from "@/lib/db";
import { absoluteTime, relativeTime } from "@/lib/format";
import { logError } from "@/lib/log";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Activity" };

const PAGE_SIZE = 50;

const ACTION_LABELS: Record<string, string> = {
  "auth.signin": "Sign-in",
  "pr.merge": "Merge update PR",
  "pr.bot-command": "Ask bot to rebuild PR",
  "repo.onboard": "Onboard repository",
  "github.connect": "Connect GitHub",
  "github.disconnect": "Disconnect GitHub",
  "repos.preferences": "Change tracked repositories",
  "repos.dependabot": "Turn on Dependabot",
  "repos.dependabot-group": "Group Dependabot fix PRs",
};

const RESULT_STATE = {
  SUCCESS: { state: "ok", label: "Succeeded" },
  FAILURE: { state: "fail", label: "Failed" },
  DENIED: { state: "warn", label: "Denied" },
  PENDING: { state: "pending", label: "In progress" },
} as const;

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  await requireUser();
  const raw = (await searchParams).page;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(Array.isArray(raw) ? raw[0] : (raw ?? "1"), 10) || 1));

  let rows;
  try {
    rows = await db().auditLog.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
    });
  } catch (err) {
    logError("activity", err);
    return (
      <ErrorPanel
        title="Couldn't load the activity log"
        message="The database isn't reachable. Check DATABASE_URL and that PostgreSQL is running."
      />
    );
  }

  const hasMore = rows.length > PAGE_SIZE;
  const visible = rows.slice(0, PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Activity</h1>
        <p className="mt-1 text-fg-muted">
          Every sign-in and every change Patchboard makes is recorded here: who, what, where, when and how it went.
        </p>
      </div>

      {visible.length === 0 ? (
        <EmptyState title="Nothing here yet">
          When you merge a PR or onboard a repo, it will show up here.
        </EmptyState>
      ) : (
        <div className="pb-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <caption className="sr-only">Audit log, newest first</caption>
              <thead className="border-b border-border bg-surface-muted text-xs font-semibold uppercase tracking-wide text-fg-muted">
                <tr>
                  <th scope="col" className="px-5 py-3">When</th>
                  <th scope="col" className="px-4 py-3">Who</th>
                  <th scope="col" className="px-4 py-3">What</th>
                  <th scope="col" className="px-4 py-3">Repository</th>
                  <th scope="col" className="px-4 py-3">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((row) => {
                  const result = RESULT_STATE[row.result];
                  return (
                    <tr key={row.id} className="align-top">
                      <td className="whitespace-nowrap px-5 py-3.5">
                        <time dateTime={row.createdAt.toISOString()} title={absoluteTime(row.createdAt)}>
                          {relativeTime(row.createdAt)}
                        </time>
                      </td>
                      <td className="px-4 py-3.5 text-fg-muted">{row.actorEmail}</td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium">{ACTION_LABELS[row.action] ?? row.action}</div>
                        {row.target ? <div className="text-xs text-fg-subtle">{row.target}</div> : null}
                      </td>
                      <td className="px-4 py-3.5">
                        {row.repo ? <span className="font-mono text-xs">{row.repo}</span> : <span className="text-fg-subtle">-</span>}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusText state={result.state}>{result.label}</StatusText>
                        {row.detail ? <p className="mt-1 max-w-md text-xs text-fg-muted">{row.detail}</p> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {page > 1 || hasMore ? (
        <nav aria-label="Pagination" className="flex justify-between">
          {page > 1 ? (
            <Link className="pb-btn pb-btn-secondary" href={`/activity?page=${page - 1}`}>
              Newer
            </Link>
          ) : (
            <span />
          )}
          {hasMore ? (
            <Link className="pb-btn pb-btn-secondary" href={`/activity?page=${page + 1}`}>
              Older
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
