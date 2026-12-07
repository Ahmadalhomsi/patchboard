import "server-only";
import { db } from "./db";
import { logError } from "./log";
import { DEFAULT_PREFS, prefKey, type BoardPrefs, type Priority, type SavePrefsInput } from "./repo-prefs";

const FROM_DB: Record<string, Priority> = { HIGH: "high", NORMAL: "normal", LOW: "low" };
const TO_DB = { high: "HIGH", normal: "NORMAL", low: "LOW" } as const;

/**
 * Reads board preferences. If the database is unreachable the board still
 * works: every repository is shown with normal priority.
 */
export async function getBoardPrefs(): Promise<BoardPrefs & { available: boolean }> {
  if (!process.env.DATABASE_URL) return { ...DEFAULT_PREFS, available: false };
  try {
    const [settings, rows] = await Promise.all([
      db().boardSettings.findUnique({ where: { id: "default" } }),
      db().repoSetting.findMany(),
    ]);
    return {
      available: true,
      trackNewRepos: settings?.trackNewRepos ?? true,
      repos: new Map(rows.map((r) => [r.fullName, { tracked: r.tracked, priority: FROM_DB[r.priority] ?? "normal" }])),
    };
  } catch (err) {
    logError("repo settings", err);
    return { ...DEFAULT_PREFS, available: false };
  }
}

/**
 * Saves the preference of every listed repository, so switching "new
 * repositories" to ignored never hides the ones the user already sees.
 */
export async function saveBoardPrefs(input: SavePrefsInput, updatedBy: string): Promise<void> {
  await db().$transaction([
    db().boardSettings.upsert({
      where: { id: "default" },
      create: { id: "default", trackNewRepos: input.trackNewRepos, updatedBy },
      update: { trackNewRepos: input.trackNewRepos, updatedBy },
    }),
    ...input.repos.map((r) =>
      db().repoSetting.upsert({
        where: { fullName: prefKey(r.fullName) },
        create: { fullName: prefKey(r.fullName), tracked: r.tracked, priority: TO_DB[r.priority], updatedBy },
        update: { tracked: r.tracked, priority: TO_DB[r.priority], updatedBy },
      }),
    ),
  ]);
}
