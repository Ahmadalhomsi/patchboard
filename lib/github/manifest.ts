import { REQUIRED_PERMISSIONS } from "./permissions";

/**
 * GitHub App Manifest flow ("one-click setup"): Patchboard sends the user to
 * GitHub with a pre-filled App, GitHub sends back a one-time code, and
 * Patchboard exchanges it for the App ID and private key.
 * https://docs.github.com/apps/sharing-github-apps/registering-a-github-app-from-a-manifest
 */

export const MANIFEST_STATE_COOKIE = "pb_gh_manifest_state";
export const MANIFEST_CALLBACK_PATH = "/setup/github/callback";

/** Web UI origin that belongs to an API URL (github.com, GitHub Enterprise, or a local mock). */
export function githubWebUrl(apiUrl: string | undefined): string {
  if (!apiUrl) return "https://github.com";
  const url = new URL(apiUrl);
  if (url.hostname === "api.github.com") return "https://github.com";
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path.endsWith("/api/v3") ? path.slice(0, -"/api/v3".length) : path}`;
}

export function buildManifest(baseUrl: string, suffix: string) {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    // GitHub app names are global and at most 34 characters; the user can edit it on GitHub.
    name: `Patchboard ${suffix}`.slice(0, 34),
    url: base,
    description: "Self-hosted dashboard for dependency updates and security fixes.",
    // Patchboard doesn't use webhooks; GitHub still requires a URL.
    hook_attributes: { url: `${base}/api/health`, active: false },
    redirect_url: `${base}${MANIFEST_CALLBACK_PATH}`,
    setup_url: `${base}/setup`,
    setup_on_update: true,
    public: false,
    request_oauth_on_install: false,
    default_permissions: Object.fromEntries(REQUIRED_PERMISSIONS.map((p) => [p.key, p.level])),
    default_events: [] as string[],
  };
}

/** Where the browser POSTs the manifest: your personal account or an organization. */
export function manifestFormAction(webUrl: string, org: string | null, state: string): string {
  const path = org ? `/organizations/${encodeURIComponent(org)}/settings/apps/new` : "/settings/apps/new";
  return `${webUrl}${path}?state=${encodeURIComponent(state)}`;
}
