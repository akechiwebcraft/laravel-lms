# Akechi Lms — Laravel API (`apps/api-laravel`)

Laravel 12 on PHP 8.4, with MariaDB 10.11 from XAMPP. It is replacing the NestJS API in
phases: see `docs/adr/0019-laravel-mariadb-backend-port.md`. The web app (`apps/web`) needs no
change. It calls `http://localhost:4000/v1/...`, and this API answers there.

## Run it locally

1. **Start XAMPP:** open `G:\xampp\xampp-control.exe` and start **Apache** and **MySQL**.
   - Apache serves this API on **port 4000**. The vhost is at the end of
     `G:\xampp\apache\conf\extra\httpd-vhosts.conf`.
2. **First time only**, in this folder:
   ```powershell
   composer install
   copy .env.example .env     # then set JWT_SECRET (see the comment in the file)
   php artisan key:generate
   php artisan migrate --seed
   php artisan config:cache
   ```
   `--seed` creates the permission catalog, role templates, plans and feature flags, and
   (outside production) the demo institute *Sunrise Academy* with one account per persona,
   all with the password `Akechi!2026`: `divya@akechi.local` (super admin),
   `rajesh@sunrise.local` (institute admin), `meera@sunrise.local` (academic head),
   `arjun@sunrise.local` (teacher), `sana@sunrise.local` (student), `vikram@sunrise.local`
   (parent of Sana). No courses or records are invented: add them through the app. Running the
   seed again is safe. With `APP_ENV=production` only the reference data is written.

   The catalog comes from `database/seeders/data/authz-catalog.json`, a snapshot of
   `packages/authz`. After changing that package, rewrite it from the repository root and
   seed again:
   ```powershell
   npx tsx apps/api-laravel/scripts/export-authz-catalog.ts
   ```

   Moving an existing NestJS install instead? Skip `--seed` and copy its data across with
   `php artisan akechi:import-postgres` (reads `PG_*` from `.env`).
3. Check it: http://localhost:4000/health → `{"data":{"status":"ok","db":"up"}}`.
4. Start the web app as before (`cd apps\web; pnpm dev`) and open http://localhost:3000.

Without Apache, `php artisan serve --port=4000` also works, but it handles one request at a
time, so dashboard pages are slower.

## Tests

```powershell
php artisan test
```

Unit tests need nothing. The feature tests use a separate MariaDB database, `akechi_lms_test`
(create it once in phpMyAdmin or with
`mysql -u root -e "CREATE DATABASE akechi_lms_test CHARACTER SET utf8mb4"`).

## What is ported (phases 1, 2, 2b and 3)

| Area | Endpoints |
|---|---|
| Health | `GET /health` |
| Sign-in | `POST /v1/auth/login`, `/select-tenant`, `/refresh`, `/switch-tenant`, `/logout`, `/logout-all` |
| Account | `GET /v1/auth/me`, `GET/DELETE /v1/auth/sessions`, `POST /v1/auth/change-password`, `PATCH /v1/auth/locale`; public `POST /v1/auth/forgot-password`, `/reset-password` (1-hour single-use link), `/invitations/lookup`, `/invitations/accept` |
| Sign-up | `GET /v1/auth/registerable-roles`, `POST /v1/auth/register`, `GET /v1/auth/oauth/providers` |
| Institute (phase 4a) | `GET/PATCH /v1/tenants/current`, settings, status (suspending or archiving signs everyone out), plan usage, branding, domains, branches |
| People | list, detail, student and teacher directories, CSV export, invite, CSV import, rename / suspend, remove, view-as (a 60-minute session whose token carries `imp`), sessions and sign-out |
| Invitations | `GET/POST /v1/invitations`, `DELETE /v1/invitations/{id}`; 7-day link, only its SHA-256 is stored, a seat is taken on acceptance |
| Notifications | in-app list (cursor), unread count with `waitFor` long-poll, mark read / all read, per-kind and per-channel preferences, digest, email delivery log and retry. Email copies queue in `notification_deliveries` and `php artisan akechi:deliver-notifications` (scheduled every minute) sends them with back-off |
| Roles | permissions, roles (create, from template, clone, edit, delete; system roles are read-only), assignments, per-person ALLOW / DENY overrides, delegations, access review. Every change bumps `permission_versions`; grants are re-read on each request, so a change applies to the very next call. Templates are a snapshot of `packages/authz` in `resources/authz/role_templates.json` |
| Audit | `GET /v1/audit-logs`, `/verify`, `/{type}/{id}/history` |
| Courses (phase 2) | `GET/POST /v1/courses`, `GET/PATCH/DELETE /v1/courses/{id}`, `POST /v1/courses/{id}/submit|approve|reject|publish|unpublish|archive|restore`, `GET /v1/courses/{id}/versions[/{n}]` |
| Categories | `GET/POST /v1/categories`, `GET/PATCH/DELETE /v1/categories/{id}` |
| Course outline | `GET /v1/courses/{id}/structure`, `POST …/structure/apply`, modules / units / lessons create, update, delete and reorder, `GET/PUT /v1/lessons/{id}/content` |
| Catalogue and enrolment | `GET /v1/catalog[/{id}]`, `POST /v1/catalog/{id}/enrol`, `GET/POST /v1/courses/{id}/enrollments[/bulk]`, `DELETE /v1/enrollments/{id}`, `GET /v1/me/enrollments` |
| Course player | `GET /v1/learn/courses/{id}`, `GET /v1/learn/lessons/{id}/content`, `PUT …/progress`, `POST /v1/learn/progress/sync` |
| Lesson media | upload / link / rename / delete / stream (HTTP Range) under `/v1/lessons/{id}/media` and `/v1/media/{id}`, learner playback, captions, chapters and resume position under `/v1/learn/…` |
| Assignments | authoring, publish / close, rubric, submissions, grading, learner list, text / link / file submission (16 routes, `routes/v1/assign.php`) |

| Assessments (phase 2b) | question banks and questions (9 types), papers with sections, linked or blueprint-drawn questions, targets, publish / close, attempts (start, autosave, submit, timers, integrity events), auto-marking, marking queue, manual marks, release, register, review, item analysis and regrade (42 routes, `routes/v1/assess.php`) |
| Gradebook (phase 3) | course grid, weighting scheme (adds to 100, drop-lowest), overrides, grade scales, learner grades (10 routes, `routes/v1/grade.php`) |
| Finance | fee plans, invoices (numbering, issue, void, payments, refunds as credit notes, coupon / scholarship / manual discounts split by largest remainder), tax rates, coupons, scholarships, collections report with ageing, learner invoices (25 routes, `routes/v1/finance.php`) |
| HR | staff records, leave types, balances, leave requests in half-days that skip holidays and non-working days, decisions, staff register, holidays, settings (24 routes under `/v1/hr`, `routes/v1/hr.php`) |
| Admissions CRM | pipelines and stages, enquiries with duplicate detection, merge, bulk actions, CSV import / export, activities, follow-ups, round-robin assignment rules, applications with documents and conversion to an enrolment, the public enquiry form `POST /v1/public/institutes/{slug}/enquiries` (5 a minute per institute and address) (32 routes, `routes/v1/crm.php`) |
| Batches (phase 4b) | batches with capacity, members, waitlist with promotion, transfers, weekly timetable, the learner's own timetable (13 routes, `routes/v1/live.php`) |
| Invite codes | 8-character codes from an unambiguous alphabet, use limit taken in one conditional update, expiry, revoke, redeem (`/v1/invites/redeem`) |
| Notes and Q&A | private lesson notes with a video timestamp and CSV / Markdown export; lesson questions, staff and peer answers, resolve, moderation inbox |
| Live classes | external meeting links, repeating series (daily / weekly on chosen days, up to 60), host / room / batch clash check, cancel one or the rest of a series, join window from 15 minutes before, self check-in by code (late after 5 minutes), marking, course register with percentages, minimum-attendance rule that can bar an assessment attempt, regularisation requests and decisions |
| Certificates | templates with `{{learner}} {{course}} {{date}} {{code}}`, issue on a completed enrolment, revoke, learner list, public `GET /v1/certificates/verify/{code}` |
| Placement | drives, job posts with course / marks eligibility, applications and the funnel, interviews, panel scorecards and the aggregate (21 routes, `routes/v1/placement.php`) |

**Not ported inside phase 3:** custom-field validation on enquiries. Webhooks and the leave
approval chain (workflow rules) arrived in phase 4c-2.
Converting an applicant who has no account now invites them (phase 4a).

**Notifications sent (phase 4a):** enrolment by staff, lead and follow-up assignment, leave requested /
approved / rejected. Phase 4b adds batch assignment, transfer, waitlist promotion and Q&A answers.

**Phase 4c-2** (`routes/v1/platform.php`, plus auth / audit routes in `routes/api.php`): CMS pages,
posts, gallery and the public site `GET /v1/public/institutes/{slug}/site/...` behind the
`public-site` flag; feature flags, API keys (`ak_…`, shown once, SHA-256 at rest, scopes no wider
than the creator's), webhooks queued on `learn.enrollment.created`, `crm.lead.assigned`,
`crm.application.decided`, `placement.application.moved`, `cms.page.published` and sent by
`akechi:relay-webhooks` with a `t=…,v1=…` HMAC header; custom fields; compliance (retention
policies and sweep, legal holds that block it, access / erasure requests, SOC 2 evidence); audit
CSV export and restore of soft-deleted rows; MFA (TOTP, 8 recovery codes) and OAuth sign-in
(Google / Microsoft / GitHub, offered only when `OAUTH_*_ID` and `_SECRET` are set); workflow
approval rules that leave requests follow; learner risk (`akechi:risk-pass`, daily per institute)
with interventions; the learner's path; mock interviews; the course marketplace
(`akechi:run-imports` copies a listed course as a DRAFT); AI drafting of outlines, lessons and
questions (Anthropic, off unless `AI_PROVIDER=anthropic`, `AI_API_KEY`, `AI_MODEL_FAST`,
`AI_MODEL_SMART` are set — off it answers 503; usage is metered against the plan's
`ai_tokens_per_month` and identical requests come from the cache).

Every NestJS `/v1` route now has a Laravel twin.

Marks are integer hundredths at rest (`App\Support\Scoring`). Datetimes are stored with
milliseconds (`App\Database\MariaDbGrammar`); without them two rows written in the same second
sorted arbitrarily, which once forked the audit chain (repaired by migration `000013`, recorded
as an `audit.chain.relinked` entry; the pre-repair table is in `storage/backups/`).
Every connection runs at UTC (`timezone => +00:00` in `config/database.php`): XAMPP's server
is on IST, and column defaults like `CURRENT_TIMESTAMP` were landing 5½ hours ahead.

**Run `php artisan config:cache` after every `.env` change.** Apache on Windows serves requests
on threads, and `.env` is not read safely from threads: under load a request now and then saw
no `JWT_SECRET`, answered 401 and the web app signed the user out. With the configuration cached
`.env` is not read per request (80 concurrent requests: 80 × 200). Tests use their own cache file
(`APP_CONFIG_CACHE` in `phpunit.xml`), so the cache never points them at the live database.

A duplicate on a unique index answers `409 "That already exists"` with the clashing fields,
as NestJS maps Prisma's P2002 (`bootstrap/app.php`).

Uploaded files live on the `media` disk (`storage/app/media`, never served directly). The
import does not copy files: copy `apps/api/.storage/*` into `storage/app/media/` once.

Everything else answers `501 NOT_IMPLEMENTED` until its phase lands.

## Where things are

- `routes/api.php`: every route, split into a `public` group and an `authed` group with `perm:` keys (`perm:a|b` passes on either key, as `@RequireAnyPermission`).
- `app/Services`: the auth, token, permission (`GrantsService`), audit and registration logic.
- `app/Http/Middleware`: request id and envelope, tenant from host, token check, permission check.
- `app/Console/Commands/ImportFromPostgres.php`: the one-off data copy.
- `database/migrations`: the MariaDB tables.
