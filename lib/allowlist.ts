/**
 * Email allowlist helpers. Pure functions so they can run anywhere (proxy,
 * server components, tests). The allowlist fails closed: an empty list means
 * nobody can sign in.
 */

export function parseEmailList(raw: string | undefined | null): Set<string> {
  return new Set(
    (raw ?? "")
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[^@\s]+@[^@\s]+$/.test(s)),
  );
}

export function isEmailAllowed(
  email: string | null | undefined,
  allowed: Set<string>,
): boolean {
  if (!email) return false;
  return allowed.has(email.trim().toLowerCase());
}

export function allowedEmails(): Set<string> {
  return parseEmailList(process.env.ALLOWED_EMAILS);
}
