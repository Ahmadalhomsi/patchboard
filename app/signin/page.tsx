import type { Metadata } from "next";
import { signIn } from "@/auth";
import { AlertTriangleIcon, LockIcon } from "@/components/icons";
import { LogoMark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  AccessDenied:
    "This Google account isn't allowed to use this Patchboard. Ask the person who runs it to add your email to ALLOWED_EMAILS.",
  Configuration:
    "Sign-in isn't set up correctly on the server. Check AUTH_SECRET, AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET.",
  Verification: "That sign-in link has expired. Please try again.",
};

/** Only allow same-site relative paths as post-login destinations. */
function safeCallback(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

export default async function SignInPage({ searchParams }: PageProps<"/signin">) {
  const params = await searchParams;
  const errorCode = Array.isArray(params.error) ? params.error[0] : params.error;
  const error = errorCode ? (ERRORS[errorCode] ?? "Sign-in failed. Please try again.") : null;
  const callbackUrl = safeCallback(params.callbackUrl);

  async function signInWithGoogle() {
    "use server";
    await signIn("google", { redirectTo: callbackUrl });
  }

  return (
    <main className="relative flex flex-1 items-center justify-center px-4 py-16">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="pb-card w-full max-w-sm p-8">
        <div className="flex flex-col items-center text-center">
          <LogoMark size={52} />
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Patchboard</h1>
          <p className="mt-1.5 text-fg-muted">Keep every repo patched, from one board.</p>
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-6 flex gap-2.5 rounded-md border border-risk/30 bg-risk-soft p-3 text-sm text-risk-strong"
          >
            <AlertTriangleIcon size={18} className="mt-0.5 shrink-0" />
            <p>{error}</p>
          </div>
        ) : null}

        <form action={signInWithGoogle} className="mt-7">
          <button type="submit" className="pb-btn pb-btn-primary h-11 w-full text-[0.9375rem]">
            <GoogleGlyph />
            Sign in with Google
          </button>
        </form>

        <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-fg-subtle">
          <LockIcon size={14} className="mt-0.5 shrink-0" />
          Only invited accounts can sign in. Patchboard never sees your Google password.
        </p>
      </div>
    </main>
  );
}

function GoogleGlyph() {
  return (
    <span className="inline-flex size-6 items-center justify-center rounded-full bg-white">
      <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    </span>
  );
}
