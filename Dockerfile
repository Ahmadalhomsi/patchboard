# syntax=docker/dockerfile:1
#
# Patchboard production image.
#   docker build -t patchboard .
# Stages: deps -> builder -> migrator -> runner (small, non-root).

# Node.js LTS major used for build and runtime.
ARG NODE_VERSION=26
# Must match "packageManager" in package.json. A unit test checks this, and
# Renovate updates both in the same PR.
# renovate: datasource=npm depName=pnpm
ARG PNPM_VERSION=12.30.1

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS base
ARG PNPM_VERSION
# openssl: needed by Prisma's migration engine on Alpine.
RUN apk add --no-cache openssl libc6-compat \
 && npm install -g "pnpm@${PNPM_VERSION}" \
 && test "$(pnpm --version)" = "${PNPM_VERSION}"
ENV NEXT_TELEMETRY_DISABLED=1

# ---------------------------------------------------------------------------
FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# No secrets are needed at build time; everything is read at runtime.
RUN pnpm run build

# ---------------------------------------------------------------------------
# Prisma CLI for `prisma migrate deploy`, isolated from the app's runtime
# dependencies. Version is read from package.json so it always matches.
# pnpm-workspace.yaml brings the security overrides and allowed build scripts.
FROM base AS migrator
WORKDIR /migrator
COPY package.json /tmp/app-package.json
COPY pnpm-workspace.yaml ./
RUN PRISMA_VERSION="$(node -p "require('/tmp/app-package.json').devDependencies.prisma")" \
 && printf '{"name":"patchboard-migrator","private":true,"dependencies":{"prisma":"%s"}}\n' "$PRISMA_VERSION" > package.json \
 && printf '\nnodeLinker: hoisted\n' >> pnpm-workspace.yaml \
 && pnpm install --no-frozen-lockfile --prod \
 && rm -rf /root/.cache /root/.local/share/pnpm
COPY prisma ./prisma
COPY prisma.config.ts ./

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runner
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=migrator /migrator /migrator
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/api/health" || exit 1

ENTRYPOINT ["sh", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.js"]
