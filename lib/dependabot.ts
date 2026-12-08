import { z } from "zod";
import { ownerSchema, repoNameSchema } from "./validation";

/**
 * Turning on Dependabot (alerts + security updates) for chosen repositories,
 * instead of for a whole account. Pure parts, shared by server and client.
 */

/** null = Patchboard couldn't tell (usually: no permission to read that setting). */
export type DependabotStatus = {
  fullName: string;
  alerts: boolean | null;
  securityUpdates: boolean | null;
  paused: boolean;
  /** Fix PRs grouped by a .github/dependabot.yml security group (null = couldn't read it). */
  grouped: boolean | null;
};

/** Dependabot is on but opens one PR per package: worth grouping. */
export function canGroup(s: DependabotStatus | undefined): boolean {
  return Boolean(s && s.alerts === true && s.securityUpdates === true && s.grouped === false);
}

export type DependabotState = "on" | "partial" | "off" | "unknown";

export function dependabotState(s: DependabotStatus | undefined): DependabotState {
  if (!s) return "unknown";
  if (s.alerts === false && s.securityUpdates !== true) return "off";
  if (s.alerts === true && s.securityUpdates === true && !s.paused) return "on";
  if (s.alerts === null && s.securityUpdates === null) return "unknown";
  if (s.alerts === true && s.securityUpdates === null) return "unknown";
  return "partial";
}

/** Whether "Turn on" would change anything (unknown counts: turning on is harmless if it's already on). */
export function needsTurningOn(s: DependabotStatus | undefined): boolean {
  return dependabotState(s) !== "on";
}

export const DEPENDABOT_STATE_LABEL: Record<DependabotState, string> = {
  on: "On",
  partial: "Alerts only",
  off: "Off",
  unknown: "Unknown",
};

const fullName = z
  .string()
  .max(140)
  .refine((v) => {
    const [owner, name, ...rest] = v.split("/");
    return rest.length === 0 && ownerSchema.safeParse(owner).success && repoNameSchema.safeParse(name).success;
  }, "Invalid repository name.");

export const dependabotReposSchema = z.object({ repos: z.array(fullName).min(1).max(500) });
export const enableDependabotSchema = dependabotReposSchema.extend({ group: z.boolean().default(true) });

export type EnableResult = { fullName: string; ok: boolean; error?: string };

export function describeEnableResults(
  results: EnableResult[],
  via: string,
  done = "Turned on Dependabot for",
): string {
  const ok = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);
  const parts: string[] = [];
  if (ok.length > 0) {
    parts.push(`${done} ${ok.length} ${ok.length === 1 ? "repository" : "repositories"} (${via}).`);
  }
  if (failed.length > 0) {
    const reasons = [...new Set(failed.map((f) => f.error ?? "unknown error"))];
    parts.push(
      `${failed.length} failed: ${failed
        .slice(0, 3)
        .map((f) => f.fullName)
        .join(", ")}${failed.length > 3 ? ` and ${failed.length - 3} more` : ""}. ${reasons[0]}`,
    );
  }
  return parts.join(" ") || "Nothing to do.";
}
