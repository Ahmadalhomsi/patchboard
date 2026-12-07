import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { allowedEmails, isEmailAllowed } from "@/lib/allowlist";

/**
 * Google is the only sign-in method, and only emails listed in ALLOWED_EMAILS
 * may sign in. Sessions are stateless JWTs in an encrypted, httpOnly cookie
 * (Secure + __Secure- prefix automatically on https). The allowlist is checked
 * again on every request, so removing an email locks that person out at once.
 *
 * Reads AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, AUTH_URL and
 * AUTH_TRUST_HOST from the environment.
 */

async function recordSignIn(email: string, allowed: boolean, detail: string) {
  try {
    const { db } = await import("@/lib/db");
    await db().auditLog.create({
      data: {
        actorEmail: email || "(unknown)",
        action: "auth.signin",
        result: allowed ? "SUCCESS" : "DENIED",
        detail,
        finishedAt: new Date(),
      },
    });
  } catch {
    // The audit table is best-effort for sign-ins; never block auth on it.
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return false;
      const email = typeof profile?.email === "string" ? profile.email : "";
      if (profile?.email_verified !== true) {
        await recordSignIn(email, false, "Google account email is not verified.");
        return false;
      }
      const allowed = isEmailAllowed(email, allowedEmails());
      await recordSignIn(
        email,
        allowed,
        allowed ? "Signed in with Google." : "Email is not in ALLOWED_EMAILS.",
      );
      return allowed;
    },
    async jwt({ token }) {
      // Keep the token minimal: no OAuth access tokens are stored.
      return { sub: token.sub, email: token.email, name: token.name };
    },
    async session({ session }) {
      return session;
    },
  },
});
