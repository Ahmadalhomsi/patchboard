# Changelog

All notable changes to Patchboard are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

- Security updates for dependencies: pnpm 12.30.1, and fixed versions of `effect`, `mysql2` (both used by the Prisma CLI) and `minimatch`. The Docker migration step now uses the same overrides.

- The copied fix prompts tell the agent not to add Co-Authored-By or other AI attribution to the commit.

- **Group fix PRs** in bulk on the Repositories page (and from a repo page): Dependabot opens one fix PR per package manager instead of one per package, so one merge and one deploy. GitHub has no API for its grouping switch, so Patchboard adds `.github/dependabot.yml` with a security-updates group (one commit per repo; version updates stay off; repos with their own file are left alone). **Turn on Dependabot** now groups by default too.

- With two or more Dependabot PRs, the repo page offers **Copy prompt: all N in one commit**: a coding agent applies every PR at once, so there is one change and one deploy instead of a merge, a rebuild and a deploy per PR.

- After a merge, the other update PRs say the bot is rebuilding them instead of a vague "still working out", GitHub is asked twice for their state, and a tip explains merging one at a time (or grouping them into one PR).

- A repository with alerts but no update PRs now says why: fix PRs still on their way, security updates paused, or off (with a button to turn them on).

- Links to GitHub, Coolify and the docs open in a new tab, so Patchboard stays open.

- Repositories page: a **Dependabot** column, and **Turn on Dependabot** for the shown repositories or one at a time (alerts + security updates), so you don't have to enable it for your whole account. Uses `GITHUB_USER_TOKEN` with *Administration: Read and write*, or the App if you granted it that.

- **Copy fix prompt**: a ready-made prompt for Claude Code (or another coding agent) that fixes all of a repository's open alerts and stuck bot PRs, checks the build and pushes. Shown on the security alerts list, and when Dependabot ignores both rebase and recreate.

- Bot PRs that someone else committed to are no longer treated as updates: Patchboard won't merge them (checked again on the server), lists the extra commits with whether each is already on the base branch, and guides you to Start over safely.

- Repository page: update PRs and Onboard repo now come before the security alerts list, so the controls are at the top.
- Stuck update PRs (conflicts, or behind their branch) get a guided fix: **Fix this PR**, then **Start over** if that didn't help, then Dependabot's reply. Renovate works through the App; Dependabot needs the new optional `GITHUB_USER_TOKEN` (it ignores commands from Apps), which the Setup page tests.
- Dependabot grouped updates are read properly, and count as security fixes when they update a package with an open alert.

- The “require checks” warning on a repository page now only appears when Renovate automerges there, and explains how to keep pushing to the branch yourself.

### Added

- **One-click GitHub setup:** on the Setup page, **Create GitHub App** opens GitHub with the App pre-filled
  (minimal permissions, no webhooks, private). GitHub returns the App's key directly to Patchboard, which stores
  it encrypted, then takes you to install it. No more copying App IDs and private keys.
  `GITHUB_APP_ID` / `GITHUB_APP_PRIVATE_KEY` still work and take precedence.
- **Disconnect** on the Setup page to forget a connected App (audited).
- **Repositories page:** choose which repositories appear on the board (ignored ones aren't checked at all), set
  High / Normal / Low priority, decide whether new repositories are tracked automatically, and bulk-ignore
  inactive ones. Saved in the database and audited.
- **Board filters:** filter by status, search by name; high-priority repositories come first, grouped.
- The board shows how fresh its data is ("updated 2 minutes ago").
- **How to fix these** guide above the security alerts on each repo page.
- **Critical first:** repositories with critical alerts in production get a highlighted row, a banner above the
  board listing them, and a **Critical** filter; critical counts show as a solid chip.

### Changed

- **Calmer, denser design:** single-line table cells, no stat cards, smaller radii, flatter surfaces, quieter
  dark-mode status colors, ink-colored primary buttons. Health reasons no longer say "(+N more)"; the other
  issues are listed on the repo page and in the row's tooltip.
- The "CI (default branch)" column is now **Checks**, with an explanation under the table.
- **Faster board:** after the cache time, the last data is shown instantly (up to an hour) while a fresh copy
  loads in the background. Branch-protection lookups moved to the repo page (4 instead of 6 GitHub requests per
  repository), and 8 repositories load in parallel instead of 4.

- **`COOLIFY_URL` is now `COOLIFY_API_URL`.** Coolify injects its own `COOLIFY_URL` (the app's URL) into every
  container, which made Setup report the optional Coolify integration as "Needs fixing" on Coolify deployments.

## [0.1.0] - 2026-12-07

### Added

- **Board:** one table of all repositories with open Dependabot alerts by severity, open Renovate/Dependabot PRs,
  default-branch CI status, last merged update, and a health badge (healthy / needs attention / security risk)
  with a one-line reason.
- **Repo pages:** every alert and update PR explained in plain language, including whether it runs in production.
- **Merge:** merge an update PR when all checks pass and GitHub reports it cleanly mergeable, after a confirmation
  that warns about production deploys. Merges are pinned to the reviewed commit.
- **Onboard repo:** opens a pull request adding `renovate.json`, a pnpm CI workflow and the `packageManager`
  field, then shows how to protect the default branch.
- **Coolify (optional):** latest deployment status per app, with links to logs. Read-only.
- **Activity log:** every sign-in and write action with who, what, repo, when and result.
- **Setup page:** checks configuration, database, GitHub App permissions and Coolify connectivity.
- Google sign-in with an email allowlist; GitHub App authentication; rate limiting; nonce-based CSP and
  security headers.
- Light and dark themes from a single set of design tokens, with WCAG AA contrast checked by tests.
- Docker image (standalone, non-root, health check, automatic migrations), `docker-compose.yml`, Coolify guide.
- `GITHUB_API_URL` for GitHub Enterprise Server.
- Mock GitHub/Coolify API (`scripts/mock-api.mjs`) for development and demos.

[Unreleased]: https://github.com/Ahmadalhomsi/patchboard/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Ahmadalhomsi/patchboard/releases/tag/v0.1.0
