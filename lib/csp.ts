/**
 * Content-Security-Policy with a per-request nonce. Scripts only run if they
 * come from this origin and carry the nonce; nothing can frame the app.
 */
export function buildCsp(nonce: string, isDev: boolean, isHttps = true, githubWebOrigin = "https://github.com"): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are used by React/Next internals; styles can't run code.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    // Google sign-in redirects to Google; one-click GitHub setup posts the App manifest to GitHub.
    `form-action 'self' https://accounts.google.com ${githubWebOrigin}`,
    "frame-ancestors 'none'",
    // Only on HTTPS: on a plain-http LAN address it would break loading assets.
    ...(isDev || !isHttps ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}

export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
