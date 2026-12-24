# 0019 — Porting the backend to Laravel 12 on MariaDB (XAMPP), phase by phase

**Status:** Accepted · 2026-12-17 · Phases 1, 2, 2b, 3, 4a and 4b shipped

## Context

The product owner wants the backend in **Laravel** with **MySQL**, run from the **XAMPP** install
on their machine (`G:\xampp`), and the web UI left exactly as it is. The NestJS API is large:
31 modules, 499 routes, about 39,000 lines and 135 tables. It cannot move in one step.

## Decision

1. **A new app, `apps/api-laravel`, takes over the API contract rather than redesigning it.**
   Same paths (`/v1/...`, `/health`), the same `{ data, meta: { requestId } }` envelope, the same
   problem+json errors (`detail`, `code`, `errors[{field,message}]`) and the same JWT claims
   (`sub`, `tid`, `sid`, `pv`). `apps/web` needs **no code change**: its `API_URL` still points at
   `http://localhost:4000`, which Apache now serves from Laravel.
2. **Database: MariaDB 10.11** (the MySQL that XAMPP ships), database `akechi_lms`, `utf8mb4`.
   Tables keep the Prisma names and columns. Postgres enums become strings with `CHECK`
   constraints; UUIDs stay UUIDs; JSONB becomes JSON.
3. **Data is copied, not re-seeded.** `php artisan akechi:import-postgres` copies the rows with
   their ids and Argon2id password hashes, so people sign in with their current password and
   the audit hash chain written by NestJS still verifies. New audit rows extend that chain; the
   hash is a byte-for-byte port of `stableStringify`, and a test pins it to a NestJS reference.
4. **Phased.** A path that is not ported answers **501 `NOT_IMPLEMENTED`**, not fake data and
   not a misleading 404.
   - Phase 1: auth, tenants, users, roles and permissions (read), and the audit log.
   - Phase 2: courses, learning, assignments and assessments. Shipped 2026-12-17 without
     batches, timetable, invites, notes, Q&A and analytics. Assessments followed the same day as
     phase 2b (all 42 routes).
   - Phase 3: grades, finance, HR, CRM and placement. Shipped 2026-12-17 (112 routes) without
     webhooks, the leave approval chain engine and custom-field validation.
   - Phase 4 is split in three, smallest dependency first:
     - 4a (shipped 2026-12-21, 57 routes): notifications with queued email, institute settings /
       branding / domains / branches / usage, people administration (invite, import, suspend,
       remove, view-as, sessions), role and permission administration (roles, assignments,
       overrides, delegations, review), invitations, password change / forgot / reset, locale.
       Applicant conversion now invites instead of answering 501.
     - 4b (shipped 2026-12-21, 58 routes): live classes and attendance, batches and timetable,
       invite codes, notes, Q&A, certificates. The minimum-attendance gate on starting an
       assessment attempt, left out of phase 2b, is now wired.
     - 4c-1 (shipped 2026-12-21, 39 routes): course duplicate / diff / restore and analytics,
       captions and chapters, dashboard and report builder, saved views, exports, family, search.
     - 4c-2 (shipped 2026-12-23, 88 routes): CMS and the public site, platform admin (feature
       flags, API keys, webhooks with a signed relay, custom fields, jobs, status), compliance
       (retention, legal holds, data-subject requests, evidence), audit export and restore,
       MFA (TOTP + recovery codes) and OAuth (Google / Microsoft / GitHub), workflow rules with
       the HR leave approval chain, learner risk and the learning path, mock interviews, the
       course marketplace and AI drafting. With it every NestJS `/v1` route has a Laravel twin.

   AI drafting calls the Anthropic Messages API through Laravel's HTTP client (no SDK, as
   `infrastructure/ai` in NestJS) and is off unless `AI_PROVIDER=anthropic` with a key and both
   models; off, it answers 503 rather than inventing a draft. Prompts are byte-for-byte the
   NestJS ones so a cached generation means the same thing in both backends.

## What we lose, and how it is covered

- **Permission changes apply on the next request.** Like NestJS, every role, assignment,
  override or delegation change bumps `permission_versions`; the Laravel `GrantsService`
  re-resolves grants on every request, so there is no cache to go stale. Role templates are a
  JSON snapshot of `packages/authz` (`resources/authz/role_templates.json`) that has to be
  regenerated when the catalogue changes.

- **Row-level security.** MariaDB has no RLS, so the database no longer backstops tenant
  isolation. Every query takes `tenant_id` from the verified token (`AuthContext`), never from
  the request. `AuthFlowTest::test_user_list_only_shows_the_callers_institute` guards the rule.
  It is now the *only* control, so a review of every new query is mandatory.
- **Deny by default** is kept. Every route is in the `public` group or the `authed` group with
  a `perm:` key, and `RouteGuardTest` fails on a route that is neither.
- **Not yet ported** in phase 1: two-step sign-in (an account with it on gets a clear 501
  instead of a skipped factor), OAuth, password reset mail and invitations. All of these
  landed by phase 4c-2.

## Consequences

- During the transition **only one backend can own port 4000**. Running NestJS again means
  stopping Apache's `:4000` vhost, and the two databases then drift apart.
- `CLAUDE.md`'s stack table still describes NestJS + Postgres. It must be rewritten when the
  last phase lands. Until then, this ADR is the exception it requires.
