// Mock GitHub API for local development and demos. No real GitHub needed.
//
//   node scripts/mock-github.mjs            # listens on http://127.0.0.1:4010
//
// Then run Patchboard with:
//   GITHUB_API_URL=http://127.0.0.1:4010
//   GITHUB_APP_ID=1
//   GITHUB_APP_PRIVATE_KEY=<any RSA key, e.g. from: openssl genrsa 2048 | base64 -w0>
//
// Serves six demo repositories covering every health state. Merging and
// onboarding work (in memory). Set MOCK_NO_WORKFLOWS=1 to simulate an App
// without the "Workflows" permission. Never use this in production.
import http from "node:http";
import { generateKeyPairSync, randomBytes } from "node:crypto";

const PORT = Number(process.env.MOCK_GITHUB_PORT ?? 4010);
const BASE = `http://127.0.0.1:${PORT}`;
const now = Date.now();
const ago = (days, hours = 0) => new Date(now - days * 86_400_000 - hours * 3_600_000).toISOString();
const sha = () => randomBytes(20).toString("hex");

const PERMISSIONS = {
  metadata: "read",
  contents: "write",
  pull_requests: "write",
  checks: "read",
  vulnerability_alerts: "read",
  workflows: "write",
};

const repo = (name, extra = {}) => ({
  name,
  full_name: `acme/${name}`,
  owner: { login: "acme" },
  private: extra.private ?? true,
  archived: false,
  fork: false,
  default_branch: "main",
  html_url: `https://github.com/acme/${name}`,
  pushed_at: ago(1),
  allow_squash_merge: true,
  allow_merge_commit: true,
  allow_rebase_merge: true,
});

const alert = (number, pkg, severity, scope, summary, patched, days) => ({
  number,
  state: "open",
  html_url: `https://github.com/acme/x/security/dependabot/${number}`,
  created_at: ago(days),
  dependency: { package: { name: pkg, ecosystem: "npm" }, manifest_path: "pnpm-lock.yaml", scope },
  security_advisory: {
    ghsa_id: `GHSA-${randomBytes(2).toString("hex")}-demo-${number}`,
    cve_id: `CVE-2026-${1000 + number}`,
    summary,
    severity,
  },
  security_vulnerability: {
    severity,
    vulnerable_version_range: "< " + (patched ?? "9.9.9"),
    first_patched_version: patched ? { identifier: patched } : null,
  },
});

const pr = (number, title, opts = {}) => ({
  number,
  title,
  state: "open",
  draft: false,
  merged: false,
  html_url: `https://github.com/acme/x/pull/${number}`,
  user: { login: opts.author ?? "renovate[bot]" },
  created_at: ago(opts.days ?? 2),
  updated_at: ago(0, 3),
  merged_at: null,
  head: { ref: opts.ref ?? `renovate/${number}`, sha: sha(), repo: { full_name: "acme/REPO" } },
  base: { ref: "main" },
  labels: (opts.labels ?? []).map((name) => ({ name })),
  body: opts.body ?? "",
  mergeable: true,
  mergeable_state: opts.mergeableState ?? "clean",
  checks: opts.checks ?? "success",
  commitList: opts.commits,
});

const renovateTable = (pkg, type, update, from, to) =>
  `| Package | Type | Update | Change |\n|---|---|---|---|\n| [${pkg}](https://npmjs.com/${pkg}) | ${type} | ${update} | \`${from}\` -> \`${to}\` |`;

const state = {
  storefront: {
    securityUpdates: true,
    repo: repo("storefront"),
    alerts: [
      alert(1, "next", "critical", "runtime", "Authorization bypass in middleware", "16.5.1", 1),
      alert(2, "undici", "medium", "runtime", "Unbounded decompression of response bodies", "7.3.2", 6),
      alert(3, "esbuild", "high", "development", "Dev server can be read by any website", "0.25.0", 12),
    ],
    pulls: [
      pr(41, "Update dependency next to v16.5.1 [SECURITY]", { labels: ["security"], days: 1, body: renovateTable("next", "dependencies", "patch", "16.5.0", "16.5.1") }),
      pr(39, "Update dependency react-email to v5", { days: 9, body: renovateTable("react-email", "dependencies", "major", "4.2.0", "5.0.0") }),
      pr(38, "Update all non-major dependencies", { days: 3, checks: "in_progress", mergeableState: "unstable" }),
    ],
    branchChecks: "success",
    protected: true,
    files: ["package.json", "pnpm-lock.yaml", "tsconfig.json", "renovate.json", ".github", "next.config.ts"],
    workflows: ["ci.yml"],
  },
  api: {
    repo: repo("api"),
    alerts: [alert(5, "axios", "high", "runtime", "Server-side request forgery via absolute URLs", "1.7.4", 90)],
    pulls: [
      // Old grouped security update with conflicts: Dependabot no longer rebases it by itself.
      pr(2, "Bump the npm_and_yarn group across 1 directory with 3 updates", {
        author: "dependabot[bot]",
        ref: "dependabot/npm_and_yarn/npm_and_yarn-1a2b3c",
        days: 95,
        mergeableState: "dirty",
        body: "Bumps the npm_and_yarn group with 3 updates in the / directory: [axios](https://github.com/axios/axios), [braces](https://github.com/micromatch/braces) and [cookie](https://github.com/jshttp/cookie).\n\nUpdates `axios` from 1.6.0 to 1.7.4\n\nUpdates `braces` from 3.0.2 to 3.0.3\n\nUpdates `cookie` from 0.6.0 to 0.7.0\n",
      }),
      // Someone merged their own work into Dependabot's branch (like mapos.com#2).
      pr(4, "Bump the npm_and_yarn group across 1 directory with 2 updates", {
        author: "dependabot[bot]",
        ref: "dependabot/npm_and_yarn/npm_and_yarn-9f8e7d",
        days: 88,
        mergeableState: "dirty",
        body: "Updates `next` from 16.2.12 to 16.3.6\n\nUpdates `sharp` from 0.34.5 to 0.35.5\n",
        commits: [
          { sha: "a".repeat(40), message: "Bump the npm_and_yarn group across 1 directory with 2 updates", author: "dependabot[bot]" },
          { sha: "b".repeat(40), message: "Add an AI readiness check script", author: "claude", onBase: true },
          { sha: "c".repeat(40), message: "Make the site readable for search engines", author: "claude", onBase: false },
          { sha: "d".repeat(40), message: "Merge pull request #3 from acme/claude/feature", author: "acme-owner", parents: 2 },
        ],
      }),
      // Someone already asked for a rebase two hours ago, and it didn't help.
      pr(3, "Bump undici from 6.19.0 to 6.21.1", {
        author: "dependabot[bot]",
        ref: "dependabot/npm_and_yarn/undici-6.21.1",
        days: 40,
        mergeableState: "dirty",
      }),
      pr(17, "Bump fastify from 5.4.0 to 5.5.0", { author: "dependabot[bot]", ref: "dependabot/npm_and_yarn/fastify-5.5.0", days: 4, checks: "failure", mergeableState: "unstable" }),
      pr(15, "chore(deps-dev): bump vitest from 4.1.0 to 4.1.2", { author: "dependabot[bot]", ref: "dependabot/npm_and_yarn/vitest-4.1.2", days: 19 }),
    ],
    branchChecks: "failure",
    protected: false,
    files: ["package.json", "pnpm-lock.yaml", "tsconfig.json", "src"],
    workflows: [],
    packageJson: { name: "api", private: true, scripts: { build: "tsc -p .", typecheck: "tsc --noEmit", test: "vitest" } },
  },
  docs: {
    securityUpdates: true,
    // Has its own dependabot.yml without a security group: Patchboard must leave it alone.
    dependabotYml: "version: 2\nupdates:\n  - package-ecosystem: npm\n    directory: /\n    schedule:\n      interval: weekly\n",
    repo: repo("docs", { private: false }),
    alerts: [],
    pulls: [
      pr(88, "Lock file maintenance", { days: 1, body: "🔧 This Pull Request updates lock files to use the latest dependency versions." }),
      pr(86, "Update dependency astro to v5.13.2", {
        days: 6,
        mergeableState: "dirty",
        body: `${renovateTable("astro", "dependencies", "patch", "5.13.1", "5.13.2")}\n\n---\n\n - [ ] <!-- rebase-check -->If you want to rebase/retry this PR, check this box\n`,
      }),
    ],
    branchChecks: "success",
    protected: true,
    files: ["package.json", "pnpm-lock.yaml", "renovate.json", ".github"],
    workflows: ["ci.yml"],
  },
  cli: {
    repo: repo("cli", { private: false }),
    alerts: [alert(4, "tar", "high", "development", "Arbitrary file overwrite during extraction", "7.4.4", 3)],
    pulls: [pr(12, "Update dependency typescript to v5.9.3", { days: 2, body: renovateTable("typescript", "devDependencies", "patch", "5.9.2", "5.9.3") })],
    branchChecks: "success",
    protected: true,
    files: ["package.json", "pnpm-lock.yaml", "renovate.json", ".github", "tsconfig.json"],
    workflows: ["ci.yml"],
  },
  "legacy-site": {
    repo: repo("legacy-site"),
    alertsDisabled: true,
    alerts: [],
    pulls: [],
    branchChecks: "none",
    protected: false,
    files: ["package.json", "package-lock.json", "index.html"],
    workflows: [],
    packageJson: { name: "legacy-site", scripts: { build: "vite build" } },
  },
  "design-system": {
    repo: repo("design-system", { private: false }),
    // Alerts but no fix PRs, and security updates off: the page should say why and offer to turn them on.
    alerts: [alert(6, "next", "critical", "runtime", "Remote code execution in use cache", "16.4.1", 0)],
    pulls: [],
    branchChecks: "success",
    protected: true,
    files: ["package.json", "pnpm-lock.yaml", "renovate.json", ".github"],
    workflows: ["ci.yml"],
  },
};
for (const s of Object.values(state)) {
  s.closed = [{ ...pr(5, "Update dependency eslint to v10.1.0", { days: 8 }), state: "closed", merged_at: ago(2 + Math.floor(Math.random() * 6)) }];
  for (const p of [...s.pulls, ...s.closed]) {
    p.html_url = `https://github.com/acme/${s.repo.name}/pull/${p.number}`;
    p.head.repo.full_name = s.repo.full_name;
  }
}

const COOLIFY_APPS = [
  { uuid: "app-storefront", name: "storefront-prod", git_repository: "acme/storefront", git_branch: "main", status: "running:healthy", fqdn: "https://shop.example.com", is_auto_deploy_enabled: true },
  { uuid: "app-api", name: "api", git_repository: "git@github.com:acme/api.git", git_branch: "main", status: "running:unhealthy", fqdn: "https://api.example.com", is_auto_deploy_enabled: true },
  { uuid: "app-docs", name: "docs", git_repository: "https://github.com/acme/docs", git_branch: "main", status: "running:healthy", fqdn: "https://docs.example.com", is_auto_deploy_enabled: false },
];
const deployment = (status, hoursAgo, message, app) => ({
  deployment_uuid: `dep-${app}`,
  status,
  commit: sha(),
  commit_message: message,
  created_at: ago(0, hoursAgo),
  updated_at: ago(0, hoursAgo),
  deployment_url: `/project/demo/production/application/${app}/deployment/dep-${app}`,
});
const COOLIFY_DEPLOYMENTS = {
  "app-storefront": deployment("finished", 5, "Update dependency eslint to v10.1.0 (#37)", "app-storefront"),
  "app-api": deployment("failed", 2, "Bump pino from 9.6.0 to 9.7.0 (#16)", "app-api"),
  "app-docs": deployment("in_progress", 0, "Lock file maintenance (#87)", "app-docs"),
};

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};

const checkRuns = (conclusion) => {
  if (conclusion === "none") return [];
  const done = conclusion !== "in_progress";
  return [
    { name: "Build", status: done ? "completed" : "in_progress", conclusion: done ? conclusion : null },
    { name: "Lint", status: "completed", conclusion: "success" },
  ];
};

async function body(req) {
  let data = "";
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
}

const trees = new Map();

/** PR comments by "repo#number". api#3 already had a rebase asked for, which didn't help. */
const comments = {
  // Like mapos.com#2: Dependabot never reacted to the recreate.
  "api#4": [{ id: 3, body: "@dependabot recreate", user: { login: "me" }, created_at: ago(0, 1), reactions: { "+1": 0 } }],
  "api#3": [
    { id: 1, body: "@dependabot rebase", user: { login: "me" }, created_at: ago(0, 2) },
    {
      id: 2,
      body: "Looks like undici is up-to-date now, so this is no longer needed. <details>more</details>",
      user: { login: "dependabot[bot]" },
      created_at: ago(0, 2),
    },
  ],
};

// --- One-click setup (GitHub App Manifest flow) ---
const MOCK_PEM = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
}).privateKey;
let lastManifest = null;
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
async function rawBody(req) {
  let data = "";
  for await (const chunk of req) data += chunk;
  return data;
}

async function manifestRoutes(req, res, url, p) {
  if (req.method === "POST" && /^(\/organizations\/[^/]+)?\/settings\/apps\/new$/.test(p)) {
    lastManifest = JSON.parse(new URLSearchParams(await rawBody(req)).get("manifest") ?? "{}");
    const back = `${lastManifest.redirect_url}?code=mock-code-123&state=${encodeURIComponent(url.searchParams.get("state") ?? "")}`;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><title>Create GitHub App (mock)</title>
<body style="font-family:system-ui;max-width:640px;margin:48px auto;line-height:1.5">
<h1>Create GitHub App <small style="color:#888">(mock)</small></h1>
<p>App name: <strong>${esc(lastManifest.name)}</strong></p>
<p>Permissions:</p><pre>${esc(JSON.stringify(lastManifest.default_permissions, null, 2))}</pre>
<a id="create" href="${esc(back)}" style="display:inline-block;background:#1f883d;color:#fff;padding:8px 16px;border-radius:6px;text-decoration:none">Create GitHub App</a>
</body>`);
    return true;
  }
  const conv = p.match(/^\/app-manifests\/([^/]+)\/conversions$/);
  if (req.method === "POST" && conv) {
    if (conv[1] !== "mock-code-123" || !lastManifest) {
      json(res, 404, { message: "Not Found" });
      return true;
    }
    json(res, 201, {
      id: 4242,
      slug: "patchboard-demo",
      name: lastManifest.name,
      html_url: `${BASE}/apps/patchboard-demo`,
      owner: { login: "acme" },
      pem: MOCK_PEM,
      client_id: "Iv1.mock",
      client_secret: "mock-client-secret",
      webhook_secret: "mock-webhook-secret",
    });
    return true;
  }
  if (req.method === "GET" && /^\/apps\/[^/]+\/installations\/new$/.test(p)) {
    const to = lastManifest?.setup_url ?? "http://127.0.0.1:3000/setup";
    res.writeHead(302, { location: `${to}?installation_id=1&setup_action=install` });
    res.end();
    return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE);
  const p = decodeURIComponent(url.pathname);
  const m = (re) => p.match(re);
  let r;

  if (await manifestRoutes(req, res, url, p)) return;

  if (p === "/app") {
    return json(res, 200, { slug: "patchboard-demo", name: "Patchboard (demo)", html_url: `${BASE}/apps/patchboard-demo`, permissions: PERMISSIONS });
  }
  if (p === "/app/installations") {
    return json(res, 200, [{ id: 1, account: { login: "acme" }, target_type: "Organization", html_url: "https://github.com/organizations/acme/settings/installations/1", permissions: PERMISSIONS, repository_selection: "all", suspended_at: null }]);
  }
  if ((r = m(/^\/app\/installations\/(\d+)\/access_tokens$/))) {
    return json(res, 201, { token: `ghs_mock${randomBytes(16).toString("hex")}`, expires_at: new Date(now + 3_600_000).toISOString(), permissions: PERMISSIONS, repository_selection: "all" });
  }
  if (p === "/user") {
    const auth = req.headers.authorization ?? "";
    return auth.includes(process.env.MOCK_USER_TOKEN ?? "mock-user-token")
      ? json(res, 200, { login: "acme-owner" })
      : json(res, 401, { message: "Bad credentials" });
  }
  if (p === "/installation/repositories") {
    const repositories = Object.values(state).map((s) => s.repo);
    return json(res, 200, { total_count: repositories.length, repositories });
  }

  // --- Coolify API (COOLIFY_API_URL=http://127.0.0.1:4010, COOLIFY_API_TOKEN=mock-coolify-token) ---
  if (p.startsWith("/api/v1/")) {
    if (req.headers.authorization !== "Bearer mock-coolify-token") return json(res, 401, { message: "Unauthenticated." });
    if (p === "/api/v1/applications") return json(res, 200, COOLIFY_APPS);
    if ((r = m(/^\/api\/v1\/deployments\/applications\/([^/]+)$/))) {
      const d = COOLIFY_DEPLOYMENTS[r[1]];
      // "logs" is deliberately included: Patchboard must never pass it to the browser.
      return json(res, 200, { count: d ? 1 : 0, deployments: d ? [{ ...d, logs: "SECRET_TOKEN=do-not-leak" }] : [] });
    }
    return json(res, 404, { message: "Not found." });
  }

  if (!(r = m(/^\/repos\/acme\/([^/]+)(\/.*)?$/))) return json(res, 404, { message: "Not Found" });
  const s = state[r[1]];
  const rest = r[2] ?? "";
  if (!s) return json(res, 404, { message: "Not Found" });
  let q;

  if (rest === "") return json(res, 200, s.repo);
  // Repository admin settings: like a real App without "Administration", only the user's token may use them.
  if (rest === "/vulnerability-alerts" || rest === "/automated-security-fixes") {
    const isAdmin = (req.headers.authorization ?? "").includes(process.env.MOCK_USER_TOKEN ?? "mock-user-token");
    if (!isAdmin) return json(res, 403, { message: "Resource not accessible by integration" });
    if (req.method === "PUT") {
      if (rest === "/vulnerability-alerts") s.alertsDisabled = false;
      else if (s.alertsDisabled) return json(res, 422, { message: "Dependabot alerts must be enabled first." });
      else s.securityUpdates = true;
      res.writeHead(204);
      return res.end();
    }
    if (rest === "/vulnerability-alerts") {
      if (s.alertsDisabled) return json(res, 404, { message: "Not Found" });
      res.writeHead(204);
      return res.end();
    }
    return s.securityUpdates ? json(res, 200, { enabled: true, paused: false }) : json(res, 404, { message: "Not Found" });
  }
  if (rest === "/dependabot/alerts") {
    if (s.alertsDisabled) return json(res, 403, { message: "Dependabot alerts are disabled for this repository." });
    return json(res, 200, s.alerts.map((a) => ({ ...a, html_url: `https://github.com/acme/${r[1]}/security/dependabot/${a.number}` })));
  }
  if (rest === "/pulls" && req.method === "GET") {
    return json(res, 200, url.searchParams.get("state") === "closed" ? s.closed : s.pulls);
  }
  if (rest === "/pulls" && req.method === "POST") {
    const b = await body(req);
    const created = pr(100 + s.pulls.length, b.title, { author: "patchboard-demo[bot]", ref: b.head, days: 0 });
    created.html_url = `https://github.com/acme/${r[1]}/pull/${created.number}`;
    created.head.repo.full_name = s.repo.full_name;
    s.pulls.push(created);
    return json(res, 201, created);
  }
  if ((q = rest.match(/^\/pulls\/(\d+)$/)) && req.method === "PATCH") {
    const found = s.pulls.find((x) => x.number === Number(q[1]));
    if (!found) return json(res, 404, { message: "Not Found" });
    const b = await body(req);
    if (typeof b.body === "string") found.body = b.body;
    return json(res, 200, found);
  }
  // Dependabot commands: like GitHub, only a person's token counts (MOCK_USER_TOKEN), not the App's.
  if ((q = rest.match(/^\/issues\/(\d+)\/comments$/)) && req.method === "POST") {
    const auth = req.headers.authorization ?? "";
    if (!auth.includes(process.env.MOCK_USER_TOKEN ?? "mock-user-token")) {
      return json(res, 403, { message: "Resource not accessible by personal access token" });
    }
    const b = await body(req);
    console.log(`comment on acme/${r[1]}#${q[1]}: ${b.body}`);
    const c = { id: Date.now(), body: b.body, user: { login: "me" }, created_at: new Date().toISOString() };
    (comments[`${r[1]}#${q[1]}`] ??= []).push(c);
    return json(res, 201, c);
  }
  if ((q = rest.match(/^\/issues\/(\d+)\/comments$/))) return json(res, 200, comments[`${r[1]}#${q[1]}`] ?? []);
  if ((q = rest.match(/^\/pulls\/(\d+)$/))) {
    const found = s.pulls.find((x) => x.number === Number(q[1]));
    return found ? json(res, 200, found) : json(res, 404, { message: "Not Found" });
  }
  if ((q = rest.match(/^\/pulls\/(\d+)\/commits$/))) {
    const found = s.pulls.find((x) => x.number === Number(q[1]));
    if (!found) return json(res, 404, { message: "Not Found" });
    const list = found.commitList ?? [{ sha: found.head.sha, message: found.title, author: found.user.login }];
    return json(
      res,
      200,
      list.map((c) => ({
        sha: c.sha,
        html_url: `https://github.com/acme/${r[1]}/commit/${c.sha}`,
        author: { login: c.author },
        commit: { message: c.message, author: { name: c.author } },
        parents: Array.from({ length: c.parents ?? 1 }, () => ({ sha: sha() })),
      })),
    );
  }
  if ((q = rest.match(/^\/compare\/[^.]+\.\.\.([0-9a-f]{40})$/))) {
    const commit = s.pulls.flatMap((x) => x.commitList ?? []).find((c) => c.sha === q[1]);
    return json(res, 200, { status: commit?.onBase ? "behind" : "diverged" });
  }
  if ((q = rest.match(/^\/pulls\/(\d+)\/merge$/)) && req.method === "PUT") {
    const b = await body(req);
    const idx = s.pulls.findIndex((x) => x.number === Number(q[1]));
    if (idx < 0) return json(res, 404, { message: "Not Found" });
    if (b.sha && b.sha !== s.pulls[idx].head.sha) return json(res, 409, { message: "Head branch was modified." });
    const [merged] = s.pulls.splice(idx, 1);
    s.closed.unshift({ ...merged, state: "closed", merged_at: new Date().toISOString() });
    return json(res, 200, { merged: true, sha: sha(), message: "Pull Request successfully merged" });
  }
  if ((q = rest.match(/^\/commits\/([^/]+)\/check-runs$/))) {
    const ref = decodeURIComponent(q[1]);
    const prMatch = s.pulls.find((x) => x.head.sha === ref);
    const runs = checkRuns(prMatch ? prMatch.checks : s.branchChecks);
    return json(res, 200, { total_count: runs.length, check_runs: runs });
  }
  if (rest.startsWith("/branches/")) {
    return json(res, 200, { name: "main", protected: s.protected, protection: { enabled: s.protected, required_status_checks: s.protected ? { contexts: ["Build"], checks: [{ context: "Build" }] } : { contexts: [], checks: [] } } });
  }
  if (rest.startsWith("/rules/branches/")) return json(res, 200, []);
  if ((q = rest.match(/^\/contents\/?(.*)$/))) {
    const path = decodeURIComponent(q[1]);
    s.written ??= {};
    if (req.method === "PUT") {
      const b = await body(req);
      if (s.written[path] || (path === ".github/dependabot.yml" && s.dependabotYml)) {
        return json(res, 422, { message: "Invalid request. \"sha\" wasn't supplied." });
      }
      s.written[path] = Buffer.from(b.content, "base64").toString("utf8");
      console.log(`wrote acme/${r[1]}/${path} on ${b.branch}: ${b.message}`);
      return json(res, 201, { content: { path }, commit: { sha: sha() } });
    }
    const stored = s.written[path] ?? (path === ".github/dependabot.yml" ? s.dependabotYml : undefined);
    if (stored) {
      return json(res, 200, { type: "file", name: path.split("/").pop(), content: Buffer.from(stored).toString("base64"), encoding: "base64" });
    }
    if (path === "") return json(res, 200, s.files.map((name) => ({ name, type: "file" })));
    if (path === ".github") return json(res, 200, [{ name: "workflows", type: "dir" }]);
    if (path === ".github/workflows") return json(res, 200, s.workflows.map((name) => ({ name, type: "file" })));
    if (path === "package.json") {
      const content = Buffer.from(`${JSON.stringify(s.packageJson ?? { name: r[1], scripts: { build: "next build" } }, null, 2)}\n`).toString("base64");
      return json(res, 200, { type: "file", name: "package.json", content, encoding: "base64" });
    }
    return json(res, 404, { message: "Not Found" });
  }
  if (rest.startsWith("/git/ref/heads/")) return json(res, 200, { object: { sha: sha() } });
  if (rest.startsWith("/git/commits/") && req.method === "GET") return json(res, 200, { tree: { sha: sha() } });
  if (rest === "/git/trees") {
    const b = await body(req);
    const id = sha();
    trees.set(id, b.tree.map((t) => t.path));
    return json(res, 201, { sha: id });
  }
  if (rest === "/git/commits") {
    const b = await body(req);
    const id = sha();
    trees.set(id, trees.get(b.tree) ?? []);
    return json(res, 201, { sha: id });
  }
  if (rest === "/git/refs") {
    const b = await body(req);
    const paths = trees.get(b.sha) ?? [];
    if (process.env.MOCK_NO_WORKFLOWS === "1" && paths.some((x) => x.startsWith(".github/workflows/"))) {
      return json(res, 422, { message: "refusing to allow a GitHub App to create or update workflow `.github/workflows/ci.yml` without `workflows` permission" });
    }
    return json(res, 201, { ref: b.ref, object: { sha: b.sha } });
  }
  return json(res, 404, { message: `Mock has no route for ${req.method} ${p}` });
});

server.listen(PORT, "127.0.0.1", () => console.log(`Mock GitHub API on ${BASE}`));
