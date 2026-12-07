import "server-only";
import { db } from "./db";
import { logError } from "./log";

type Fields = { actorEmail: string; action: string; repo?: string; target?: string };

/** Starts an audit row before an action runs. Returns null if it couldn't be written. */
export async function startAudit(fields: Fields): Promise<string | null> {
  try {
    const row = await db().auditLog.create({ data: { ...fields, result: "PENDING" }, select: { id: true } });
    return row.id;
  } catch (err) {
    logError("audit", err);
    return null;
  }
}

export async function finishAudit(id: string, result: "SUCCESS" | "FAILURE", detail: string): Promise<void> {
  try {
    await db().auditLog.update({ where: { id }, data: { result, detail, finishedAt: new Date() } });
  } catch (err) {
    logError("audit", err);
  }
}

export async function recordAudit(fields: Fields, result: "DENIED" | "FAILURE" | "SUCCESS", detail: string) {
  try {
    await db().auditLog.create({ data: { ...fields, result, detail, finishedAt: new Date() } });
  } catch (err) {
    logError("audit", err);
  }
}
