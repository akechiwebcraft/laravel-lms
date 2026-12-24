# Deploying Akechi Lms

The procedure, end to end, for putting this repository on a server. It assumes nothing about
your cloud: the same three containers run on Azure App Service, a single VM, Fly.io, Render or
a Raspberry Pi, because everything provider-specific is an environment variable behind an
adapter (ADR 0005).

Companion documents:

- [`docs/16-PRODUCTION-SETUP.md`](docs/16-PRODUCTION-SETUP.md) — every account and credential,
  where to obtain it, and where it is configured.
- [`.env.production.example`](.env.production.example) — the variable template referred to below.
- [`docs/08-INFRA-DEVOPS.md`](docs/08-INFRA-DEVOPS.md) — the target topology, SLOs and the
  Azure→free-tier failover matrix. It describes the design; **this file describes what is built.**

> **Read §12 before you promise anyone an SLA.** Several things a mature platform has —
> rate limiting, a metrics endpoint, a CD pipeline, a Redis-backed permission cache — are
> designed and not built. They are listed there plainly rather than buried.

---

## 1. What you are deploying

Three processes and one database:

| Process | Command | Port | Notes |
|---|---|---|---|
| **api** | `node dist/apps/api/src/main.js` | 4000 | NestJS. Serves `/v1/*`, plus unprefixed `/health` and `/health/ready`. |
| **web** | `node apps/web/server.js` (Next standalone) | 3000 | Renders every role's UI and proxies to the API through its own `/api/*` BFF routes. |
| **worker** | `node dist/apps/api/src/worker.js` | — | Same image as the API. Drains the email outbox, composes digests, runs retention sweeps, scheduled reports, exports, webhook deliveries, risk scoring and marketplace imports. |

```
browser ──HTTPS──▶ web (Next.js)  ──server-side, bearer JWT──▶ api ──▶ Postgres
                     httpOnly cookie                                  ▲
                     (tokens never reach client JS)          worker ──┘  (owner connection)
```

The browser never calls the API directly. That is deliberate — it is what keeps tokens out of
client JavaScript (ADR 0003) — and it means **the API does not need to be publicly reachable**.
Exposing only the web app and keeping the API on a private network is the recommended shape.

---

## 2. Prerequisites

**To build:** Node ≥ 20.11, pnpm 9.12, and Docker if you are building images (recommended).
**To run:** PostgreSQL 16, and an SMTP relay if you want the product to send mail.

| Component | Required? | Notes |
|---|---|---|
| PostgreSQL 16 | **Yes** | One database. Needs `gen_random_uuid()` (`pgcrypto`, or PG13+ builtin). |
| Object storage (S3-compatible or Azure Blob) | **Yes in production** | `STORAGE_DRIVER=local` is refused when `NODE_ENV=production`. |
| SMTP relay | **Yes in practice** | Without it, password reset and invitations cannot be delivered. |
| Redis | **Yes in production** | Rate-limit counters, resolved permission grants and tenant host lookups. `CACHE_DRIVER=memory` is refused when `NODE_ENV=production`. |
| Meilisearch | No | `SEARCH_DRIVER=postgres` searches with SQL and needs no extra service. |
| AI provider | No | `AI_PROVIDER=disabled` hides the AI surfaces honestly. |
| OAuth apps | No | Password login works alone; each unconfigured provider hides its button. |

---

## 3. Accounts and services to create

Work through these before touching the deploy. §4 tells you which variable each value lands in.

1. **Postgres** — managed (Azure Database for PostgreSQL Flexible Server, Neon, Supabase, RDS)
   or self-hosted. You need two roles: an **owner** for migrations and a **non-owner** for the
   runtime (§6 explains why this is not optional).
2. **Object storage** — an Azure Storage account + container, or any S3-compatible bucket
   (AWS S3, Cloudflare R2, MinIO). Take the access key pair and the endpoint.
3. **SMTP** — Resend, Brevo, SendGrid, Amazon SES, Azure Communication Services, or your own
   relay. You need host, port, username, password, and a From address on a domain you control.
4. **DNS + TLS** — a domain, and a certificate for it (your platform's managed certificate,
   Cloudflare, or Let's Encrypt).
5. **Container registry** — GHCR is free with the GitHub Actions already in this repo; ACR,
   ECR or Docker Hub work identically.
6. *(Optional)* **Meilisearch** host, **AI provider** key, **OAuth apps** for
   Google/Microsoft/GitHub.

---

## 4. Environment variables

`.env.production.example` is the template. Every variable is validated at boot by
`apps/api/src/config/env.ts`; a missing or placeholder secret exits the process non-zero
rather than starting a service that accepts forged tokens.

### Required everywhere

| Variable | Where the value comes from |
|---|---|
| `NODE_ENV=production` | Fixed. It is what turns on the strict secret checks and the `Secure` cookie flag. |
| `APP_URL` | The public origin of the **web** app, e.g. `https://app.example.com`. No trailing slash. Used for CORS, every absolute link in outbound email, and the OAuth completion redirect. |
| `API_URL` | Where the **web** app reaches the API, e.g. `https://api.example.com` or an internal `http://api:4000`. Also the base of the OAuth redirect URIs you register with providers. |
| `API_PORT` | Port the API listens on. `4000` unless your platform dictates otherwise. |
| `DATABASE_URL` | Runtime connection string, as the **non-owner** role. |
| `DIRECT_DATABASE_URL` | Owner connection string. Used by migrations, seeding, `db:rls` and the worker. Must differ from `DATABASE_URL` — the API refuses to boot if they match. |
| `REDIS_URL` | Your Redis/Valkey instance. Dialled whenever `CACHE_DRIVER=redis`. |
| `CACHE_DRIVER=redis` | Fixed in production — `memory` is refused. It backs the rate limiter, the permission-grant cache and tenant host resolution, all three of which are wrong per-process. |
| `RATE_LIMIT_ENABLED=true` | Fixed in production — `false` is refused. |
| `TRUST_PROXY_HOPS` | The number of reverse proxies in front of the API (CDN/ingress/load balancer: usually `1`; API exposed directly: `0`). See §5. |
| `JWT_SECRET` | Generate: `openssl rand -base64 48`. ≥ 32 characters. Rotating it signs everyone out. |
| `SESSION_SECRET` | Generate the same way. Signs the OAuth `state` token. |
| `STORAGE_DRIVER` + its credentials | `azure-blob` or `s3` (see below). `local` is refused in production. |
| `MAIL_DRIVER` + `SMTP_*` + `MAIL_FROM` | From your relay provider. |

### Storage

| Driver | Variables | Notes |
|---|---|---|
| `azure-blob` | `STORAGE_ENDPOINT=https://<account>.blob.core.windows.net`, `STORAGE_ACCESS_KEY=<account name>`, `STORAGE_SECRET_KEY=<account key>`, `STORAGE_BUCKET=<container>` | Boot fails if any of the three is missing. |
| `s3` | `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_BUCKET`, `STORAGE_REGION`, and `STORAGE_ENDPOINT` for non-AWS (R2, MinIO — path-style is enabled automatically for a custom endpoint) | |

Both drivers presign download URLs, so media is fetched by the browser directly from storage.
Set CORS on the bucket/container to allow `GET` from `APP_URL`, or playback falls back to
streaming through the API.

### Optional

| Variable | Effect if unset |
|---|---|
| `SEARCH_DRIVER=meilisearch` + `MEILI_URL`, `MEILI_KEY` | Defaults to `postgres`; search still works. After switching to Meilisearch run `POST /v1/search/reindex` once per tenant. |
| `AI_PROVIDER=anthropic` + `AI_API_KEY` + `AI_MODEL_FAST` + `AI_MODEL_SMART` | `disabled`: `GET /v1/ai/status` reports unavailable and every AI surface hides itself. `openai` and `azure-openai` pass validation but have no adapter and **throw at boot** — deliberately, rather than degrading silently to `disabled`. |
| `OAUTH_<PROVIDER>_ID` / `_SECRET` | That provider's button does not render. |
| `AI_MONTHLY_BUDGET_TOKENS` | Defaults to 1,000,000 tokens per tenant per month. |
| `QUEUE_PREFIX` | Namespaces every Redis key, so two environments can share one instance. Defaults to `akechi`. |
| `LOG_LEVEL`, `COOKIE_DOMAIN`, `WORKER_QUEUES`, `DATABASE_REPLICA_URL`, `DATABASE_POOL_SIZE`, `PAYMENT_*`, `MEETING_PROVIDER`, `JITSI_URL`, `OTEL_*`, `APPINSIGHTS_*` | Validated but not yet read by any code. Leave the defaults. |

The **web** process needs only `APP_URL`, `API_URL` and `NODE_ENV` (plus `PORT`/`HOSTNAME` if
your platform sets them). The **worker** needs the same variables as the API — it constructs
the mail port and connects on `DIRECT_DATABASE_URL`.

---

## 5. Domains and DNS

| Record | Points at | Why |
|---|---|---|
| `app.example.com` | web | The product. `APP_URL`. |
| `api.example.com` | api | Only needed if the API is public — which it need not be. If you register OAuth apps, their redirect URIs live here. |
| `*.example.com` | web | Optional. A tenant reached at `sunrise.example.com` is resolved by matching the subdomain against the tenant slug. |
| a tenant's own domain | web | Optional. Add the host in the tenant's settings (`tenant_domains`) and have the customer `CNAME` it to your web host. |

Tenant resolution order is: `X-Tenant-Id` header (what the BFF sends) → `tenant_domains` match
on the Host header → subdomain of the hostname in `APP_URL`. A request that matches nothing is
rejected with a 400 rather than falling back to a default tenant.

**TLS is not optional.** With `NODE_ENV=production` the session cookie is issued `Secure`, so
over plain HTTP the browser drops it and nobody can stay signed in. Terminate TLS at your load
balancer/CDN and forward to the web container.

**Count your proxies.** `TRUST_PROXY_HOPS` tells Express how many hops of `X-Forwarded-For` to
believe, and the rate limiter counts against whatever comes out. Set it to `0` and every request
behind a load balancer looks like it came from the balancer — one shared bucket for the whole
product. Set it higher than the truth and a caller can prepend its own `X-Forwarded-For` entry,
name any address, and pick its own bucket. One CDN or ingress in front of the API means `1`.

---

## 6. Database setup and migrations

### 6.1 Two roles, and why

The runtime **must not** connect as the schema owner. Postgres row-level security — the
mechanism that keeps one institute out of another's data — is bypassed by the owner even with
`FORCE`. The API checks this at boot and `db:rls:check` verifies it independently.

On a managed Postgres, create the roles yourself (the local compose stack does it in
`infrastructure/docker/postgres-init.sql`):

```sql
-- as the owner/admin role that will own the schema
CREATE ROLE akechi_app LOGIN PASSWORD '<strong-password>';
GRANT CONNECT ON DATABASE akechi TO akechi_app;
GRANT USAGE ON SCHEMA public TO akechi_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO akechi_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO akechi_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO akechi_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO akechi_app;
```

`pnpm --filter @akechi/api db:grants` replays exactly these statements if grants are ever lost
(a `migrate reset` takes them with the schema).

### 6.2 The three steps, in order

```bash
# 1. schema — applies the 59 committed migrations, non-interactively
pnpm --filter @akechi/api db:deploy

# 2. row-level security — NOT part of the migrations, and not optional
pnpm --filter @akechi/api db:rls
pnpm --filter @akechi/api db:rls:check   # verifies policies AND that the runtime role is subject to them

# 3. reference data — permission catalog, role templates, feature flags
NODE_ENV=production pnpm --filter @akechi/api db:seed
```

Step 2 is the one that is easy to miss and impossible to notice: a migrated-but-unpoliced
database serves every tenant's rows to every tenant, silently. Make `db:rls:check` a gate in
whatever runs your deploy.

The seed is idempotent and, with `NODE_ENV=production`, writes **reference data only** — no
demo institute, no demo users, no demo password. Re-run it after every release that adds
permission keys; the API caches grants per process, so **restart the API afterwards**.

### 6.3 Creating the first institute

There is no demo tenant in production, no self-service signup, and no tenant-creation
endpoint. The user module is invitation-only, which needs an authenticated inviter — so
without a bootstrap step a fresh environment is unreachable by anyone. Run:

```bash
BOOTSTRAP_TENANT_SLUG=sunrise \
BOOTSTRAP_TENANT_NAME="Sunrise Academy" \
BOOTSTRAP_ADMIN_EMAIL=admin@sunrise.example \
BOOTSTRAP_ADMIN_PASSWORD='…at least 12 characters…' \
node apps/api/dist/apps/api/src/scripts/bootstrap-tenant.js
```

It needs `DIRECT_DATABASE_URL` (the schema owner — the tenant has no rows yet, which is
exactly what RLS exists to prevent). Optional: `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_PLAN_KEY`
(default `starter`), `BOOTSTRAP_ROLE_KEY` (default `institute-admin`).

Plain `node`, not `pnpm db:*` — **`tsx` and the `prisma` CLI are devDependencies**, and the
production image runs `pnpm prune --prod`, so every `prisma/`-based script (`db:seed`,
`db:deploy`, `db:rls`) is unrunnable *in that image*. Run those from a checkout with dev
dependencies installed, against the production `DIRECT_DATABASE_URL`; only this script is
built into `dist` and therefore runs anywhere the API runs.

The script is idempotent and **never resets an existing user's password** — use the reset
flow for that. It also clones **every** system role template into the new tenant, not just
the admin's: invitations resolve a role by `{ tenantId, key }`, and the `tenantId: null`
fallback is unreachable while RLS is on `roles`, so a tenant without those clones accepts
invitations and hands out zero permissions with no error anywhere.

From there everyone else is added through the in-product invitation flow, which needs mail
working (§4). With `MAIL_DRIVER=log` the invitation is written to the API log instead of
being delivered — usable for a first check, not for onboarding real people.

### 6.4 The demo institute (optional)

`prisma/seed` refuses to create demo data under `NODE_ENV=production`, and should: its six
personas share one password written in the source. But that leaves a production environment
able to demonstrate only the one real admin — five of the product's six role personas cannot
be signed into at all. To create the same institute with per-account passwords:

```bash
DEMO_PASSWORDS='{"divya@akechi.local":"…","rajesh@sunrise.local":"…","meera@sunrise.local":"…","arjun@sunrise.local":"…","sana@sunrise.local":"…","vikram@sunrise.local":"…"}' \
node apps/api/dist/apps/api/src/scripts/seed-demo-tenant.js
```

There is no default and no fallback — a fallback is the shared credential this replaces. It
also refuses a password reused between two accounts, and names the account rather than the
value when one is too short, because that message is read off a deploy log. Nothing prints a
password. The tenant is created `isDemo = true`, which is what keeps a fictional institute
out of reporting; that is not configurable.

It creates **no courses**. Development's course rows are e2e residue named
`Resume E2E 1785198214980` — real content is authored in the product, not imported.

Passing JSON through `az containerapp job secret set` on Windows mangles it (it arrived
8 characters long). Set that secret through the ARM REST API, and check the stored length
matches before running the job.

### 6.5 Verifying a deployment

```bash
printf '%s' 'the-admin-password' > /tmp/pw.txt
WEB_URL=https://your-app.vercel.app \
API_BASE=https://your-api.azurecontainerapps.io \
ADMIN_EMAIL=admin@your-institute.example \
PW_FILE=/tmp/pw.txt \
  node scripts/smoke-production.mjs        # reachability, guards, login, CSRF, every page, API
  node scripts/smoke-production-write.mjs  # create → read → update → delete + the audit entry
```

The read suite covers unauthenticated redirects, BFF login and the cookie's
`httpOnly`/`Secure`/`SameSite` flags, cross-site rejection on the data proxies, every
authenticated page (asserting the app shell rendered, and reporting which are still
`ModuleStub`s), the GET-exposing BFF routes, the API under a bearer token, that an offline
public site and an unknown institute answer **identically**, and logout.

Run both after every deploy. Two things they check that are easy to get wrong by hand:
a page can answer `200` while rendering the error boundary, and a deployment can be fully
reachable to you while being behind Vercel's Deployment Protection for everyone else —
that shows up here as every route redirecting to `vercel.com/sso-api`.

---

## 7. Authentication providers

Password login (Argon2id, lockout, optional TOTP MFA) needs no configuration.

For OAuth, register an app with each provider and set the pair of variables. The redirect URI
is derived from `API_URL` and must be registered **exactly**:

| Provider | Redirect URI to register |
|---|---|
| Google | `${API_URL}/v1/auth/oauth/google/callback` |
| Microsoft | `${API_URL}/v1/auth/oauth/microsoft/callback` |
| GitHub | `${API_URL}/v1/auth/oauth/github/callback` |

The callback never puts tokens in a URL: it creates a single-use handoff code and redirects to
`${APP_URL}/api/auth/oauth/complete?code=…`, which the BFF exchanges for the session cookie.
This means **both** `API_URL` and `APP_URL` must be correct, and the API must be reachable from
the browser for the OAuth leg specifically.

GitHub requires a verified email on the account; a GitHub user without one is refused with an
explicit message rather than a half-created account.

---

## 8. Storage, email, search, and the integrations that are not built

| Integration | State | What to do |
|---|---|---|
| **Object storage** | Built, three drivers (`local`, `s3`, `azure-blob`), each proven by an integration test against MinIO/Azurite | Configure per §4. |
| **Email** | Built for `smtp` and `log`. `azure` and `resend` are declared in the schema and **throw at boot** | Use `smtp`. Any provider with an SMTP endpoint works. |
| **Search** | Built, two drivers (`postgres`, `meilisearch`) | Optional. Reindex after switching. |
| **AI** | Built behind a provider port; `anthropic` is the implemented adapter, `disabled` is the honest default. `openai`/`azure-openai` throw at boot | Optional. Budgets are metered in tokens per tenant per month. |
| **Payments** | **Not built.** Invoices, payments and credit notes are *recorded*; no gateway is called and no webhook is verified | Leave `PAYMENT_PROVIDER=manual`. Do not advertise online payment. |
| **Meetings** | **Not built.** A live session stores an externally-created join URL | Create the meeting in Zoom/Meet/Teams and paste the link. |
| **SMS / WhatsApp** | **Not built.** | — |

Email deliverability is a DNS job, not a code job: publish SPF and DKIM for the domain in
`MAIL_FROM`, or invitations land in spam and the product looks broken.

---

## 9. Build and deploy

### 9.1 Build the images

```bash
docker build -f infrastructure/docker/api.Dockerfile --target production -t <registry>/akechi-api:<tag> .
docker build -f infrastructure/docker/web.Dockerfile --target production -t <registry>/akechi-web:<tag> .
docker push <registry>/akechi-api:<tag> && docker push <registry>/akechi-web:<tag>
```

The API image runs both the API and the worker — same image, different command:

```bash
docker run … <registry>/akechi-api:<tag>                                    # API (default CMD)
docker run … <registry>/akechi-api:<tag> node apps/api/dist/apps/api/src/worker.js   # worker
```

Both images run as a non-root user. The API image carries a `HEALTHCHECK` against `/health`.

### 9.2 Deploy order

Migrations run **before** the new code, as a separate step, and must be backwards-compatible
with the release still running (expand → backfill → contract; `apps/api/prisma/migrations/README.md`).

```
1. db:deploy            (a one-off job/container using the same image)
2. db:rls + db:rls:check
3. db:seed              (reference data; only needed when permission keys changed)
4. roll out api, then worker, then web
5. smoke test (§10)
```

### 9.3 The three shapes this is known to run in

**A. Docker Compose on a single VM** — the lowest-friction real deployment, and the one CI
exercises on every push. Point `docker-compose.yml`'s `api`/`web` services at the `production`
target instead of `development`, drop the source bind-mounts, put a TLS terminator (Caddy,
nginx, Cloudflare Tunnel) in front of `web`, and keep Postgres on a managed service or a
volume you actually back up.

**B. Container platform (Azure App Service / Container Apps, Fly.io, Render, ECS, k8s)** —
three services from two images. The web service is the only one that needs a public route.
Configure environment variables in the platform's secret store, never in a file in the image.

**C. Vercel (web) + a container host (api + worker)** — Vercel does its own file tracing and
serves from its build output, so it wants the ordinary build, not the standalone one. Set
`API_URL` to the API's public origin, and note that this puts the BFF and the API on different
networks, so the API must then be internet-reachable.

> **`NEXT_STANDALONE=1`** — `.next/standalone` is produced only when this is set, and
> `infrastructure/docker/web.Dockerfile` is the only thing that sets it. It exists because the
> image copies that tree and runs `node apps/web/server.js`; nothing else reads it, and tracing
> it costs 121 MB per build (plus, on Windows, a Turborepo cache that fails to save because the
> traced paths run to 253 characters). If you build the image by some other route, set the
> variable — the `COPY .next/standalone` will fail loudly if you don't.

There is **no CD workflow in this repository** — `.github/workflows/ci.yml` is gates only
(lint, typecheck, authz coverage, unit, integration against a real Postgres with RLS, migration
drift, gitleaks/Trivy, build, and a compose smoke test). Deployment is a step you add.

---

## 10. Post-deployment verification

Run in order. Each step catches a different class of misconfiguration.

| # | Check | Expected |
|---|---|---|
| 1 | `curl https://api…/health` | `{"data":{"status":"ok",…}}` |
| 2 | `curl https://api…/health/ready` | `"status":"ok"` with `"database":"ok"` — proves the runtime role can actually connect |
| 3 | `pnpm --filter @akechi/api db:rls:check` | "verified on N tenant-owned table(s)" **and** "Runtime role is subject to RLS" |
| 4 | `pnpm --filter @akechi/api db:drift` | no drift between `schema.prisma` and the applied migrations |
| 5 | Load `https://app…/login` | Renders; the OAuth buttons that appear match the providers you configured |
| 6 | Sign in as the first admin | Lands on a role-appropriate dashboard, not a 403 |
| 7 | Invite a user from the admin UI | Email arrives (check the relay's log, then the inbox). If not: is the **worker** running? |
| 8 | Upload a file to a lesson, then play it back | Round-trips through your storage driver; a CORS error here is a bucket setting, not a bug |
| 9 | Sign in as a second tenant's user and open the first tenant's URLs | 404/403 — never another institute's data |
| 10 | Check the audit log page | Your own sign-in and the invitation are recorded with an unbroken hash chain |
| 11 | Worker logs | A start line listing its jobs, then quiet. Noisy retries mean SMTP or storage is misconfigured |
| 12 | API logs at boot | `Cache driver: redis` — if it says `memory`, the process is not the one you configured |
| 13 | `curl -i -X POST https://api…/v1/auth/login` with a wrong password, 11 times | `RateLimit-*` headers on every response, `429` with `Retry-After` from the 11th. Do this from one address and confirm a colleague on another can still sign in |

Steps 3 and 9 are the ones that matter most: they are the difference between a multi-tenant
system and a data breach with a login page.

---

## 11. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| API exits immediately, `Invalid environment configuration` | A required variable is missing, a secret is a placeholder or < 32 chars, or `DATABASE_URL == DIRECT_DATABASE_URL` | The message names every offending variable. This is the intended behaviour, not a bug. |
| `STORAGE_DRIVER=local is not allowed in production` | Exactly what it says — local files do not survive a restart | Configure `s3` or `azure-blob`. |
| `Can't reach database server` while the DB is clearly up | On Windows/dual-stack hosts `localhost` resolves to `::1` while Postgres listens on IPv4 | Use `127.0.0.1` (or the container name) in the connection strings. |
| Every request 401s right after a successful login | The session cookie is `Secure` in production and the site is being served over HTTP | Terminate TLS; the cookie is dropped otherwise. |
| Every query returns zero rows for everyone | `db:rls` ran but the request is not tenant-bound, or `db:rls` never ran and something else is wrong | `db:rls:check`, then check `X-Tenant-Id`/host resolution. |
| A tenant sees another tenant's data | RLS was never applied | Stop the deployment. Run `db:rls`, then `db:rls:check`, then audit what was exposed. |
| `permission denied for schema public` | Grants were lost (a `migrate reset` drops them with the schema) | `pnpm --filter @akechi/api db:grants` |
| A permission key exists in the catalog but the user is still 403 | The grants cache is version-keyed with a 60-second TTL | Wait a minute, or re-run `db:seed` and restart the API — the catalog itself is only read at boot. |
| Everyone shares one rate-limit bucket, or one user can exhaust everyone's | `TRUST_PROXY_HOPS` does not match the number of proxies in front of the API | §5. Check what `X-Forwarded-For` actually arrives as before changing it. |
| Legitimate users getting 429s | A shared NAT/school network behind one address, or a client retry loop | The buckets are in `RATE_BUCKETS` (`apps/api/src/common/middleware/rate-limit.middleware.ts`) — raise the one that is wrong rather than turning the limiter off. |
| **Nobody ever gets a 429, and no response carries a `RateLimit-*` header** | The cache is failing open. Look for `Redis unavailable (hit …)` in the API log — it is throttled to one line a minute, so it is easy to scroll past. On a cluster-mode endpoint (Azure Managed Redis defaults its database to `clusteringPolicy: OSSCluster`) a standalone client is answered `MOVED` for anything it cannot proxy, and neither `MULTI`/`EXEC` nor `EVAL` is proxied | Step 13 of §10 is the check that catches this, and it is worth running on every deploy. `hit()` deliberately uses three single commands for this reason (`redis.adapter.ts`) — if you ever see it rewritten as one transaction or one script, that is the bug coming back. |
| `CACHE_DRIVER=memory is not allowed in production` | Exactly what it says | Set `CACHE_DRIVER=redis` and point `REDIS_URL` at a reachable instance. |
| Redis is down | Logged once a minute; requests continue | By design: the cache fails **open**, so a Redis outage degrades rate limiting and re-reads grants from the database rather than taking the site down. |
| No email ever arrives | The worker is not running, or `MAIL_DRIVER=log` | Start the worker; set `MAIL_DRIVER=smtp`. Rows sit in `notification_deliveries` until it does — nothing is lost. |
| `MAIL_DRIVER=azure\|resend is not implemented yet` at boot | Only `smtp` and `log` exist | Use `smtp`. |
| OAuth ends on an error page | Redirect URI mismatch, or `APP_URL`/`API_URL` wrong | The registered URI must equal `${API_URL}/v1/auth/oauth/<provider>/callback` character for character. |
| Search returns nothing after switching to Meilisearch | The index starts empty | `POST /v1/search/reindex` per tenant. |
| Requests hang then fail after ~10s | A request-scoped transaction pins a connection for at most 10s by design | Slow work belongs in the worker, not a request. Check for an unindexed query. |
| `next build` fails locally with odd module errors | `NODE_ENV=development` was sourced from `.env` | Build with `NODE_ENV= pnpm --filter @akechi/web build`, and never while `next dev` is running against the same `.next`. |

---

## 12. Known gaps to weigh before going live

Honest list. None of these are hidden behind a mock; they are simply not built.

| Gap | Consequence | Mitigation until built |
|---|---|---|
| **No CAPTCHA on public forms** | The web-to-lead form is rate-limited (5/min per address, 5/min per address *and* institute) but not challenged | Add a CDN bot rule if you are seeing scripted submissions. |
| **No `/metrics`, no tracing exporter** | No RED metrics, no distributed traces | Use your platform's container metrics and the API's structured logs. |
| **No CD workflow, no staging environment** | Deployment is manual | Follow §9.2 by hand or write the workflow. |
| **No payment gateway, no SMS/WhatsApp, no meeting-provider API** | Those flows are manual | Record payments manually; paste meeting links. |
| **No automated backup verification** | An untested backup is not a backup | §13, and put the restore drill in a calendar. |
| **Session revocation** | Permissions are re-resolved from the token's version claim, but a signed-in session survives until its refresh expires | Deactivate the user (this is enforced at session establishment) rather than only removing a role. |

---

## 13. Backup, restore and rollback

**Backups.** Turn on automated backups with point-in-time recovery on the managed Postgres
(35-day retention, geo-redundant if the provider offers it). Enable versioning and soft-delete
on the storage container — a lesson's media is not in the database. Both are provider settings,
not application settings.

**Test the restore.** Restore to a scratch database quarterly, point a staging deploy at it, and
run `db:rls:check` and the integration suite against it. Time it, and write down the number:
that number is your real RTO, and it is usually not the one in the design document.

**Rolling back a release.** Redeploy the previous image tag. Because migrations are additive
(expand → backfill → contract), the previous code runs against the newer schema — which is the
whole reason for that discipline. Do **not** roll a migration back to recover from a bad
release; write a new forward migration.

**Rolling back a migration** is only safe if it has not been followed by a destructive step.
Restore from PITR to just before it, and treat any data written since as lost — which is why
destructive changes ship a release later than the code that stops using the column.

**Compromised secret.** Rotate `JWT_SECRET` (signs everyone out), rotate `SESSION_SECRET`
(breaks in-flight OAuth only), rotate storage keys and the database password, and redeploy. The
audit log is hash-chained, so you can prove what happened during the window rather than guess.
