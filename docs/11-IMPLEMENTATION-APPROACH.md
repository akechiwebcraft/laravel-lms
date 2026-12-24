# 11 — Implementation Approach

Akechi Lms · v1.0 · 2026-07-22
**How we actually build this.** Read this before writing the first line of any module.

---

## 1. Build order and why it cannot change

```
E0 Foundation  →  E1 Tenancy  →  E3 Authorization  →  E2 Identity  →  E4 Audit  →  E5 Shell
                                        ↓
                       everything else, in any order the roadmap allows
```

Authorization and tenancy are **cross-cutting**. Every table needs `tenant_id`; every route
needs a permission decorator. Retrofitting either means touching every file written before it.
The cost curve is brutal: a guard added in week 4 costs 16 person-weeks; the same guard added
in week 30 costs those 16 weeks *plus* rewriting and re-testing 18 modules.

**Rule:** no feature module merges until `authz:route-coverage` is a passing CI gate.

---

## 2. The module recipe

Every one of the 23 modules is built the same way. Repetition here is a feature — it makes
module #18 cheap and reviewable.

### Step 0 — Spec check (½ day)
Confirm the module's FRs in `02-SRS.md`, permission keys in `06-RBAC.md` §4, tables in
`04-DATABASE.md`, and endpoints in `05-API.md`. **If any are missing, write them first.**
Code that precedes its spec produces documentation that lies.

### Step 1 — Contracts (½ day)
```ts
// packages/contracts/src/course/course.schema.ts
export const createCourseSchema = z.object({
  title: z.string().min(3).max(200),
  categoryId: z.string().uuid().optional(),
  level: z.enum(['BEGINNER','INTERMEDIATE','ADVANCED']),
  price: moneySchema.default({ amountMinor: 0, currency: 'INR' }),
});
export type CreateCourseDto = z.infer<typeof createCourseSchema>;

// packages/contracts/src/course/course.events.ts
export const coursePublishedEvent = z.object({
  courseId: z.string().uuid(), version: z.number().int(), publishedBy: z.string().uuid(),
});
```
One schema powers API validation, the OpenAPI document, the SDK types, and the React form
resolver. Duplication of a shape anywhere is a review blocker.

### Step 2 — Permission keys (½ day)
Add keys to `packages/authz/catalog.ts` with a human description (it renders in the role
editor). Add them to the relevant system role templates in the seed. CI fails on keys used but
not catalogued, and warns on catalogued but unused.

### Step 3 — Schema + migration (1 day)
Add models to `prisma/schema/<domain>.prisma` following `04-DATABASE.md` §1 conventions.
`pnpm db:migrate` generates the migration; **commit it**. Add the RLS policy in the same
migration. Add indexes for the exact queries the module's list screens will run — write the
query first, then the index.

### Step 4 — Repository (1 day)
The only layer that imports Prisma. Every method takes a `TenantContext`. Every query applies
the scope predicate. Cursor pagination by default.

### Step 5 — Domain service (2–4 days)
Pure business logic. **No Prisma import, no HTTP concepts.** State machines are explicit
(`canTransition(from, to, actor)`), not scattered `if` statements. Emits domain events. This is
where the unit tests concentrate.

### Step 6 — Controller (1 day)
Thin. Validate → delegate → shape. Every route carries `@RequirePermission` or `@Public()` and
an OpenAPI operation with an example. Idempotency on side-effecting POSTs.

### Step 7 — Jobs & events (1 day)
Queue processors for anything slow. Event handlers for audit and notification fan-out. Every
job is idempotent, retryable, and reports progress to the job console.

### Step 8 — Frontend feature (3–5 days)
```
features/<module>/
  api.ts        # React Query hooks over the SDK
  schemas.ts    # re-exported from @akechi/contracts — never redefined
  components/   # feature-specific composites
  hooks/
```
List screen (DataTable with server sort/filter/paginate, saved views, bulk actions) · detail
screen · create/edit form · empty/loading/error states with CTAs · permission gating from
`config/navigation.ts` and `config/actions.ts` · i18n keys · 360px pass.

### Step 9 — Tests (2 days, written alongside not after)
Unit for domain logic · integration for every endpoint including 403/404 cases · the generated
authorization and tenancy suites · one Playwright path for the primary journey · axe on new routes.

### Step 10 — Done (½ day)
Update `docs/12-PROGRESS-TRACKER.md`, the OpenAPI snapshot, and any doc whose claims changed.
Demo against the SRS acceptance criteria.

**Typical module: 12–18 person-days.** Assessment, media and finance are 3–4× that; they are
budgeted accordingly in `10-ROADMAP.md` §4.

---

## 3. Definition of Done

A change is done only when **every** box is true. Reviewers reject on any missing item.

- [ ] Backend: endpoint + service + repository, with the state machine explicit
- [ ] Zod contract in `packages/contracts`, no duplicated shapes
- [ ] Permission key catalogued, decorator on the route, added to role templates
- [ ] Prisma migration committed, RLS policy present, indexes justified by a real query
- [ ] Tenant scoping applied and proven by a cross-tenant negative test
- [ ] Frontend screen wired through the BFF, gated by config-driven permissions
- [ ] Loading, empty (with CTA), and error (with retry + request id) states
- [ ] i18n keys for every string; no hardcoded copy
- [ ] Mobile pass at 360px; touch targets ≥ 44px
- [ ] Keyboard path complete; axe clean
- [ ] Audit event emitted; notification if user-visible
- [ ] Unit + integration tests; Playwright path for a P0 requirement
- [ ] OpenAPI regenerated; docs updated; tracker updated

---

## 4. Coding standards

**TypeScript** strict, `noUncheckedIndexedAccess`, no `any` (`unknown` + narrowing), no
non-null assertions outside tests. Types are derived from Zod, never hand-maintained in parallel.

**NestJS** constructor injection only · one public class per file · no logic in controllers ·
transactions at the service boundary, never in repositories · custom exceptions map to
problem+json in one filter · no `process.env` outside `config/`.

**React** server components by default, `'use client'` only where interaction demands it ·
no `useEffect` for data fetching (React Query or RSC) · forms via `react-hook-form` + zod
resolver · no prop drilling past two levels (context or composition) · every list is virtualized
past 100 rows.

**Naming** files kebab-case · classes PascalCase · functions camelCase · constants
SCREAMING_SNAKE · booleans read as predicates (`isPublished`, `canApprove`, `hasQuota`).

**Comments** explain *why*, never *what*. A comment restating the code is deleted in review.

**Errors** never swallowed; never `catch (e) {}`. Either handle it, or let it propagate to the
filter with context attached.

**Feature flags** wrap anything shipping incomplete. A flagged feature is invisible, not broken.

---

## 5. Git & review

Trunk-based: short-lived branches off `main`, merged by squash within 2 days.
Branches: `feat/<epic>-<slug>`, `fix/<slug>`, `chore/<slug>`.
Conventional commits (`feat(course): add version diff endpoint`) drive the changelog.

**PR rules:** under 400 changed lines where humanly possible · description states what, why,
and how it was verified · screenshots or a clip for UI changes (light and dark) · a new runtime
dependency requires an explicit justification line · reviewed within 4 working hours.

**Reviewers check, in order:** ① Is authorization correct? ② Is tenant scoping correct?
③ Is the state machine sound? ④ Are the honest states present? ⑤ Is it tested? ⑥ Is it simple?
Style is the linter's job, not the reviewer's.

---

## 6. Migration discipline

Expand → backfill → contract, always across **separate releases**:
1. Release N: add the new nullable column/table; write to both; read from the old.
2. Backfill job; verify counts.
3. Release N+1: read from the new.
4. Release N+2: drop the old.

No destructive change ships in the same release as the code that stopped using the column.
Every migration is tested forward *and* rolled back on a staging clone before production.
`prisma migrate diff` runs in CI to catch drift. `db push` is banned outside a local scratch DB.

---

## 7. Handling the hard parts

**Media pipeline.** Build the adapter and the state machine before the encoder. Start with a
single FFmpeg worker producing an HLS ladder; the queue and status model are what matter. Never
block a request on encoding; the UI shows real per-stage status. Every stage is independently
retryable.

**Exam runtime.** The server is the only authority on time and correctness. Answers are never
scored client-side; correct answers never leave the server before release. The paper is
snapshotted per attempt so editing a question mid-exam cannot corrupt an attempt. Autosave is
idempotent by `(attemptId, questionId, revision)`. Load-test before every release that touches it.

**Money.** Integer minor units, explicit currency, idempotency keys on every mutation, webhooks
deduped by `(provider, event_id)`, refunds as credit notes. Totals are asserted to reconcile in
tests. Never trust an amount from the client — recompute server-side from the fee plan.

**AI.** Prompts are versioned files in a registry, not inline strings, so output changes are
reviewable. Every generation is persisted with its input hash for caching and provenance.
Budget is checked *before* the call. Output is always a draft. User content entering a prompt is
data, never instruction. If the provider is down, the feature hides — learning never blocks.

**Multi-tenancy.** `tenantId` comes from the auth context only. The Prisma extension throws in
development if a tenant-owned model is queried without a tenant predicate, so the mistake is
caught at the keyboard rather than in production.

---

## 8. Documentation as a deliverable

- `docs/` is updated in the same PR as the code it describes. Doc drift is a bug.
- ADRs (`docs/adr/NNNN-title.md`) for any decision that would surprise a new engineer:
  context, options considered, decision, consequences. Never deleted — superseded.
- OpenAPI is generated, never written.
- Runbooks are written **before** the phase that needs them (`docs/runbooks/`).
- `MEMORY.md` §2 is updated whenever a locked decision changes.

---

## 9. Ways of working

**Vertical slices, not layers.** Ship "a teacher can create a draft course" end to end before
"all course endpoints". A half-built vertical slice is demoable; a complete backend with no UI
is not.

**Demo weekly** against SRS acceptance criteria, with real data in the demo tenant.

**Fix forward, but keep rollback real.** Every release must be revertible in one command; we
prefer forward fixes but never rely on them.

**No half-features in production.** Behind a flag, or not merged. A visible broken feature costs
more trust than a missing one.

**Honest reporting.** If a sprint misses, the tracker says so with the reason. Estimates are
revised from actuals after S3 and again at week 28.

---

## 10. First two weeks, concretely

| Day | Task |
|---|---|
| 1 | `pnpm` workspace, Nx/Turborepo, TS configs, ESLint/Prettier presets, commit hooks |
| 2 | `apps/api` NestJS skeleton: config schema (fails fast), health, correlation, envelope, problem+json |
| 3 | `apps/web` Next 15 skeleton: App Router, Tailwind, shadcn init, theme provider, BFF session route |
| 4 | Docker compose: postgres, redis, meilisearch, minio, mailpit, api, web, worker |
| 5 | Prisma init, first migration (`tenants`, `users`), RLS helper, seed script |
| 6 | CI: lint, typecheck, unit, integration with Testcontainers, build, Trivy, gitleaks |
| 7 | `packages/authz` skeleton: catalog, matcher (+ tests), guard, decorators, route-coverage check |
| 8 | `packages/contracts` + `packages/sdk` generation pipeline |
| 9 | Design tokens, 15 primitives, Storybook + axe, light/dark |
| 10 | Terraform dev environment; deploy the skeleton to Azure and to compose; both green |
| 11–12 | ADRs 1–10 written and reviewed; docs cross-checked against reality |
| 13–14 | S1 demo; velocity baseline; S2 planning |

**Exit test for week 2:** a new engineer clones the repo, runs `docker compose up`, sees a
working login against a seeded tenant, adds a trivial permissioned endpoint, and every CI gate
passes — in under two hours.
