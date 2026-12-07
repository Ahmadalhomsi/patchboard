import "server-only";
import { headers } from "next/headers";
import type { z } from "zod";
import { db } from "./db";
import { toFriendlyError } from "./github/errors";
import { describeError, logError } from "./log";
import { writeLimiter } from "./rate-limit";
import { getCurrentUser, type CurrentUser } from "./session";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** A failure whose message is already safe and friendly to show the user. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

type AuditFields = { action: string; repo?: string; target?: string };

async function audit(user: CurrentUser, fields: AuditFields, result: "DENIED" | "FAILURE", detail: string) {
  try {
    await db().auditLog.create({
      data: { actorEmail: user.email, ...fields, result, detail, finishedAt: new Date() },
    });
  } catch (err) {
    logError("audit", err);
  }
}

/** Defense in depth on top of Next.js' own Server Action origin check. */
async function isSameOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return false;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  const configured = process.env.AUTH_URL;
  if (configured) {
    try {
      return originUrl.origin === new URL(configured).origin;
    } catch {
      return false;
    }
  }
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host");
  return originUrl.host === host;
}

/**
 * Wraps every action that changes something on GitHub:
 *  1. re-checks the session and allowlist,
 *  2. checks the request comes from this site,
 *  3. rate-limits per user,
 *  4. validates input,
 *  5. writes an audit row BEFORE acting (no audit trail, no action),
 *  6. records the outcome.
 */
export async function runWriteAction<S extends z.ZodType, T>(opts: {
  action: string;
  schema: S;
  input: unknown;
  describe: (input: z.infer<S>) => { repo?: string; target?: string };
  run: (input: z.infer<S>, user: CurrentUser) => Promise<{ data: T; detail: string }>;
}): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has ended. Please sign in again." };

  const parsed = opts.schema.safeParse(opts.input);
  const fields: AuditFields = { action: opts.action, ...(parsed.success ? opts.describe(parsed.data) : {}) };

  if (!(await isSameOrigin())) {
    await audit(user, fields, "DENIED", "Request did not come from Patchboard's own pages.");
    return {
      ok: false,
      error:
        "This request didn't come from Patchboard, so it was blocked. If this keeps happening, check that AUTH_URL matches the address in your browser.",
    };
  }

  const limit = writeLimiter().check(`write:${user.email}`);
  if (!limit.ok) {
    await audit(user, fields, "DENIED", "Rate limit reached.");
    return {
      ok: false,
      error: `Too many actions in a short time. Wait ${limit.retryAfterSeconds} seconds and try again.`,
    };
  }

  if (!parsed.success) {
    await audit(user, fields, "DENIED", "Invalid input.");
    return { ok: false, error: "That request wasn't valid. Refresh the page and try again." };
  }

  let auditId: string;
  try {
    const row = await db().auditLog.create({
      data: { actorEmail: user.email, ...fields, result: "PENDING" },
      select: { id: true },
    });
    auditId = row.id;
  } catch (err) {
    logError("audit", err);
    return {
      ok: false,
      error: "Patchboard couldn't write to its activity log (is the database up?), so nothing was changed.",
    };
  }

  const finish = async (result: "SUCCESS" | "FAILURE", detail: string) => {
    try {
      await db().auditLog.update({ where: { id: auditId }, data: { result, detail, finishedAt: new Date() } });
    } catch (err) {
      logError("audit", err);
    }
  };

  try {
    const { data, detail } = await opts.run(parsed.data, user);
    await finish("SUCCESS", detail);
    return { ok: true, data };
  } catch (err) {
    const message = err instanceof UserFacingError ? err.message : toFriendlyError(err).message;
    if (!(err instanceof UserFacingError)) logError(opts.action, err);
    await finish("FAILURE", err instanceof UserFacingError ? message : `${message} (${describeError(err).slice(0, 300)})`);
    return { ok: false, error: message };
  }
}
