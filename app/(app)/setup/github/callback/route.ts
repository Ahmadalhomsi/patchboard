import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { finishAudit, recordAudit, startAudit } from "@/lib/audit";
import { githubConfiguredByEnv } from "@/lib/config";
import { completeManifestFlow } from "@/lib/github/credentials";
import { toFriendlyError } from "@/lib/github/errors";
import { MANIFEST_CALLBACK_PATH, MANIFEST_STATE_COOKIE } from "@/lib/github/manifest";
import { describeError, logError } from "@/lib/log";
import { publicBaseUrl } from "@/lib/public-url";
import { getCurrentUser } from "@/lib/session";

/**
 * Step 2 of one-click setup. GitHub sends the user here after they click
 * "Create GitHub App", with a one-time code. Patchboard checks the state
 * value, exchanges the code for the App's credentials, stores them, then
 * sends the user on to install the App on their repositories.
 */
export async function GET(request: NextRequest) {
  const base = await publicBaseUrl();
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/signin", base));

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const expected = request.cookies.get(MANIFEST_STATE_COOKIE)?.value;

  const back = (reason: string) => {
    const res = NextResponse.redirect(new URL(`/setup?github=error&reason=${reason}`, base));
    res.cookies.delete({ name: MANIFEST_STATE_COOKIE, path: MANIFEST_CALLBACK_PATH });
    return res;
  };

  const fields = { actorEmail: user.email, action: "github.connect", target: "GitHub App" };
  const stateOk =
    !!code &&
    /^[A-Za-z0-9_-]{1,100}$/.test(code) &&
    !!state &&
    !!expected &&
    state.length === expected.length &&
    timingSafeEqual(Buffer.from(state), Buffer.from(expected));
  if (!stateOk) {
    await recordAudit(fields, "DENIED", "The setup link was invalid or expired (state check failed).");
    return back("state");
  }
  if (githubConfiguredByEnv()) return back("env");

  const auditId = await startAudit(fields);
  if (!auditId) return back("audit");

  try {
    const app = await completeManifestFlow(code, user.email);
    await finishAudit(auditId, "SUCCESS", `Created GitHub App “${app.name}” (ID ${app.appId}) owned by ${app.ownerLogin}.`);
    // Straight on to step 3: choose the repositories to install it on.
    const res = NextResponse.redirect(`${app.htmlUrl.replace(/\/+$/, "")}/installations/new`);
    res.cookies.delete({ name: MANIFEST_STATE_COOKIE, path: MANIFEST_CALLBACK_PATH });
    return res;
  } catch (err) {
    logError("github connect", err);
    await finishAudit(auditId, "FAILURE", `${toFriendlyError(err).message} (${describeError(err).slice(0, 300)})`);
    return back("exchange");
  }
}
