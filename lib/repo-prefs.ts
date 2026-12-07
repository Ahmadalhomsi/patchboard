import { z } from "zod";
import { ownerSchema, repoNameSchema } from "./validation";

/**
 * Board preferences: which repositories are tracked (shown and checked) and
 * which come first. Pure logic, so it can be unit-tested; I/O lives in
 * lib/repo-settings.ts.
 */

export const PRIORITIES = ["high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABEL: Record<Priority, string> = { high: "High", normal: "Normal", low: "Low" };
export const PRIORITY_SORT: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

export type RepoPref = { tracked: boolean; priority: Priority };

export type BoardPrefs = {
  trackNewRepos: boolean;
  /** Keyed by lowercased "owner/name". */
  repos: Map<string, RepoPref>;
};

export const DEFAULT_PREFS: BoardPrefs = { trackNewRepos: true, repos: new Map() };

export function prefKey(fullName: string): string {
  return fullName.toLowerCase();
}

/** A repository without a saved preference is new: it follows trackNewRepos. */
export function resolvePref(prefs: BoardPrefs, fullName: string): RepoPref & { isNew: boolean } {
  const saved = prefs.repos.get(prefKey(fullName));
  if (saved) return { ...saved, isNew: false };
  return { tracked: prefs.trackNewRepos, priority: "normal", isNew: true };
}

const fullNameSchema = z.string().refine((v) => {
  const [owner, repo, ...rest] = v.split("/");
  return rest.length === 0 && ownerSchema.safeParse(owner).success && repoNameSchema.safeParse(repo).success;
}, "Invalid repository name.");

export const savePrefsSchema = z.object({
  trackNewRepos: z.boolean(),
  repos: z
    .array(
      z.object({
        fullName: fullNameSchema,
        tracked: z.boolean(),
        priority: z.enum(PRIORITIES),
      }),
    )
    .max(5000),
});

export type SavePrefsInput = z.infer<typeof savePrefsSchema>;

/** Plain-language summary of what a save changes, for the activity log. */
export function describePrefsChange(
  before: BoardPrefs,
  input: SavePrefsInput,
): { summary: string; changed: number } {
  let tracked = 0;
  let ignored = 0;
  let reprioritized = 0;
  for (const r of input.repos) {
    const prev = resolvePref(before, r.fullName);
    if (prev.tracked !== r.tracked) {
      if (r.tracked) tracked++;
      else ignored++;
    }
    if (prev.priority !== r.priority) reprioritized++;
  }
  const parts: string[] = [];
  if (tracked) parts.push(`tracked ${plural(tracked, "repository", "repositories")}`);
  if (ignored) parts.push(`ignored ${plural(ignored, "repository", "repositories")}`);
  if (reprioritized) parts.push(`changed priority of ${plural(reprioritized, "repository", "repositories")}`);
  if (before.trackNewRepos !== input.trackNewRepos) {
    parts.push(input.trackNewRepos ? "new repositories now appear on the board" : "new repositories are now ignored");
  }
  const changed = tracked + ignored + reprioritized + Number(before.trackNewRepos !== input.trackNewRepos);
  const total = input.repos.filter((r) => r.tracked).length;
  const summary = parts.length
    ? `${capitalize(parts.join(", "))}. Tracking ${total} of ${input.repos.length}.`
    : `No changes. Tracking ${total} of ${input.repos.length}.`;
  return { summary, changed };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
