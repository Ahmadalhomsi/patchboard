import { daysSince, formatDays, relativeTime } from "@/lib/format";
import { SEVERITIES, type AlertsSummary, type CiSummary, type Severity } from "@/lib/github/types";
import type { RepoOverview } from "@/lib/github/repo-data";
import { StatusText } from "./status";

/** Shown when a cell has nothing to report. Quieter than a sentence. */
function Nothing({ label }: { label: string }) {
  return (
    <span className="text-fg-subtle" title={label}>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

const SEVERITY_TEXT: Record<Severity, string> = {
  critical: "text-risk",
  high: "text-risk",
  medium: "text-warn",
  low: "text-fg-subtle",
};

/**
 * One line: the two most severe groups by name ("11 critical, 25 high"), the
 * rest folded into "+26 lower". Shape + word, never color alone.
 */
export function AlertsCell({ alerts }: { alerts: AlertsSummary }) {
  if (alerts.state === "disabled") return <StatusText state="warn">Turned off</StatusText>;
  if (alerts.state === "error") {
    return (
      <span title={alerts.message}>
        <StatusText state="unknown">Unavailable</StatusText>
      </span>
    );
  }
  if (alerts.total === 0) return <Nothing label="No open alerts" />;
  const present = SEVERITIES.filter((s) => alerts.counts[s] > 0);
  const shown = present.slice(0, 2);
  const rest = present.slice(2).reduce((n, s) => n + alerts.counts[s], 0);
  const full = present.map((s) => `${alerts.counts[s]} ${s}`).join(", ");
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" title={full}>
      <span className="sr-only">{`${alerts.total} open: ${full}`}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-2">
        {shown.map((s) =>
          s === "critical" ? (
            // Critical stands out: solid chip, still with the word.
            <span key={s} className="inline-flex items-center gap-1 rounded-sm bg-risk px-1.5 font-semibold text-surface">
              {alerts.counts[s]} critical
            </span>
          ) : (
            <span key={s} className="inline-flex items-center gap-1">
              <SeverityMark severity={s} />
              <span className="font-medium text-fg">{alerts.counts[s]}</span>
              <span className="text-fg-muted">{s}</span>
            </span>
          ),
        )}
        {rest > 0 ? <span className="text-fg-subtle">+{rest} lower</span> : null}
      </span>
    </span>
  );
}

/** Critical is a diamond, the rest are dots: readable without color. */
function SeverityMark({ severity }: { severity: Severity }) {
  const shape = severity === "critical" ? "rotate-45 rounded-[1px]" : "rounded-full";
  return <span aria-hidden="true" className={`inline-block size-1.5 bg-current ${shape} ${SEVERITY_TEXT[severity]}`} />;
}

export function CiCell({ ci, branch }: { ci: CiSummary; branch?: string }) {
  const on = branch ? ` on ${branch}` : "";
  switch (ci.state) {
    case "passing":
      return (
        <span title={`All checks passed${on}`}>
          <StatusText state="ok">Passing</StatusText>
        </span>
      );
    case "failing":
      return (
        <span title={`Failing${on}: ${ci.failingNames.join(", ")}`}>
          <StatusText state="fail">Failing</StatusText>
        </span>
      );
    case "pending":
      return <StatusText state="pending">Running</StatusText>;
    case "none":
      return <span className="whitespace-nowrap text-fg-subtle" title={`No checks run${on}`}>Not set up</span>;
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
  if (updates.open === 0) return <Nothing label="No open update PRs" />;
  const age = updates.oldestCreatedAt ? formatDays(daysSince(updates.oldestCreatedAt)) : null;
  return (
    <span className="whitespace-nowrap">
      <span className="font-medium">{updates.open}</span> <span className="text-fg-muted">open</span>
      {age ? (
        <span className={updates.stale > 0 ? "text-warn" : "text-fg-subtle"} title="Age of the oldest open update PR">
          {" "}
          · {age === "today" ? "new" : age}
        </span>
      ) : null}
    </span>
  );
}

export function LastMergedCell({ lastMerged }: { lastMerged: RepoOverview["lastMerged"] }) {
  if (!lastMerged) return <Nothing label="No update merged recently" />;
  return (
    <a
      href={lastMerged.htmlUrl}
      className="whitespace-nowrap text-fg-muted hover:text-fg hover:underline"
      title={lastMerged.title}
      target="_blank"
      rel="noopener noreferrer"
    >
      {relativeTime(lastMerged.mergedAt)}
    </a>
  );
}
