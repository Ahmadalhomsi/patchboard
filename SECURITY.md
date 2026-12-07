# Security policy

Patchboard holds credentials that can merge pull requests in your repositories, so we take security reports
seriously and appreciate your help.

## Reporting a vulnerability

**Please don't open a public issue for security problems.**

Report privately through GitHub: open the repository's **Security** tab and click **Report a vulnerability**
([direct link](https://github.com/Ahmadalhomsi/patchboard/security/advisories/new)).

Please include:

- what an attacker could do, and what they need first (for example "a signed-in user" or "no access");
- steps to reproduce, or a proof of concept;
- the Patchboard version or commit, and how it's deployed (Docker, Coolify, ...).

What to expect:

- an acknowledgement within **3 working days**;
- an assessment and a plan within **10 working days**;
- a fix released as soon as practical, with credit in the changelog if you'd like it.

## Supported versions

Security fixes are released for the latest minor version. Please upgrade before reporting, if you can.

| Version | Supported |
| --- | --- |
| 0.1.x | ✅ |

## Scope

In scope: the Patchboard application, its Docker image, and the default configuration in this repository.

Out of scope: vulnerabilities in GitHub, Google, Coolify or other third-party services; issues that need an
already-compromised server or admin access to the environment variables; missing hardening on deployments that
ignore the documented setup (for example running without HTTPS).

## How Patchboard protects you

- Sign-in with Google only, limited to the emails in `ALLOWED_EMAILS`; the allowlist is checked on every request.
- Encrypted, httpOnly session cookies (`Secure` on HTTPS); no OAuth tokens are stored in the session.
- GitHub access through a GitHub App with minimal permissions; tokens are short-lived and stay on the server.
- One-click GitHub setup is protected by a random, single-use state value in an httpOnly cookie. The App's
  private key is stored encrypted (AES-256-GCM, key derived from `AUTH_SECRET`). The OAuth client secret and
  webhook secret GitHub also returns are discarded.
- Every write action re-checks the session and request origin, validates its input, is rate-limited, and is
  written to the audit log **before** it runs. If the audit log can't be written, the action doesn't run.
- Merges are only allowed when all checks passed and GitHub reports the PR as cleanly mergeable, and only for the
  exact commit the user reviewed.
- Onboarding never pushes to the default branch; it opens a pull request from a new branch.
- Strict per-request Content-Security-Policy with nonces, `frame-ancestors 'none'`, and other security headers.
- Logs never include tokens, private keys or database passwords; Coolify build logs are never sent to the browser.
- The container runs as a non-root user.
