#!/bin/sh
# Applies database migrations, then starts Patchboard.
# Retries for a while so the app can start before the database is ready
# (common on Coolify and docker compose).
set -e

if [ -z "$DATABASE_URL" ]; then
  echo "[patchboard] DATABASE_URL is not set. Set it to your PostgreSQL connection string." >&2
  exit 1
fi

if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  attempt=1
  max_attempts="${MIGRATION_MAX_ATTEMPTS:-15}"
  until (cd /migrator && node node_modules/prisma/build/index.js migrate deploy); do
    if [ "$attempt" -ge "$max_attempts" ]; then
      echo "[patchboard] Could not apply database migrations after $attempt attempts. Is the database reachable?" >&2
      exit 1
    fi
    echo "[patchboard] Database not ready (attempt $attempt/$max_attempts). Retrying in 3s..."
    attempt=$((attempt + 1))
    sleep 3
  done
fi

exec "$@"
