# Akechi Lms web — Next.js 15 standalone output.

FROM node:20-alpine AS base
RUN corepack enable && apk add --no-cache libc6-compat
WORKDIR /app

# Same rule as the API image: every workspace manifest the web app resolves
# (`@akechi/authz`, `@akechi/contracts`, `@akechi/sdk`, `@akechi/ui`) is copied before
# install, and a stale lockfile fails the build rather than being re-resolved.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/authz/package.json ./packages/authz/
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/sdk/package.json ./packages/sdk/
COPY packages/ui/package.json ./packages/ui/
RUN pnpm install --frozen-lockfile

FROM deps AS development
COPY . .
EXPOSE 3000
CMD ["pnpm", "--filter", "@akechi/web", "dev"]

FROM deps AS build
COPY . .
# The only place that asks for `output: 'standalone'`. Everywhere else — a developer's
# `pnpm build`, CI, Vercel — skips tracing 121 MB of node_modules nobody reads, and skips the
# Windows path-length failure that broke the Turborepo cache on every run. Drop this line and the
# COPY in the production stage fails immediately, which is the intended way to find out.
ENV NEXT_STANDALONE=1
RUN pnpm --filter @akechi/web build

FROM base AS production
ENV NODE_ENV=production
RUN addgroup -S akechi && adduser -S akechi -G akechi
COPY --from=build --chown=akechi:akechi /app/apps/web/.next/standalone ./
COPY --from=build --chown=akechi:akechi /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=akechi:akechi /app/apps/web/public ./apps/web/public
USER akechi
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
