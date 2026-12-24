# Akechi Lms

A multi-tenant, AI-first enterprise Learning Management System. One NestJS backend,
one PostgreSQL database, one Next.js frontend with role-based dashboards.

**Status: all five roadmap phases are built (P0–P5, epics E0–E28).** 31 backend modules,
78 frontend routes, 272 permission keys of which 264 are enforced on a route, 59 Prisma
migrations, row-level security forced on 114 tenant-owned tables, Redis-backed rate limiting
on every route class.
[`docs/12-PROGRESS-TRACKER.md`](docs/12-PROGRESS-TRACKER.md) is the live per-task record and
is authoritative over this file. It is honest about what is *thin* as well as what is done —
read it before promising a feature to anyone.

Deploying it: [`DEPLOYMENT.md`](DEPLOYMENT.md) (step by step) and
[`docs/16-PRODUCTION-SETUP.md`](docs/16-PRODUCTION-SETUP.md) (accounts, credentials, and
where each one is configured).

---

## Start here

| You are… | Read |
|---|---|
| Anyone joining the project | [`MEMORY.md`](MEMORY.md) → [`docs/00-MASTER.md`](docs/00-MASTER.md) |
| An AI agent working in this repo | [`CLAUDE.md`](CLAUDE.md) |
| About to write code | [`docs/11-IMPLEMENTATION-APPROACH.md`](docs/11-IMPLEMENTATION-APPROACH.md) |
| Shipping it to a server | [`DEPLOYMENT.md`](DEPLOYMENT.md) |

## Run it locally

```bash
cp .env.example .env
pnpm install
docker compose up -d postgres redis minio meilisearch mailpit

pnpm db:migrate  # apply the 59 committed migrations
pnpm db:rls      # force row-level security on every tenant-owned table
pnpm db:seed     # permission catalog, role templates, demo institute
pnpm dev         # api on :4000, web on :3000
```

Seeded demo accounts (development only, all with password `Akechi!2026`):
`rajesh@sunrise.local` (institute admin) · `meera@sunrise.local` (academic head) ·
`arjun@sunrise.local` (teacher) · `sana@sunrise.local` (student) ·
`vikram@sunrise.local` (parent) · `divya@akechi.local` (super admin).
Sign in at http://localhost:3000/login — the role decides the dashboard.

- Web: http://localhost:3000
- API: http://localhost:4000 · health: `/health`, readiness: `/health/ready`
- Mailpit (all outbound email): http://localhost:8025
- MinIO console: http://localhost:9001 · Meilisearch: http://localhost:7700

> Email only leaves the API if the worker is running: `pnpm --filter @akechi/api worker:dev`.
> Without it, invitations and password resets sit in the outbox table, sent by nobody.

> On Windows, `localhost` can resolve to IPv6 `::1` while the Postgres container is bound to
> IPv4 only, which surfaces as "Can't reach database server". Use `127.0.0.1` in
> `DATABASE_URL`/`DIRECT_DATABASE_URL` if you hit it.

Or boot the entire stack in containers — this path must always work, with no cloud
account, and CI proves it on every push to `main`:

```bash
docker compose up
```

## Layout

```
apps/api            NestJS modular monolith — the only backend (31 modules)
apps/web            Next.js 15 — the only frontend, every role, BFF session
packages/authz      Permission catalog, matcher, scopes — shared by API and web
packages/contracts  Zod schemas and DTO types shared by API, SDK and forms
packages/sdk        Typed API client used by the web BFF
packages/ui         Design tokens and shared primitives
docs/               Specifications (00–16) + ADRs. Updated in the same PR as the code.
infrastructure/     Dockerfiles and the Postgres init script
```

## The rules that matter most

1. **Deny by default.** Every route carries `@RequirePermission(...)` or an explicit
   `@Public()`. The global guard rejects anything else, and
   `pnpm --filter @akechi/api authz:route-coverage` fails the build on a miss.
2. **Tenant id comes from the auth context, never the request.** Four layers enforce
   it: Postgres RLS, the request-scoped tenant transaction, the service context, and CI
   tests that attempt cross-tenant reads and require a 404.
3. **Migrations only.** `prisma migrate`. `db push` is banned outside a scratch DB.
4. **No fabricated data.** Unbuilt surfaces say so plainly.
5. **Accessibility is CI.** WCAG 2.2 AA; keyboard paths for everything.

Full working agreements: [`CLAUDE.md`](CLAUDE.md). Definition of Done:
[`docs/11-IMPLEMENTATION-APPROACH.md`](docs/11-IMPLEMENTATION-APPROACH.md) §3.

## Design

| Artifact | Where |
|---|---|
| Personas, journey maps, 4 product flows | [FigJam board](https://www.figma.com/board/0VDiccP1qHTfsO3tP23tsl) |
| Foundations, wireframes, clickable prototype | [Figma file](https://www.figma.com/design/Ek9ScM8WC2M41mH5HqKbjo) |

Design tokens exist in both places and must stay in sync: the Figma `Color`/`Scale`
variable collections and `packages/ui/src/styles/tokens.css`.

## Commands

```bash
pnpm dev                      # api + web
pnpm build                    # both apps; the API build also resolves workspace aliases in dist
pnpm lint && pnpm typecheck
pnpm test                     # 1,338 unit tests across the 6 workspace projects
pnpm --filter @akechi/api test:integration   # 54 suites against a real Postgres with RLS on
pnpm test:e2e                 # 52 Playwright spec files (incl. axe scans)
pnpm authz:check              # route coverage + permission catalog gates
pnpm db:migrate               # prisma migrate dev
pnpm db:seed
pnpm db:rls / db:rls:check    # apply / verify row-level security
pnpm --filter @akechi/api db:drift   # schema vs migrations
pnpm --filter @akechi/api worker:dev # outbox, digests, retention, reports, exports, risk
```
