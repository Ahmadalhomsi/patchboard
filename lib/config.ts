import "server-only";
import { createPrivateKey } from "node:crypto";
import { allowedEmails } from "./allowlist";

/**
 * Runtime configuration, read from environment variables on demand (never at
 * build time) so a Docker image built without secrets still works.
 * Values are never returned to the browser; only names and on/off states are.
 */

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = env(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/** Accepts a PEM key, a PEM with literal "\n" sequences, or a base64-encoded PEM. */
export function normalizePrivateKey(raw: string): string {
  let pem = raw.trim();
  if (!pem.includes("-----BEGIN")) {
    pem = Buffer.from(pem, "base64").toString("utf8").trim();
  }
  pem = pem.replace(/\\n/g, "\n");
  // GitHub issues PKCS#1 keys; convert to PKCS#8, which every JWT library accepts.
  return createPrivateKey(pem).export({ type: "pkcs8", format: "pem" }).toString();
}

export type GithubConfig =
  | { ok: true; appId: string; privateKey: string; allowedOwners: Set<string> | null; apiUrl: string | undefined }
  | { ok: false; problems: string[] };

let githubConfigCache: GithubConfig | undefined;

export function getGithubConfig(): GithubConfig {
  if (githubConfigCache) return githubConfigCache;
  const problems: string[] = [];
  const appId = env("GITHUB_APP_ID");
  const rawKey = env("GITHUB_APP_PRIVATE_KEY");
  if (!appId) problems.push("GITHUB_APP_ID is not set.");
  else if (!/^\d+$/.test(appId)) problems.push("GITHUB_APP_ID must be the numeric App ID.");
  if (!rawKey) problems.push("GITHUB_APP_PRIVATE_KEY is not set.");

  let privateKey = "";
  if (rawKey) {
    try {
      privateKey = normalizePrivateKey(rawKey);
    } catch {
      problems.push(
        "GITHUB_APP_PRIVATE_KEY could not be read. Paste the whole .pem file (or its base64 encoding).",
      );
    }
  }
  const rawApiUrl = env("GITHUB_API_URL");
  let apiUrl: string | undefined;
  if (rawApiUrl) {
    try {
      apiUrl = new URL(rawApiUrl).toString().replace(/\/+$/, "");
    } catch {
      problems.push("GITHUB_API_URL must be a full URL, e.g. https://github.example.com/api/v3.");
    }
  }

  if (problems.length > 0 || !appId) {
    return { ok: false, problems };
  }

  const owners = env("GITHUB_ALLOWED_OWNERS");
  const allowedOwners = owners
    ? new Set(owners.split(/[\s,;]+/).filter(Boolean).map((o) => o.toLowerCase()))
    : null;

  githubConfigCache = { ok: true, appId, privateKey, allowedOwners, apiUrl };
  return githubConfigCache;
}

export type CoolifyConfig =
  | { enabled: true; url: string; token: string }
  | { enabled: false; problem?: string };

export function getCoolifyConfig(): CoolifyConfig {
  const rawUrl = env("COOLIFY_URL");
  const token = env("COOLIFY_API_TOKEN");
  if (!rawUrl && !token) return { enabled: false };
  if (!rawUrl || !token) {
    return {
      enabled: false,
      problem: "Set both COOLIFY_URL and COOLIFY_API_TOKEN to enable the Coolify integration.",
    };
  }
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
    return { enabled: true, url: url.origin, token };
  } catch {
    return { enabled: false, problem: "COOLIFY_URL must be a full URL such as https://coolify.example.com." };
  }
}

export function getSettings() {
  return {
    cacheTtlSeconds: intEnv("CACHE_TTL_SECONDS", 300, 0, 86_400),
    stalePrDays: intEnv("STALE_PR_DAYS", 14, 1, 365),
    onboardPnpmVersion: env("ONBOARD_PNPM_VERSION") ?? "10.34.9",
    publicUrl: env("AUTH_URL"),
  };
}

export type ConfigCheck = {
  name: string;
  label: string;
  state: "ok" | "missing" | "invalid" | "optional";
  hint: string;
};

/** Configuration overview for the Setup page. Never includes secret values. */
export function getConfigChecks(): ConfigCheck[] {
  const has = (n: string) => env(n) !== undefined;
  const gh = getGithubConfig();
  const coolify = getCoolifyConfig();
  const emails = allowedEmails();
  const secret = env("AUTH_SECRET");

  return [
    {
      name: "DATABASE_URL",
      label: "Database connection",
      state: has("DATABASE_URL") ? "ok" : "missing",
      hint: "PostgreSQL connection string used for the activity log.",
    },
    {
      name: "AUTH_SECRET",
      label: "Session encryption secret",
      state: !secret ? "missing" : secret.length < 32 ? "invalid" : "ok",
      hint: "At least 32 random characters. Generate one with: openssl rand -base64 32",
    },
    {
      name: "AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET",
      label: "Google sign-in",
      state: has("AUTH_GOOGLE_ID") && has("AUTH_GOOGLE_SECRET") ? "ok" : "missing",
      hint: "OAuth client from Google Cloud Console.",
    },
    {
      name: "ALLOWED_EMAILS",
      label: "Allowed accounts",
      state: emails.size > 0 ? "ok" : "missing",
      hint:
        emails.size > 0
          ? `${emails.size} account${emails.size === 1 ? "" : "s"} can sign in.`
          : "Comma-separated list of Google emails allowed to sign in.",
    },
    {
      name: "AUTH_URL",
      label: "Public URL",
      state: has("AUTH_URL") ? "ok" : "optional",
      hint: "The address people use to open Patchboard, e.g. https://patchboard.example.com.",
    },
    {
      name: "GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY",
      label: "GitHub App",
      state: gh.ok ? "ok" : has("GITHUB_APP_ID") || has("GITHUB_APP_PRIVATE_KEY") ? "invalid" : "missing",
      hint: gh.ok ? "Credentials look valid." : gh.problems.join(" "),
    },
    {
      name: "GITHUB_ALLOWED_OWNERS",
      label: "Limit to accounts/orgs",
      state: has("GITHUB_ALLOWED_OWNERS") ? "ok" : "optional",
      hint: "Optional. Only show installations owned by these GitHub accounts.",
    },
    {
      name: "COOLIFY_URL / COOLIFY_API_TOKEN",
      label: "Coolify (optional)",
      state: coolify.enabled ? "ok" : coolify.problem ? "invalid" : "optional",
      hint: coolify.enabled
        ? "Deployment status is shown for matching repos."
        : (coolify.problem ?? "Optional. Shows each app's latest deployment."),
    },
  ];
}
