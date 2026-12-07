import { NextResponse } from "next/server";
import { APP_VERSION } from "@/lib/constants";

/**
 * Liveness check for Docker/Coolify: answers as long as the server is up.
 * Add ?db=1 to also check the database (returns 503 if it's unreachable).
 * Public on purpose; it reveals nothing but "ok" and the version.
 */
export async function GET(request: Request) {
  const checkDb = new URL(request.url).searchParams.get("db") === "1";
  if (!checkDb) {
    return NextResponse.json({ status: "ok", version: APP_VERSION }, { headers: { "Cache-Control": "no-store" } });
  }
  const { databaseIsReachable } = await import("@/lib/db");
  const dbOk = await databaseIsReachable();
  return NextResponse.json(
    { status: dbOk ? "ok" : "degraded", database: dbOk ? "ok" : "unreachable", version: APP_VERSION },
    { status: dbOk ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
