import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { allowedEmails, isEmailAllowed } from "@/lib/allowlist";
import { buildCsp, createNonce } from "@/lib/csp";
import { githubWebUrl } from "@/lib/github/manifest";
import { authLimiter } from "@/lib/rate-limit";

/**
 * Runs before every page and API request (except static files and /api/health):
 *  1. rate-limits sign-in attempts per client IP,
 *  2. sends anyone who isn't signed in and allowlisted to /signin,
 *  3. sets a strict, per-request nonce Content-Security-Policy.
 */

const PUBLIC_PATHS = ["/signin"];

function githubWebOrigin(): string {
  try {
    return new URL(githubWebUrl(process.env.GITHUB_API_URL?.trim() || undefined)).origin;
  } catch {
    return "https://github.com";
  }
}

function clientIp(headers: Headers): string {
  // Behind Coolify/Traefik (or any reverse proxy) the first X-Forwarded-For hop is the client.
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip") || "unknown";
}

function isRateLimitedAuthRoute(pathname: string, method: string): boolean {
  return (
    (pathname.startsWith("/api/auth/signin") && method === "POST") ||
    pathname.startsWith("/api/auth/callback")
  );
}

export default auth((req) => {
  const { pathname, search } = req.nextUrl;

  if (pathname.startsWith("/api/auth")) {
    if (isRateLimitedAuthRoute(pathname, req.method)) {
      const result = authLimiter().check(`ip:${clientIp(req.headers)}`);
      if (!result.ok) {
        return new NextResponse("Too many sign-in attempts. Please wait a minute and try again.", {
          status: 429,
          headers: { "Retry-After": String(result.retryAfterSeconds) },
        });
      }
    }
    return NextResponse.next();
  }

  const signedIn = isEmailAllowed(req.auth?.user?.email, allowedEmails());
  const isPublic = PUBLIC_PATHS.includes(pathname);

  if (!signedIn && !isPublic) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }
    const url = new URL("/signin", req.nextUrl.origin);
    if (pathname !== "/") url.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(url);
  }

  if (signedIn && pathname === "/signin") {
    return NextResponse.redirect(new URL("/", req.nextUrl.origin));
  }

  const nonce = createNonce();
  const isHttps =
    req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  const csp = buildCsp(nonce, process.env.NODE_ENV === "development", isHttps, githubWebOrigin());
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
});

export const config = {
  matcher: [
    // Everything except static assets, metadata images and the health check.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|opengraph-image|brand/|robots.txt|api/health).*)",
  ],
};
