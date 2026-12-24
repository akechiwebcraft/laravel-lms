# 0006 — Bind the tenant with a request-scoped transaction

- **Status:** Accepted
- **Date:** 2026-07-22
- **Supersedes part of:** [0002 — Shared-schema multi-tenancy](0002-shared-schema-multi-tenancy.md)

## Context

ADR 0002 chose shared-schema multi-tenancy with Postgres row-level security as the
enforcement boundary, driven by `SET LOCAL app.tenant_id`. It did not say *where* that
binding happens, and the first implementation got it wrong in three compounding ways.

Running the isolation tests for the first time exposed all three:

1. **The application connected as the schema owner.** `postgres-init.sql` deliberately
   created a low-privilege `akechi_app` role and documented why — but `DATABASE_URL`
   pointed at `akechi`, which is a superuser. A superuser ignores every policy, `FORCE`
   included. Every policy was present, correct, and completely inert.

2. **Nothing ever set `app.tenant_id`.** A `withTenant` helper existed and was called
   from nowhere; the request interceptor only populated an AsyncLocalStorage entry that
   no query consulted. Repositories used the pooled client directly.

3. **`current_setting('app.tenant_id', true)` does not reliably return NULL.** It does
   on a connection that has never bound the variable. After any transaction has done
   `SET LOCAL`, the GUC reverts at commit to its *reset value*, which for a custom GUC
   is the empty string — and `''::uuid` raises `22P02`. So an unbound query fails with
   a 500 rather than returning zero rows, and only on recycled pool connections.

Each defect masked the others: (1) meant nothing failed, so (2) was invisible, and (3)
could not surface at all.

## Decision

**The tenant is bound by a request-scoped transaction, and repositories reach that
transaction through `PrismaService.client()`.**

- `runInTenant()` opens a transaction, issues `SET LOCAL app.tenant_id`, and stores the
  transaction client in AsyncLocalStorage. It is re-entrant, and throws rather than
  switching tenant inside an open transaction.
- `TenantContextInterceptor` wraps every authenticated request in it.
- Work that runs before the binding exists — grant resolution in the auth guard — opens
  its own bound transaction explicitly via `withTenant()`.
- `DATABASE_URL` is `akechi_app` (no superuser, no BYPASSRLS). `DIRECT_DATABASE_URL` is
  the owner and is used only by `prisma migrate`, the seed and `prisma/rls.ts`. The env
  schema refuses to boot in production if the two are equal.
- Policies use `nullif(current_setting('app.tenant_id', true), '')::uuid`.

### The identity plane is exempt, deliberately

`sessions`, `permission_versions` and `user_tenant_memberships` carry a `tenant_id` but
are exempt from the policy, because they are read *in order to determine* the tenant.
Refreshing a token means looking a session up by id to discover which tenant it belongs
to; a policy requiring the tenant first makes that unresolvable. They are safe because
every access is keyed by an unguessable id or by the authenticated user id, never by a
caller-supplied predicate. `prisma/rls.ts` records this reasoning at the exemption list,
and adding to that list is a security decision.

## Consequences

**Good.** Isolation is enforced by the database rather than by developer discipline, and
`test/tenant-isolation.int-spec.ts` proves it against a real Postgres — including that
the runtime role is not a superuser, which is the assertion that would have caught the
original defect. A request is now atomic: a handler that throws half way through rolls
back. Repositories no longer need to thread a tenant id through every call.

**Bad.** A request holds a database connection for its whole duration. This makes the
existing rule — slow work goes on a BullMQ job, never inline — load-bearing rather than
advisory, and `REQUEST_TX_TIMEOUT_MS` (10s) enforces it. Streaming responses and SSE
cannot use the request-scoped binding and will need their own short bound units of work
when they arrive.

**Removed.** The `tenantGuardExtension` client extension, which threw when a tenant-owned
model was queried without an explicit `tenantId` predicate. It was never wired into
anything, and its premise is now wrong: inside a bound transaction, omitting `tenantId`
is correct, because the policy scopes the query.

## Alternatives considered

**A Prisma client extension that wraps each operation in a bound transaction.** Not
implementable: an extension's `query(args)` executes on the original client, so the
`SET LOCAL` would land on a different connection than the query it is meant to scope.

**Connection-per-tenant pools.** Correct, and how some systems do it, but at the target
of thousands of tenants the pool count is untenable.

**Trusting the application to filter by `tenantId` everywhere.** This is what the
codebase was already doing in effect. One missing `where` clause is a cross-tenant
breach, and no test suite reliably catches the absence of a predicate.
