<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-wordmark-dark.svg">
  <img src="public/brand/logo-wordmark.svg" alt="Patchboard" width="300">
</picture>

### Keep every repo patched, from one board.

A self-hosted dashboard for dependency updates and security fixes across all your GitHub repositories,
built for developers who aren't DevOps experts.

[![CI](https://github.com/Ahmadalhomsi/patchboard/actions/workflows/ci.yml/badge.svg)](https://github.com/Ahmadalhomsi/patchboard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-4f46e5.svg)](LICENSE)
[![Renovate](https://img.shields.io/badge/renovate-enabled-16a34a.svg?logo=renovatebot)](renovate.json)
[![Self-hosted](https://img.shields.io/badge/self--hosted-Docker%20%7C%20Coolify-111827.svg)](#quick-start)

</div>

<p align="center">
  <img src="docs/screenshots/board-light.png" alt="The Patchboard board in light mode: tracked repositories grouped by priority, with status, security alerts, update PRs and CI checks" width="49%">
  <img src="docs/screenshots/board-dark.png" alt="The same board in dark mode" width="49%">
</p>

## Why

You have a dozen repos. Each one has Dependabot alerts, Renovate or Dependabot PRs, CI that's sometimes red,
and an app that auto-deploys from `main`. Patchboard puts all of that on one board, explains every item in
plain language ("build-time tool, low risk" vs "runs in production, fix soon"), and lets you act safely, with a
confirmation that tells you exactly what will happen first.

## Features

**Overview (read-only)**
- One table for every repo: open security alerts by severity, open Renovate/Dependabot PRs, CI checks on the
  default branch, the last merged update, and a **status** (healthy / needs attention / security risk) with a
  one-line reason. Filter by status or search by name. Repositories with **critical** alerts in production are
  highlighted and listed in a banner, so you fix those first.
- **Choose what you track.** On the **Repositories** page, take unused repositories off the board (they aren't
  checked at all, so the board loads faster), set **High / Normal / Low** priority, and decide whether new
  repositories show up automatically. Bulk actions include *Ignore inactive* (no push in 6 months).
- Repo pages that explain each alert and update PR: how risky it is, whether it ships to production, and how to fix it.
- Colors always come with an icon and text. Green = healthy, amber = needs attention, red = security risk.

**Safe actions**
- **Merge** an update PR, enabled only when every check passed and GitHub reports the PR as cleanly mergeable.
  The confirmation warns that merging may deploy to production (and names the Coolify app, if any).
  Patchboard merges the exact commit you reviewed; if the PR changed, it refuses.
- **Onboard repo** opens a pull request (never a push to your default branch) that adds:
  1. `renovate.json`: minor and patch updates grouped and automerged once checks pass, majors never automerged,
     weekly lockfile maintenance, vulnerability fixes labeled `security`;
  2. a GitHub Actions CI workflow: `pnpm install --frozen-lockfile`, type-check, build;
  3. the `packageManager` field, if missing.

  It then shows which branch-protection setting to turn on, with a direct link.

**Coolify (optional, read-only)**
- Each app's latest deployment status, with a link to its logs. Patchboard never triggers a deployment.

**Built to be trusted**
- Google sign-in with an email allowlist. Everyone else is rejected.
- GitHub access through your own **GitHub App** with minimal permissions, not a personal token, created for you
  in three clicks from the Setup page.
- Every write action re-checks your session, validates input, is rate-limited, and is written to an **Activity**
  log (who, what, repo, when, result) *before* it runs.
- Strict per-request Content-Security-Policy, secure cookies, CSRF protection, security headers.
- Secrets stay on the server. They're never sent to the browser or written to logs.

<p align="center">
  <img src="docs/screenshots/merge-dialog-light.png" alt="Merge confirmation dialog warning that merging may deploy to production" width="49%">
  <img src="docs/screenshots/onboard-dialog-dark.png" alt="Onboarding dialog listing the files the pull request will add" width="49%">
</p>

<p align="center">
  <img src="docs/screenshots/repositories-light.png" alt="The Repositories page: a checkbox per repository to keep it on the board, its last push, and a priority menu" width="70%">
</p>

## Contents

- [Quick start](#quick-start)
- [Deploy on Coolify](#deploy-on-coolify)
- [Connect GitHub](#connect-github)
- [Google OAuth setup](#google-oauth-setup)
- [Configuration](#configuration)
- [Local development](#local-development)
- [FAQ](#faq)
- [Roadmap](#roadmap)

## Quick start

Requirements: Docker with Compose and a [Google OAuth client](#google-oauth-setup). GitHub is connected from
inside Patchboard in three clicks (see [Connect GitHub](#connect-github)).

```bash
git clone https://github.com/Ahmadalhomsi/patchboard.git
cd patchboard
cp .env.example .env        # fill in the [required] values
docker compose up -d --build
```

Open <http://localhost:3000> and sign in with an email listed in `ALLOWED_EMAILS`.
Database migrations run automatically when the container starts.
Then open **Setup** and click **Create GitHub App** to connect GitHub. The Setup page also checks every
setting and every GitHub App permission.

## Deploy on Coolify

Patchboard deploys from this Git repository with only environment variables to set.

1. **Create the database.** In your Coolify project: **+ New → Database → PostgreSQL**. Start it and copy its
   **Postgres URL (internal)**.
2. **Create the app.** **+ New → Application**, pick this repository (public repo, your fork, or via Coolify's
   GitHub App), branch `main`.
3. **Build settings.** Build pack: **Dockerfile**. Ports exposes: **3000**.
4. **Domain.** Set your domain, e.g. `https://patchboard.example.com`. Coolify handles HTTPS.
5. **Environment variables.** Add these (see [Configuration](#configuration) for all options):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | the internal Postgres URL from step 1 |
   | `AUTH_SECRET` | output of `openssl rand -base64 32` |
   | `AUTH_URL` | `https://patchboard.example.com` |
   | `AUTH_TRUST_HOST` | `true` |
   | `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | from [Google OAuth setup](#google-oauth-setup) |
   | `ALLOWED_EMAILS` | `you@example.com` |

   No GitHub variables are needed: you connect GitHub from the Setup page after the first deploy.
   No build-time variables are needed either; everything is read at runtime.
6. **Health check.** The image has a built-in `HEALTHCHECK` on `/api/health`. If you configure Coolify's own
   health check, use path `/api/health`, port `3000`.
7. **Deploy.** The container applies database migrations, then starts. Watch the logs for
   `All migrations have been successfully applied.`
8. **Finish Google setup.** Make sure `https://patchboard.example.com/api/auth/callback/google` is an authorized
   redirect URI in your Google OAuth client.
9. **Connect GitHub.** Sign in, open **Setup** and click **Create GitHub App** ([details](#connect-github)).

**Optional, show deployments:** in Coolify go to **Keys & Tokens → API tokens**, create a token with read access
(make sure the API is enabled in Coolify's settings), then set `COOLIFY_API_URL` to your Coolify dashboard's
address (e.g. `https://coolify.example.com`) and `COOLIFY_API_TOKEN` on Patchboard, and redeploy. One Coolify
dashboard covers every server it manages. Skipping this is fine: Patchboard works the same without it, and
Coolify's own notifications (email, Telegram, ...) still tell you about failed deploys.

> Prefer Docker Compose? Coolify can also deploy `docker-compose.yml` with the Docker Compose build pack. The
> Dockerfile route above, with a Coolify-managed database, is simpler to back up and upgrade.

## Connect GitHub

Patchboard talks to GitHub through a GitHub App that **you** own. It only sees the repositories you install it
on. You don't have to create it by hand:

1. Sign in to Patchboard and open **Setup**.
2. Choose **My personal account** or **An organization** (you must be an org owner) and click
   **Create GitHub App**. GitHub opens with everything already filled in: the name, the minimal permissions
   below, no webhooks, and private to you. You can rename it there.
3. Click **Create GitHub App** on GitHub. GitHub sends the App's ID and private key straight back to Patchboard,
   which stores the key encrypted in its database. There's nothing to copy or paste.
4. GitHub then asks where to install the App: pick **All repositories** or **Only select repositories** and click
   **Install**. You land back on Setup, and your repositories are on the board.

This uses GitHub's official [App manifest flow](https://docs.github.com/apps/sharing-github-apps/registering-a-github-app-from-a-manifest),
the same way tools like Coolify connect to GitHub. To add repositories later, use **Install on more repos** on
the Setup page. **Disconnect** makes Patchboard forget the App; delete the App on GitHub if you no longer need it.

The App gets these **repository permissions** (everything else stays *No access*):

| Permission | Access | Why |
| --- | --- | --- |
| Contents | **Read and write** | read config files, merge PRs, create the onboarding branch |
| Pull requests | **Read and write** | list update PRs, merge them, open the onboarding PR |
| Checks | **Read-only** | CI status of the default branch and each PR |
| Dependabot alerts | **Read-only** | open security alerts and their severity |
| Metadata | **Read-only** | always required by GitHub |
| Workflows | **Read and write** | only so **Onboard repo** can add the CI workflow file. GitHub requires this permission for any change under `.github/workflows/`. You may remove it; Patchboard then shows you the CI file to add by hand. |

> The private key is encrypted with a key derived from `AUTH_SECRET`. If you change `AUTH_SECRET`, Patchboard
> can't read the stored key anymore: click **Disconnect** on Setup and connect again.

> Also enable **Dependabot alerts** on each repo (Settings → Code security), and install the
> [Renovate GitHub App](https://github.com/apps/renovate) on repos you onboard.

<details>
<summary><strong>Prefer environment variables? (manual setup)</strong></summary>

If `GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY` are set, Patchboard uses them instead of the stored App.

1. Go to **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**
   (for an organization: **Org settings → Developer settings → GitHub Apps**).
2. **GitHub App name:** anything unique. **Homepage URL:** your Patchboard URL.
3. **Webhook:** uncheck **Active**. Leave **Callback URL** empty.
4. Set the **repository permissions** from the table above. **Where can this GitHub App be installed?** Only on this account.
5. Click **Create GitHub App**. The **App ID** at the top of the page → `GITHUB_APP_ID`.
6. **Private keys → Generate a private key**, then encode the downloaded `.pem` on one line:
   ```bash
   base64 -w0 your-app.private-key.pem                 # Linux
   base64 -i your-app.private-key.pem | tr -d '\n'     # macOS
   ```
   Put the result in `GITHUB_APP_PRIVATE_KEY`.
7. **Install App** (left menu) → choose your account and repositories.

</details>

If you change permissions later, GitHub asks each installation to approve them. The Setup page tells you when
an installation hasn't accepted them yet.

## Google OAuth setup

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create (or pick) a project.
2. **APIs & Services → OAuth consent screen** (Google Auth Platform): app name `Patchboard`, user type
   **External**, your support email. The default scopes (`openid`, `email`, `profile`) are all Patchboard needs.
   While the app is in *Testing*, add your Google accounts as **test users**.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.**
   - **Authorized JavaScript origins:** `https://patchboard.example.com`
   - **Authorized redirect URIs:** `https://patchboard.example.com/api/auth/callback/google`

   The redirect URL format is always `<your Patchboard URL>/api/auth/callback/google`.
   For local use add `http://localhost:3000` and `http://localhost:3000/api/auth/callback/google` too.
4. Copy the **Client ID** → `AUTH_GOOGLE_ID` and **Client secret** → `AUTH_GOOGLE_SECRET`.
5. List who may sign in in `ALLOWED_EMAILS`. Anyone else is turned away, even with a valid Google account.

## Configuration

Everything is configured with environment variables. [`.env.example`](.env.example) documents each one.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes | | PostgreSQL connection string (stores the activity log and the connected GitHub App). |
| `AUTH_SECRET` | yes | | 32+ random characters; encrypts session cookies and the stored GitHub App key. `openssl rand -base64 32` |
| `AUTH_GOOGLE_ID` | yes | | Google OAuth client ID. |
| `AUTH_GOOGLE_SECRET` | yes | | Google OAuth client secret. |
| `ALLOWED_EMAILS` | yes | | Comma-separated Google emails allowed to sign in. Empty = nobody. |
| `AUTH_URL` | recommended | from request | Public URL, e.g. `https://patchboard.example.com`. |
| `AUTH_TRUST_HOST` | behind a proxy | | `true` to trust `X-Forwarded-*` headers (Coolify, Traefik, nginx, Docker). |
| `GITHUB_APP_ID` | no | | Only for [manual setup](#connect-github); leave empty to connect from the Setup page. Numeric App ID. |
| `GITHUB_APP_PRIVATE_KEY` | no | | Only for manual setup. App private key: PEM (with `\n`) or base64 of the `.pem` file. |
| `GITHUB_ALLOWED_OWNERS` | no | all | Only show installations owned by these GitHub accounts/orgs. |
| `GITHUB_API_URL` | no | `https://api.github.com` | GitHub Enterprise Server API URL, e.g. `https://github.example.com/api/v3`. |
| `GITHUB_USER_TOKEN` | no | | Fine-grained token from your GitHub account. *Pull requests: Read and write* enables the *Fix this PR* / *Start over* buttons (Dependabot ignores commands from Apps, so Patchboard posts them as you). Add *Administration: Read and write* to turn on Dependabot per repository from the Repositories page. |
| `COOLIFY_API_URL` | no | | Coolify base URL. Enables the deployments integration with the token below. |
| `COOLIFY_API_TOKEN` | no | | Coolify API token (read access is enough). |
| `CACHE_TTL_SECONDS` | no | `300` | How long GitHub data is cached. |
| `STALE_PR_DAYS` | no | `14` | Update PRs open longer than this make a repo "needs attention". |
| `ONBOARD_PNPM_VERSION` | no | `10.34.9` | pnpm version written to `packageManager` when onboarding a repo. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | no | `20` | Sign-in attempts per IP per minute. |
| `WRITE_RATE_LIMIT_PER_MINUTE` | no | `10` | Merge/onboard actions per user per minute. |
| `READ_RATE_LIMIT_PER_MINUTE` | no | `30` | Refreshes and previews per user per minute. |
| `TZ` | no | `UTC` | Time zone for absolute times on the Activity page. |
| `PORT` | no | `3000` | Host port in `docker-compose.yml`. |
| `POSTGRES_PASSWORD` | no | `patchboard` | Password of the bundled Postgres in `docker-compose.yml`. |
| `SKIP_MIGRATIONS` | no | `false` | Skip `prisma migrate deploy` on container start. |
| `MIGRATION_MAX_ATTEMPTS` | no | `15` | Migration retries (3 s apart) while the database starts. |

## Local development

```bash
pnpm install
cp .env.example .env
pnpm prisma dev --detach          # local Postgres; or: docker compose up -d db
pnpm db:deploy                    # apply migrations
pnpm dev                          # http://localhost:3000
```

No GitHub App yet? Run the mock API and point Patchboard at it (see [CONTRIBUTING.md](CONTRIBUTING.md)):

```bash
node scripts/mock-api.mjs         # fake GitHub + Coolify with six demo repos
```

Checks used in CI: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, plus a Docker build and smoke test.

**Rebranding:** all colors, radii, spacing and fonts are tokens in [`app/theme.css`](app/theme.css). Logos live in
`public/brand/`; regenerate the favicon, app icons and social image with `pnpm brand:generate`. A test checks that
every text color still meets WCAG AA contrast in both themes.

## FAQ

**Does Patchboard store my code or GitHub data?**
No. It reads from GitHub on demand and caches results in memory for a few minutes. The database holds only the
activity log, your board preferences (tracked repositories and priorities) and, if you used one-click setup, the
GitHub App's ID and encrypted private key.

**How often does it check GitHub? Is there a cron job?**
No cron job. When you open the board, Patchboard loads data for your tracked repositories and keeps it for
`CACHE_TTL_SECONDS` (5 minutes by default). After that, the board still opens instantly with the last data
(for up to an hour) while a fresh copy loads in the background; the next view shows it. Only the very first
view after a restart waits for GitHub. The board shows how old its data is, and **Refresh** always waits for
fresh data. Ignored repositories are never checked, so ignoring unused ones makes that first load faster.

**How do I fix security alerts?**
An alert means a dependency has a known vulnerability; you fix it by updating that package. Patchboard doesn't
edit your code. Instead:
1. Let a bot open the fix PRs: turn on *Dependabot security updates* (repository **Settings → Code security**),
   or **Onboard repo** and install the [Renovate app](https://github.com/apps/renovate). Both open a pull
   request per fixable alert. **Onboard repo** on its own fixes nothing until Renovate is installed.
2. The fix PRs appear on the repo page under *Update PRs*, marked as security fixes. Merge them once checks pass.
3. The alert closes by itself when the fix reaches the default branch.

The repo page shows these steps above the alert list, with how many alerts have a fix available.

**An update PR says it has conflicts or is behind. What now?**
The bot has to rebuild it. Under that PR, Patchboard walks you through it one step at a time:
1. **Fix this PR** asks the bot to rebuild it. Wait a few minutes, then press **Refresh**. Merge turns on when it's
   done and checks pass. (Dependabot stops doing this by itself for PRs older than 30 days, so old PRs need this.)
2. If that didn't help after 15 minutes, the button becomes **Start over**: Dependabot makes a fresh PR with the same
   updates.
3. If that fails too, Patchboard shows Dependabot's reply and links to the PR, which usually says why.

If the bot ignores the requests entirely (no 👍 on the comment), Patchboard says so and offers **Copy fix prompt**: a
ready-made prompt for Claude Code (or another coding agent) opened in the project. It lists every open alert with
the version that fixes it, plus the stuck PRs' updates, and asks the agent to update them with the project's own
package manager (`pnpm audit --fix=update` / `npm audit fix` first, overrides only as a last resort), check the
build and tests, and push. The same button is on the security alerts list. Note that `pnpm up <pkg>@<version>`
only works for packages listed in package.json; for indirect ones it fails, which is why the prompt doesn't rely on it.

If someone pushed their own commits to the bot's branch (for example by merging another PR into it), the bot won't
rebase it anymore, and Patchboard won't merge it, since that would also ship those changes. Patchboard lists those
commits and whether each is already on your default branch; once they are (or you don't need them), **Start over**.

Renovate works out of the box. Dependabot only takes commands from people, not from GitHub Apps, so for its buttons
set `GITHUB_USER_TOKEN` where Patchboard runs (in Coolify, not only in a local `.env`): on GitHub, **Settings →
Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**, choose your repositories
(or all), set **Pull requests** to **Read and write**, and paste it in. The Setup page tests it and shows which
account it posts as. Without it, Patchboard shows the comment to copy and post on the PR yourself.

**Can I turn on Dependabot only for some repositories?**
Yes, on the **Repositories** page. The *Dependabot* column shows whether each repository has alerts and security
updates on. **Turn on Dependabot (N)** turns both on for the repositories currently shown (use the search and the
All/Tracked/Ignored filter to choose), and each row has its own *Turn on*. Nothing is turned on for your whole
account. GitHub only lets repository admins change this, and Patchboard's App doesn't ask for that power by default,
so add *Administration: Read and write* to `GITHUB_USER_TOKEN` (limit the token to the repositories you want). If
you'd rather, you can grant the App *Administration* yourself; Patchboard uses it when it's there.

**Can Dependabot open one PR instead of many?**
Yes: **Group fix PRs** on the Repositories page (or on a repo page). Dependabot then puts all security fixes for a
package manager into one pull request, so you merge once and Coolify deploys once, instead of merging one by one
while Dependabot rebuilds the rest after each merge. GitHub has no API for its "Grouped security updates" switch, so
Patchboard commits a small `.github/dependabot.yml` with a security-updates group to each repository's default
branch (version updates stay off; delete the file to undo). Repositories with their own `dependabot.yml` are left
alone. **Turn on Dependabot** groups by default too. Only the App's Contents permission is needed.

**What does the "Checks" column mean?**
The result of GitHub Actions (or other CI) on the latest commit of each repository's default branch: do the
tests and build pass? It has nothing to do with deployments; with the Coolify integration on, deployments get
their own column. "Not set up" means the repository has no CI; **Onboard repo** can add it.

**Will it ever push to my default branch?**
No. Onboarding always creates a new `patchboard/onboarding-*` branch and opens a pull request. The only way
Patchboard changes your default branch is the **Merge** button, after you confirm.

**Does Patchboard automerge?**
No. Renovate automerges grouped minor and patch updates, and only after all status checks pass
(`ignoreTests: false`). When Renovate is set up to automerge into a default branch that doesn't require checks, Patchboard
warns you and shows how to turn that on (you can still push to the branch yourself). Without a bot that automerges,
required checks are optional: Patchboard's Merge button already waits for passing checks. Major updates are never automerged.

**Why a GitHub App instead of a personal access token?**
An App has narrow, per-repository permissions you can see and revoke, short-lived tokens, and isn't tied to your
personal account's full access.

**A repo shows "Unknown". Why?**
Some data couldn't be loaded, usually a missing App permission or GitHub's rate limit. Hover the cell or open the
Setup page for details.

**Can I run several replicas?**
Run one. Rate limits and the cache live in memory, which suits a personal or small-team tool.

**Does it work with GitHub Enterprise Server?**
Set `GITHUB_API_URL` to your instance's API URL.

**How do I give someone else access?**
Add their Google email to `ALLOWED_EMAILS` and restart. Removing an email locks that person out on their next
request.

## Roadmap

- GitHub webhooks for instant updates instead of polling
- "Merge all safe updates" for low-risk PRs that passed checks
- Weekly email or Slack digest
- Onboarding templates for npm, Yarn and Bun
- Snooze or acknowledge an alert with a note
- Optional shared cache and rate limits (Redis) for multi-instance deployments
- GitLab support

## Contributing & security

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as
described in [SECURITY.md](SECURITY.md). Release notes are in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
