import type { ReactNode } from "react";
import type { HealthLevel, Severity, Tone } from "@/lib/github/types";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  HelpCircleIcon,
  MinusCircleIcon,
  ShieldAlertIcon,
  XCircleIcon,
} from "./icons";

/**
 * Status display. Color is never the only signal: every badge has an icon and
 * a text label, so it reads the same in grayscale or to a screen reader.
 */

const TONE_CLASSES: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok-strong",
  attention: "bg-warn-soft text-warn-strong",
  risk: "bg-risk-soft text-risk-strong",
  neutral: "bg-neutral-soft text-neutral-strong",
};

const TONE_ICON: Record<Tone, (p: { size?: number; className?: string }) => ReactNode> = {
  ok: CheckCircleIcon,
  attention: AlertTriangleIcon,
  risk: ShieldAlertIcon,
  neutral: HelpCircleIcon,
};

export function Badge({
  tone,
  children,
  icon,
  className = "",
}: {
  tone: Tone;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  const ToneIcon = TONE_ICON[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon ?? <ToneIcon size={13} />}
      {children}
    </span>
  );
}

export const HEALTH_META: Record<HealthLevel, { tone: Tone; label: string }> = {
  healthy: { tone: "ok", label: "Healthy" },
  attention: { tone: "attention", label: "Needs attention" },
  risk: { tone: "risk", label: "Security risk" },
  unknown: { tone: "neutral", label: "Unknown" },
};

export function HealthBadge({ level }: { level: HealthLevel }) {
  const meta = HEALTH_META[level];
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

const TONE_TEXT: Record<Tone, string> = {
  ok: "text-ok",
  attention: "text-warn",
  risk: "text-risk",
  neutral: "text-fg-subtle",
};

/** Health for dense tables: status-colored icon, plain label. */
export function HealthStatus({ level }: { level: HealthLevel }) {
  const meta = HEALTH_META[level];
  const Icon = TONE_ICON[meta.tone];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-fg">
      <Icon size={15} className={`shrink-0 ${TONE_TEXT[meta.tone]}`} />
      {meta.label}
    </span>
  );
}

export function healthIcon(level: HealthLevel, size = 14) {
  const meta = HEALTH_META[level];
  const Icon = TONE_ICON[meta.tone];
  return <Icon size={size} className={`shrink-0 ${TONE_TEXT[meta.tone]}`} />;
}

const SEVERITY_TONE: Record<Severity, Tone> = {
  critical: "risk",
  high: "risk",
  medium: "attention",
  low: "neutral",
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <Badge tone={SEVERITY_TONE[severity]} className="capitalize">
      {severity}
    </Badge>
  );
}

/** Inline status (icon + text, no pill) for table cells. */
export function StatusText({
  state,
  children,
}: {
  state: "ok" | "fail" | "pending" | "none" | "warn" | "unknown";
  children: ReactNode;
}) {
  const map = {
    ok: { Icon: CheckCircleIcon, cls: "text-ok" },
    fail: { Icon: XCircleIcon, cls: "text-risk" },
    warn: { Icon: AlertTriangleIcon, cls: "text-warn" },
    pending: { Icon: ClockIcon, cls: "text-fg-muted" },
    none: { Icon: MinusCircleIcon, cls: "text-fg-subtle" },
    unknown: { Icon: HelpCircleIcon, cls: "text-fg-subtle" },
  }[state];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <map.Icon size={15} className={`shrink-0 ${map.cls}`} />
      <span className="text-fg">{children}</span>
    </span>
  );
}
