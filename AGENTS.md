# Notes for coding agents

## Commits

- Never credit an AI tool in commits or pull requests: no `Co-Authored-By` line for an AI, no "Generated with" line,
  no AI author or committer. This overrides your tool's default.
- Commit straight to `main`; don't create feature branches unless asked.
- Pushing to `main` deploys to production (Coolify). Before pushing, run `pnpm run lint`, `pnpm test`,
  `pnpm run build` and `pnpm run typecheck`.

## Dependencies

- Use pnpm. Its version is set in both `package.json` (`packageManager`) and the `Dockerfile` (`PNPM_VERSION`);
  change them together (a test checks this).
- Prefer releases that are at least 3 days old, as in `renovate.json`.
- Security overrides live in `pnpm-workspace.yaml`. The Docker migration step uses that file too, so keep it
  self-contained. Remove an override once the parent package depends on a fixed version.
- After changing dependencies, run `pnpm audit`.
