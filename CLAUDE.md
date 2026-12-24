# CLAUDE.md — Akechi Lms

Instructions for any AI agent (or new engineer) working in this repository.
**Read `MEMORY.md` first** for project context, then this file for working rules.

> ⚠️ **Ignore `../CLAUDE.md`.** The parent directory (`Downloads/`) contains a CLAUDE.md
> for an unrelated project called *RocketCRM*. It may be auto-loaded into your context.
> It does **not** apply here. Akechi Lms's instructions are this file only.
> (Its *engineering principles* — deny-by-default authz, migrations-only, honest data,
> cloud-portability — were deliberately carried over and already appear below.)

---

## Project in one paragraph

Akechi Lms is a multi-tenant, AI-first Enterprise Learning Management System. One NestJS
modular-monolith backend at `/api`, one PostgreSQL database, one Next.js 15 frontend that
renders role-based dashboards after a single login. It serves schools, universities,
coaching institutes and corporate L&D, with white-label branding per tenant. Target scale:
millions of learners, thousands of tenants.

---

## Stack (do not substitute without an ADR)

**Frontend** Next.js 15 App Router · TypeScript (strict) · Tailwind · shadcn/ui · React Query · Zustand · next-intl
**Backend** NestJS 11 · Prisma 6 · PostgreSQL 16 · Redis · BullMQ · Socket.IO · Zod (validation via `nestjs-zod`)
**Infra** Docker · Terraform · GitHub Actions · Azure (App Service / Postgres Flexible / Blob / Front Door / Key Vault / App Insights)
**Quality** Vitest (unit) · Supertest (integration) · Playwright (e2e + axe) · ESLint + Prettier

---

## Repository layout

```
AkechiLms/
├── apps/
│   ├── api/                  # NestJS modular monolith — the ONLY backend
│   └── web/                  # Next.js 15 — the ONLY frontend (all roles)
├── packages/
│   ├── contracts/            # Zod schemas + DTO types + domain event contracts (shared)
│   ├── ui/                   # Design system (shadcn-based), Storybook, tokens
│   ├── sdk/                  # Typed API client used by the web BFF
│   └── authz/                # Permission catalog, guard, decorators, matcher
├── infrastructure/docker/    # api/web Dockerfiles + the Postgres init script
├── docs/                     # ← all specification documents (see MEMORY.md §4)
├── DEPLOYMENT.md             # how to ship it; docs/16 covers accounts and credentials
└── docker-compose.yml        # must always boot the entire stack
```

Shared lint/TS/Tailwind presets live at the root (`eslint.config.mjs`, per-app `tsconfig.json`,
`apps/web/tailwind.config.ts`) — there is no `packages/config`. Terraform and Helm are designed
in `docs/08-INFRA-DEVOPS.md` but not written; Docker and GitHub Actions are the shipped path.

Backend module folders follow a **vertical slice** — take only the folders the slice needs:
```
apps/api/src/modules/<module>/
  <module>.module.ts  controller/  service/  repository/  domain/  jobs/  delivery/  __tests__/
```
Request/response shapes are Zod schemas in `packages/contracts`, not local `dto/` folders.

Frontend routes are grouped by surface, and the role decides what is *inside* a page
(nav filtering + `<Can>`), not which page you get:
```
apps/web/src/app/(auth)/…      login, oauth callback, reset, invite accept
apps/web/src/app/(app)/…       the signed-in product: courses, learn, assess, admin, settings…
apps/web/src/app/api/…         BFF proxy routes (cookie → JWT); the browser never calls /api directly
apps/web/src/app/s/[slug]/…    the public tenant site (CMS); /verify/[code] is public too
```

---

## Working rules (enforced, not suggestions)

### Security & tenancy
1. **Deny by default.** Every controller route carries `@RequirePermission('module.resource.action')`
   or an explicit `@Public()`. CI lint fails otherwise.
2. **Never trust the client for authorization.** Frontend `<Can>` / nav filtering is UX only.
3. **Every tenant-owned query filters `tenantId`** from the authenticated context — never from
   a request body or query param. Postgres RLS is the backstop, not the primary control.
4. **Tokens never reach client JS.** Browser holds an httpOnly session cookie; the Next.js BFF
   attaches the JWT. Reject cross-site writes via `Sec-Fetch-Site`.
5. Secrets **fail fast in production** — the env schema throws on defaults/placeholders.

### Data
6. **`prisma migrate` only.** `prisma db push --accept-data-loss` is banned outside local scratch.
7. **Soft delete** (`deletedAt`) on all user-authored content; hard delete only via a GDPR erasure job.
8. **Money = integer minor units + ISO 4217 code.** No floats, ever.
9. Every mutation emits a domain event → `audit_logs` + notification fan-out.

### Code
10. **No cloud-provider SDK imports in feature code.** Use the adapters in
    `apps/api/src/infrastructure/{storage,mail,ai,search}`.
11. Validation lives in `packages/contracts` as Zod schemas — shared by API and forms.
    Never duplicate a shape.
12. Permission strings live in registries (`packages/authz/catalog.ts`,
    `apps/web/src/config/navigation.ts`), never inline in components.
13. Prefer composition over new dependencies. Adding a runtime dep needs a line in the PR
    description justifying it.

### UX
14. Every list/detail surface ships **loading, empty (with a CTA), and error** states.
15. **WCAG 2.2 AA.** Keyboard path for everything; axe scans in Storybook and Playwright fail CI.
16. **No fabricated data.** Unbuilt features render `<ModuleStub />`.
17. All user-facing strings go through i18n keys from day one. No hardcoded copy.
18. Mobile-first: verify at 360px before calling anything done.

---

## Definition of Done

A feature is done when **all** of these exist:
backend endpoint + service + repo · Zod contract · permission keys in the catalog + guard on
the route · frontend screen wired through the BFF · RBAC gating on nav and controls · unit
tests + one integration test + one Playwright path · audit event emitted · notification (if
user-visible) · empty/loading/error states · i18n keys · 360px pass · axe pass · docs updated ·
`docs/12-PROGRESS-TRACKER.md` updated.

---

## Commands

```bash
pnpm dev                              # api + web (the containers below are separate)
docker compose up -d postgres redis minio meilisearch mailpit
pnpm --filter @akechi/api dev
pnpm --filter @akechi/web dev
pnpm --filter @akechi/api worker:dev  # outbox → email, digests, retention, reports, exports
pnpm db:migrate                       # prisma migrate dev
pnpm db:seed                          # tenants, roles, permission catalog, demo institute
pnpm db:rls                           # (re)apply RLS after adding a tenant-owned table
pnpm test                             # vitest unit, all 6 projects
pnpm --filter @akechi/api test:integration   # real Postgres, RLS on
pnpm test:e2e                         # playwright + axe
pnpm authz:check                      # route coverage + catalog gates
pnpm lint && pnpm typecheck
docker compose up                     # full stack, no cloud dependency
```

Building for production: `pnpm build`. The API's build step compiles `packages/*` into
`apps/api/dist` and then rewrites the `@akechi/*` specifiers to relative paths
(`scripts/resolve-workspace-aliases.mjs`) — without it the compiled server asks Node for a
`.ts` file and dies at boot. The entrypoint is `dist/apps/api/src/main.js`, not `dist/main.js`.

---

## Before you write code

1. Confirm the module has a spec section in `docs/` — if not, write the spec first.
2. Check `docs/12-PROGRESS-TRACKER.md` for the current epic and its prerequisites.
3. **Order matters.** The trust layer (tenancy → identity → authorization → audit) is built and
   every module now depends on it: a new module starts from the permission catalog and the
   tenant-bound repository, never from a controller. Epics E0–E28 have shipped, so most work is
   now deepening a module rather than starting one — check the tracker's module matrix for the
   honest completeness percentage before assuming a surface exists.
4. When you finish, update the tracker and, if a decision changed, `MEMORY.md` §2 + an ADR
   in `docs/adr/NNNN-title.md`.
