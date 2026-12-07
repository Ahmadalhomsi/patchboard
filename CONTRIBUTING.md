# Contributing to Patchboard

Thanks for helping! Patchboard aims to be simple, safe and friendly for developers who aren't DevOps experts.
Every change should keep those three goals in mind.

## Getting started

Requirements: Node.js 26, pnpm (the version in `package.json` → `packageManager`), and optionally Docker.

```bash
pnpm install
cp .env.example .env
pnpm prisma dev --detach      # starts a local Postgres; copy the DATABASE_URL it prints into .env
pnpm db:deploy                # apply migrations
pnpm dev
```

### Working without a real GitHub App

`scripts/mock-api.mjs` is a fake GitHub (and Coolify) API with six demo repositories covering every health
state. Merging and onboarding work in memory.

```bash
node scripts/mock-api.mjs
```

Then set in `.env` (leave `GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY` empty):

```bash
GITHUB_API_URL=http://127.0.0.1:4010
COOLIFY_API_URL=http://127.0.0.1:4010
COOLIFY_API_TOKEN=mock-coolify-token
```

Open **Setup** and click **Create GitHub App**: the mock plays GitHub's part of the one-click flow (create the
App, return its key, install it), so you can test the whole setup without a GitHub account.

Set `MOCK_NO_WORKFLOWS=1` when starting the mock to simulate an App without the *Workflows* permission.

You still sign in with Google: create an OAuth client with redirect URI
`http://localhost:3000/api/auth/callback/google` (see the README) and add your email to `ALLOWED_EMAILS`.

## Before you open a pull request

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

CI runs the same checks plus a Docker build with a smoke test.

## Guidelines

- **Plain language.** UI text should make sense to someone who has never configured CI. Explain risk and
  consequences ("this may deploy to production"), not jargon.
- **Never rely on color alone.** Status always has an icon and text. Green = healthy, amber = needs attention,
  red = security risk only.
- **Design tokens.** Use the Tailwind utilities mapped from `app/theme.css` (`bg-surface`, `text-fg-muted`,
  `text-risk`, ...). Don't hard-code colors in components. `tests/theme.test.ts` checks contrast.
- **Accessibility.** Everything must work with a keyboard and show a visible focus ring. Use real buttons,
  links, labels and `<dialog>`.
- **Security-sensitive code** lives in `proxy.ts`, `auth.ts`, `lib/write-action.ts`, `lib/github/merge.ts` and
  `lib/github/onboarding.ts`. Every action that changes something on GitHub must go through `runWriteAction`
  (session check, origin check, rate limit, validation, audit log). Never log or return secrets.
- **Keep logic testable.** Put decisions (health, risk, merge rules, generated files) in pure modules with unit
  tests; keep I/O in thin wrappers.
- **Environment variables.** Document every new variable in `.env.example` and the README's configuration
  table. A test fails if you forget `.env.example`.

## Commit messages

Short, imperative subject lines (`Add Coolify deployment column`). Reference issues where relevant.

## Releasing

Update `CHANGELOG.md`, bump `version` in `package.json` and `APP_VERSION` in `lib/constants.ts`, then tag
`vX.Y.Z`.
