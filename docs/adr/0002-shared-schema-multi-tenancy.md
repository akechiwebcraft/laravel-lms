# 0002 — Shared-schema multi-tenancy with Postgres RLS

**Status:** Accepted · 2026-07-22

## Context

Every row in the system belongs to exactly one institute. A cross-tenant leak — one
school seeing another's students, marks or fees — is the single failure that ends the
business. Whatever we choose has to be cheap enough to operate at thousands of tenants
and strong enough that a routine mistake in a `where` clause does not leak data.

## Options considered

**A. Database per tenant.** The strongest isolation and the easiest story in a security
questionnaire. It is also thousands of migration targets, thousands of connection pools,
and an onboarding flow that provisions a database — which turns "sign up" into an
operations event. Realistically unmanageable past a few hundred tenants without a team
dedicated to it.

**B. Schema per tenant.** Cheaper than (A) but the same shape of problem: Postgres slows
down noticeably in the tens of thousands of schemas, migrations still fan out, and
connection pooling gets complicated. It defers the cliff rather than removing it.

**C. Shared schema with `tenant_id` on every row, enforced only in application code.**
One migration, one pool, trivial onboarding — and one forgotten `where tenant_id = ?`
away from a breach. Every ORM-based leak incident in this category looks the same: a new
query, an experienced developer, one missing predicate.

**D. Shared schema with `tenant_id` enforced by Postgres Row-Level Security.** As cheap
as (C) to operate, but the database itself refuses to return another tenant's rows
regardless of what the application asks for.

## Decision

**Option D.** Shared database, shared schema, `tenant_id UUID NOT NULL` on every
tenant-owned table, with RLS policies bound per transaction:

```sql
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <t> FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON <t>
  USING      (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
```

Four independent layers must all fail for a leak to happen:

1. **RLS** — the database boundary, above.
2. **Prisma client extension** — throws in development when a tenant-owned model is
   queried without a tenant predicate, so the mistake is caught at the keyboard.
3. **`TenantContext`** — the tenant id comes from the verified token, never from a
   request body, query parameter or header.
4. **CI negative tests** — cross-tenant reads must return 404, and a raw query run
   without `SET LOCAL` must return zero rows, proving RLS rather than the ORM is doing
   the work.

Three details do the heavy lifting, and each is a trap if missed:

- **`FORCE` as well as `ENABLE`.** Without `FORCE` the table owner bypasses every
  policy, and in development the application connects as the owner — so tests pass and
  production leaks. `postgres-init.sql` also separates `akechi_migrator` (owns the
  schema) from `akechi_app` (runs the app, subject to RLS).
- **`SET LOCAL`, not `SET`.** `SET LOCAL` is transaction-scoped and therefore safe
  behind PgBouncer in transaction-pooling mode. A session-level `SET` would leak one
  tenant's id into the next request that reuses the connection — a bug that appears only
  under load, which is the worst kind.
- **`current_setting(..., true)`.** The `true` makes it return NULL instead of raising
  when the variable is unset, so a query that forgets the binding returns *zero* rows
  rather than *every* row. Fail closed.

Policies are not hand-written per migration. `prisma/rls.ts` derives them from
`information_schema` for every table with a `tenant_id` column, and `db:rls:check` fails
CI when one is missing — a new table cannot be forgotten.

## Consequences

**Accepted:** a per-query cost from policy evaluation (negligible with `tenant_id` as
the leading column of every composite index); noisy-neighbour risk, managed with
per-tenant rate limits and queue concurrency caps; a security questionnaire answer that
requires explaining RLS rather than pointing at separate databases.

**Escape hatch, designed now and built in Phase 5:** a tenant with a residency
requirement or genuinely outsized volume moves to a dedicated database. Same code path,
different connection string resolved from a tenant→shard map. Because the tenant id is
already threaded through every query, this is a routing change rather than a rewrite.

**Non-negotiable:** `GLOBAL_TABLES` in `prisma.service.ts` and `prisma/rls.ts` lists the
tables that legitimately have no tenant. **Adding a table to that list is a security
decision and must be reviewed as one.**
