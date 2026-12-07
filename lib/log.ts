/**
 * Server-side logging that never prints secrets: only an error's name, status
 * and message are logged, never request headers, tokens or stack-attached data.
 */

const SECRET_PATTERNS: RegExp[] = [
  /gh[opsu]_[A-Za-z0-9]{20,}/g, // GitHub tokens
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /-----BEGIN[\s\S]*?-----END[^-]*-----/g, // PEM blocks
  /Bearer\s+[A-Za-z0-9._|~+/=-]+/gi,
  /(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+@/gi, // DB passwords
];

export function redact(text: string): string {
  let out = text;
  for (const p of SECRET_PATTERNS) {
    out = out.replace(p, (_m, prefix?: string) =>
      typeof prefix === "string" && prefix.startsWith("postgres") ? `${prefix}[redacted]@` : "[redacted]",
    );
  }
  return out;
}

export function describeError(err: unknown): string {
  if (err instanceof Error) {
    const status = (err as { status?: unknown }).status;
    return redact(`${err.name}${typeof status === "number" ? ` (${status})` : ""}: ${err.message}`);
  }
  return redact(String(err));
}

export function logError(context: string, err: unknown): void {
  console.error(`[patchboard] ${context}: ${describeError(err)}`);
}

export function logWarn(context: string, message: string): void {
  console.warn(`[patchboard] ${context}: ${redact(message)}`);
}
