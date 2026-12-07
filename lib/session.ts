import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { allowedEmails, isEmailAllowed } from "./allowlist";

export type CurrentUser = { email: string; name: string | null };

/** Returns the signed-in, allowlisted user, or null. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email || !isEmailAllowed(email, allowedEmails())) return null;
  return { email: email.toLowerCase(), name: session.user?.name ?? null };
}

/** For pages: sends anyone who isn't signed in (or no longer allowed) to sign-in. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/signin");
  return user;
}
