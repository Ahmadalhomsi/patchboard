import { daysSince, formatDays, relativeTime } from "@/lib/format";
import { SEVERITIES, type AlertsSummary, type CiSummary } from "@/lib/github/types";
import type { RepoOverview } from "@/lib/github/repo-data";
import { StatusText } from "./status";

export function AlertsCell({ alerts }: { alerts: AlertsSummary }) {
  if (alerts.state === "disabled") return <StatusText state="warn">Alerts turned off</StatusText>;
  if (alerts.state === "error") {
    return (
      <span title={alerts.message}>
        <StatusText state="unknown">Unavailable</StatusText>
      </span>
    );
  }
  if (alerts.total === 0) return <StatusText state="ok">None open</StatusText>;
  const parts = SEVERITIES.filter((s) => alerts.counts[s] > 0);
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm" aria-label={`${alerts.total} open security alerts`}>
      {parts.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <SeverityDot severity={s} />
          <span className="font-semibold tabular-nums">{alerts.counts[s]}</span>
          <span className="text-fg-muted">{s}</span>
        </li>
      ))}
    </ul>
  );
}

/** Shape + color, so severity is readable without color too. */
function SeverityDot({ severity }: { severity: (typeof SEVERITIES)[number] }) {
  const cls = {
    critical: "bg-risk rounded-[2px] rotate-45",
    high: "bg-risk rounded-full",
    medium: "bg-warn rounded-full",
    low: "bg-neutral rounded-full",
  }[severity];
  return <span aria-hidden="true" className={`inline-block size-2 ${cls}`} />;
}

export function CiCell({ ci }: { ci: CiSummary }) {
  switch (ci.state) {
    case "passing":
      return <StatusText state="ok">Passing</StatusText>;
    case "failing":
      return (
        <span title={ci.failingNames.join(", ")}>
          <StatusText state="fail">Failing</StatusText>
        </span>
      );
    case "pending":
      return <StatusText state="pending">Running</StatusText>;
    case "none":
      return <StatusText state="none">No checks</StatusText>;
    default:
      return (
        <span title={ci.message}>
          <StatusText state="unknown">Unavailable</StatusText>
        </span>
      );
  }
}

export function UpdatesCell({ updates }: { updates: RepoOverview["updates"] }) {
  if (updates.state === "error") {
    return (
      <span title={updates.message}>
        <StatusText state="unknown">Unavailable</StatusText>
      </span>
    );
  }
  if (updates.open === 0) return <span className="whitespace-nowrap text-sm text-fg-muted">None open</span>;
  return (
    <div className="whitespace-nowrap text-sm">
      <span className="font-semibold tabular-nums">{updates.open}</span> open
      {updates.oldestCreatedAt ? (
        <div className={`text-xs ${updates.stale > 0 ? "text-warn" : "text-fg-subtle"}`}>
          oldest {formatDays(daysSince(updates.oldestCreatedAt))}
        </div>
      ) : null}
    </div>
  );
}

export function LastMergedCell({ lastMerged }: { lastMerged: RepoOverview["lastMerged"] }) {
  if (!lastMerged) return <span className="whitespace-nowrap text-sm text-fg-subtle">None recently</span>;
  return (
    <a href={lastMerged.htmlUrl} className="whitespace-nowrap text-sm text-fg-muted hover:text-fg" title={lastMerged.title} rel="noreferrer">
      {relativeTime(lastMerged.mergedAt)}
    </a>
  );
}
