import "server-only";
import { Octokit } from "octokit";
import { z } from "zod";
import { getGithubConfig, GITHUB_KEY_PURPOSE } from "@/lib/config";
import { db } from "@/lib/db";
import { seal } from "@/lib/secret-box";
import { resetGithubApp } from "./app";

const conversionSchema = z.object({
  id: z.number(),
  slug: z.string(),
  name: z.string(),
  html_url: z.url(),
  pem: z.string().includes("PRIVATE KEY"),
  owner: z.object({ login: z.string() }).nullish(),
});

export type StoredAppSummary = {
  appId: string;
  slug: string;
  name: string;
  htmlUrl: string;
  ownerLogin: string;
  createdBy: string;
  createdAt: Date;
};

/** The App connected with one-click setup, without its key. */
export async function getStoredApp(): Promise<StoredAppSummary | null> {
  try {
    return await db().githubAppCredential.findUnique({
      where: { id: "default" },
      select: { appId: true, slug: true, name: true, htmlUrl: true, ownerLogin: true, createdBy: true, createdAt: true },
    });
  } catch {
    return null;
  }
}

/**
 * Exchanges the one-time code GitHub returned after "Create GitHub App" for
 * the App's ID and private key, then stores them (key encrypted). Only the
 * values Patchboard needs are kept; the OAuth client secret and webhook
 * secret GitHub also returns are discarded.
 */
export async function completeManifestFlow(code: string, createdBy: string): Promise<StoredAppSummary> {
  const config = await getGithubConfig();
  const apiUrl = config.ok ? config.apiUrl : process.env.GITHUB_API_URL?.trim() || undefined;
  const octokit = new Octokit({ userAgent: "patchboard", ...(apiUrl ? { baseUrl: apiUrl } : {}) });
  const { data } = await octokit.request("POST /app-manifests/{code}/conversions", { code });
  const app = conversionSchema.parse(data);

  const secret = process.env.AUTH_SECRET ?? "";
  const row = {
    appId: String(app.id),
    slug: app.slug,
    name: app.name,
    htmlUrl: app.html_url,
    ownerLogin: app.owner?.login ?? "",
    privateKeyEnc: seal(app.pem, secret, GITHUB_KEY_PURPOSE),
    createdBy,
  };
  const saved = await db().githubAppCredential.upsert({
    where: { id: "default" },
    create: { id: "default", ...row },
    update: { ...row, createdAt: new Date() },
  });
  resetGithubApp();
  return {
    appId: saved.appId,
    slug: saved.slug,
    name: saved.name,
    htmlUrl: saved.htmlUrl,
    ownerLogin: saved.ownerLogin,
    createdBy: saved.createdBy,
    createdAt: saved.createdAt,
  };
}

/** Forgets the stored App. The App itself still exists on GitHub. */
export async function forgetStoredApp(): Promise<StoredAppSummary | null> {
  const existing = await getStoredApp();
  if (existing) await db().githubAppCredential.delete({ where: { id: "default" } });
  resetGithubApp();
  return existing;
}
