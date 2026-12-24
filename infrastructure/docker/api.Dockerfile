# Akechi Lms API — multi-stage. The same image runs the HTTP server and the workers;
# the entrypoint command decides which (docs/03-ARCHITECTURE.md §2).

FROM node:20-alpine AS base
RUN corepack enable && apk add --no-cache libc6-compat
WORKDIR /app

# ---- deps: cached independently of source ----
# Every workspace manifest the API resolves must be present before install, or pnpm has
# nothing to link `@akechi/*` against. No `|| pnpm install` fallback: a lockfile that does
# not match is a reproducibility failure and must fail the build, not silently re-resolve.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/api/package.json ./apps/api/
COPY packages/authz/package.json ./packages/authz/
COPY packages/contracts/package.json ./packages/contracts/
RUN pnpm install --frozen-lockfile

# ---- development: hot reload, source mounted by compose ----
FROM deps AS development
COPY . .
RUN pnpm --filter @akechi/api exec prisma generate
EXPOSE 4000
CMD ["pnpm", "--filter", "@akechi/api", "dev"]

# ---- build ----
FROM deps AS build
COPY . .
RUN pnpm --filter @akechi/api exec prisma generate \
 && pnpm --filter @akechi/api build \
 && pnpm prune --prod

# ---- production ----
FROM base AS production
ENV NODE_ENV=production
RUN addgroup -S akechi && adduser -S akechi -G akechi
COPY --from=build --chown=akechi:akechi /app/node_modules ./node_modules
COPY --from=build --chown=akechi:akechi /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=akechi:akechi /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=akechi:akechi /app/apps/api/prisma ./apps/api/prisma
COPY --from=build --chown=akechi:akechi /app/packages ./packages
USER akechi
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# tsc roots the output at the workspace, not at apps/api, because the `paths` mapping pulls
# `packages/**` into the program — hence `dist/apps/api/src/`. The same path is in the
# `start` script; keep the two in step. The worker runs from this image with
# `node apps/api/dist/apps/api/src/worker.js`.
CMD ["node", "apps/api/dist/apps/api/src/main.js"]
