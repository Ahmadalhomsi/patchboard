"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { getGithubConfig, getGithubWebUrl, githubConfiguredByEnv } from "@/lib/config";
import { forgetStoredApp } from "@/lib/github/credentials";
import { buildManifest, MANIFEST_CALLBACK_PATH, MANIFEST_STATE_COOKIE, manifestFormAction } from "@/lib/github/manifest";
import { publicBaseUrl } from "@/lib/public-url";
import { readLimiter } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { ownerSchema } from "@/lib/validation";
import { runWriteAction, UserFacingError, type ActionResult } from "@/lib/write-action";

const connectSchema = z.discriminatedUnion("account", [
  z.object({ account: z.literal("personal") }),
  z.object({ account: z.literal("org"), org: ownerSchema }),
]);

/**
 * Step 1 of one-click setup: prepares the pre-filled App ("manifest") and a
 * random state value, remembered in a short-lived httpOnly cookie, that the
 * callback checks so nobody else can complete the flow for you.
 */
export async function startGithubConnectAction(
  input: unknown,
): Promise<ActionResult<{ action: string; manifest: string }>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has ended. Please sign in again." };
  if (!readLimiter().check(`gh-connect:${user.email}`).ok) {
    return { ok: false, error: "Too many attempts. Wait a minute and try again." };
  }
  const parsed = connectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a valid GitHub organization name." };
  if (githubConfiguredByEnv()) {
    return { ok: false, error: "GitHub is configured with environment variables, which take precedence." };
  }
  if ((await getGithubConfig()).ok) return { ok: false, error: "GitHub is already connected." };

  const base = await publicBaseUrl();
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set(MANIFEST_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: base.startsWith("https://"),
    path: MANIFEST_CALLBACK_PATH,
    maxAge: 60 * 60,
  });

  const org = parsed.data.account === "org" ? parsed.data.org : null;
  return {
    ok: true,
    data: {
      action: manifestFormAction(getGithubWebUrl(), org, state),
      manifest: JSON.stringify(buildManifest(base, randomBytes(2).toString("hex"))),
    },
  };
}

/** Forgets the App connected with one-click setup (audited). */
export async function disconnectGithubAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  return runWriteAction({
    action: "github.disconnect",
    schema: z.object({}),
    input,
    describe: () => ({ target: "GitHub App" }),
    run: async () => {
      if (githubConfiguredByEnv()) {
        throw new UserFacingError("GitHub is configured with environment variables; remove them to disconnect.");
      }
      const removed = await forgetStoredApp();
      return {
        data: { message: removed ? `Disconnected ${removed.name}.` : "Nothing to disconnect." },
        detail: removed ? `Forgot GitHub App “${removed.name}” (ID ${removed.appId}).` : "No App was stored.",
      };
    },
  });
}
