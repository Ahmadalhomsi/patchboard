/**
 * Turns GitHub API errors into short, plain-language messages that tell a
 * non-DevOps user what happened and what to do next.
 */

export type FriendlyErrorKind =
  | "rate-limit"
  | "auth"
  | "permission"
  | "not-found"
  | "alerts-disabled"
  | "validation"
  | "github-down"
  | "network"
  | "unknown";

export type FriendlyError = { kind: FriendlyErrorKind; message: string };

type ErrorLike = {
  status?: number;
  message?: string;
  response?: { headers?: Record<string, string | number | undefined>; data?: unknown };
};

function header(err: ErrorLike, name: string): string | undefined {
  const v = err.response?.headers?.[name];
  return v === undefined ? undefined : String(v);
}

function resetTime(err: ErrorLike, now: Date): string | null {
  const reset = Number(header(err, "x-ratelimit-reset"));
  const retryAfter = Number(header(err, "retry-after"));
  let at: Date | null = null;
  if (Number.isFinite(reset) && reset > 0) at = new Date(reset * 1000);
  else if (Number.isFinite(retryAfter) && retryAfter > 0) at = new Date(now.getTime() + retryAfter * 1000);
  if (!at) return null;
  const minutes = Math.max(1, Math.ceil((at.getTime() - now.getTime()) / 60_000));
  return minutes === 1 ? "about a minute" : `about ${minutes} minutes`;
}

function apiMessage(err: ErrorLike): string {
  const data = err.response?.data as { message?: unknown } | undefined;
  if (data && typeof data.message === "string") return data.message;
  return err.message ?? "";
}

export function toFriendlyError(error: unknown, now: Date = new Date()): FriendlyError {
  const err = (error ?? {}) as ErrorLike;
  const status = typeof err.status === "number" ? err.status : undefined;
  const msg = apiMessage(err);

  if (error instanceof Error && error.name === "GithubNotConfiguredError") {
    return {
      kind: "auth",
      message: "The GitHub App isn't connected yet. Open the Setup page to see what's missing.",
    };
  }

  if (status === 429 || (status === 403 && (header(err, "x-ratelimit-remaining") === "0" || /rate limit/i.test(msg)))) {
    const wait = resetTime(err, now);
    return {
      kind: "rate-limit",
      message: `GitHub's API limit was reached, so some data couldn't be loaded. ${
        wait ? `It resets in ${wait}.` : "Try again in a few minutes."
      } Patchboard caches results to stay under the limit.`,
    };
  }
  if (status === 403 && /dependabot alerts are disabled/i.test(msg)) {
    return {
      kind: "alerts-disabled",
      message: "Dependabot alerts are turned off for this repository.",
    };
  }
  if (status === 401) {
    return {
      kind: "auth",
      message:
        "GitHub rejected Patchboard's credentials. Check GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY on the Setup page.",
    };
  }
  if (status === 403 && /workflow/i.test(msg)) {
    return {
      kind: "permission",
      message:
        "The GitHub App isn't allowed to change workflow files. Give it the “Workflows: Read and write” permission to add CI.",
    };
  }
  if (status === 403 && /not accessible by integration/i.test(msg)) {
    return {
      kind: "permission",
      message:
        "The GitHub App doesn't have permission for this. Check the App's permissions on the Setup page, then accept the new permissions on each installation.",
    };
  }
  if (status === 403) {
    return { kind: "permission", message: `GitHub refused the request: ${msg || "forbidden"}.` };
  }
  if (status === 404) {
    return {
      kind: "not-found",
      message: "GitHub couldn't find this, or the GitHub App isn't installed on this repository.",
    };
  }
  if (status === 409 || status === 422 || status === 405) {
    return { kind: "validation", message: `GitHub didn't accept the change: ${msg || "invalid request"}.` };
  }
  if (status !== undefined && status >= 500) {
    return {
      kind: "github-down",
      message: "GitHub is having trouble right now. Try again in a few minutes.",
    };
  }
  if (status === undefined && /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|network|timeout/i.test(msg)) {
    return { kind: "network", message: "Patchboard couldn't reach GitHub. Check the server's internet connection." };
  }
  return { kind: "unknown", message: "Something went wrong while talking to GitHub." };
}
