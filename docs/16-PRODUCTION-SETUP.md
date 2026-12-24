# 16 — Production Setup

Akechi Lms · 2026-07-28 · **Everything you must obtain, decide or configure before the first
production deploy.**

[`DEPLOYMENT.md`](../DEPLOYMENT.md) is the *procedure*. This document is the *inventory*: what
to buy or create, where each credential comes from, where it is configured, and what happens if
you skip it. `docs/08-INFRA-DEVOPS.md` is the target design — parts of it are deliberately not
built yet, and §7 here says which.

---

## 1. The minimum viable production stack

You can run the whole product on five things. Everything else is optional or not yet wired.

| # | Service | Why it is not optional | Cheapest credible option |
|---|---|---|---|
| 1 | **PostgreSQL 16** | The only datastore. Tenancy, RBAC and the audit chain all live here | Neon / Supabase free tier, Azure Flexible Server B1ms, or Postgres on the same VM |
| 2 | **Object storage** | Lesson media, attachments, exports and generated reports. `STORAGE_DRIVER=local` is *refused* in production | Cloudflare R2 (S3-compatible, no egress fee), Azure Blob, MinIO on a volume |
| 3 | **SMTP relay** | Invitations, password resets and every notification email. Without it nobody can be onboarded | Resend / Brevo free tier, Amazon SES, Azure Communication Services |
| 4 | **Redis** | Rate-limit counters, resolved permission grants, tenant host lookups. `CACHE_DRIVER=memory` is *refused* in production, because each of those is wrong when it is per-process | Upstash free tier, Azure Cache Basic, or a `redis:7-alpine` container |
| 5 | **A host that runs containers** | Three processes: api, web, worker | One VM with Docker Compose, Azure App Service, Fly.io, Render |

Plus a **domain** and **TLS**. TLS is load-bearing, not cosmetic: in production the session
cookie is issued `Secure`, so over plain HTTP nobody stays signed in.

---

## 2. Credentials, one row per secret

| Credential | Obtain it from | Configure as | Configured where | If missing |
|---|---|---|---|---|
| Postgres owner URL | Your Postgres provider's connection string, admin user | `DIRECT_DATABASE_URL` | api + worker + migration job | Migrations, seeding, RLS and the worker cannot run |
| Postgres app-role URL | A role **you create** (§3) — never the owner | `DATABASE_URL` | api (+ integration CI) | API refuses to boot; if you point it at the owner instead, RLS is silently bypassed |
| JWT signing secret | `openssl rand -base64 48` | `JWT_SECRET` | api + worker | Boot fails. A weak/placeholder value fails too, on purpose |
| OAuth state secret | `openssl rand -base64 48` | `SESSION_SECRET` | api + worker | Boot fails |
| Storage access key / secret | Azure: storage account → Access keys. S3/R2: create an access key scoped to the bucket | `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` (+ `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_REGION`) | api + worker | Boot fails for `s3`/`azure-blob`; uploads and exports break |
| SMTP username / password | Your relay's dashboard (an API key is usually the password) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | api + worker | Mail silently queues in `notification_deliveries` and is never delivered |
| Redis connection string | Your Redis provider, or the container you run | `REDIS_URL` + `CACHE_DRIVER=redis` | api | Boot fails in production. If Redis later goes *down*, the API keeps serving — the cache fails open — but rate limits stop counting until it returns |
| Meilisearch master key | The Meilisearch instance you run (`MEILI_MASTER_KEY`) | `MEILI_KEY` + `MEILI_URL` | api | Optional — `SEARCH_DRIVER=postgres` needs nothing |
| AI provider key | Anthropic console (the only implemented adapter — `openai`/`azure-openai` are valid env values that fail at boot on purpose) | `AI_PROVIDER=anthropic`, `AI_API_KEY`, `AI_MODEL_FAST`, `AI_MODEL_SMART` | api | Optional — `AI_PROVIDER=disabled` hides the AI surfaces honestly |
| Google OAuth client | Google Cloud console → APIs & Services → Credentials → OAuth client ID (Web) | `OAUTH_GOOGLE_ID`, `OAUTH_GOOGLE_SECRET` | api | Optional — the button does not render |
| Microsoft OAuth client | Entra ID → App registrations → new registration → client secret | `OAUTH_MICROSOFT_ID`, `OAUTH_MICROSOFT_SECRET` | api | Optional |
| GitHub OAuth client | GitHub → Settings → Developer settings → OAuth Apps | `OAUTH_GITHUB_ID`, `OAUTH_GITHUB_SECRET` | api | Optional |
| Registry credentials | GHCR: a GitHub token with `write:packages`. ACR/ECR: the platform's login | CI secrets | GitHub Actions / your build host | You cannot push images |

**Where secrets belong:** your platform's secret store (Azure Key Vault + CSI, GitHub
Environment secrets, Fly secrets, Render environment groups). Never in the image, never in a
committed file, never in `docker-compose.yml`. `gitleaks` runs in CI and will catch the obvious
mistakes, not the subtle ones.

**Redirect URIs** for the three OAuth providers must be registered exactly as
`${API_URL}/v1/auth/oauth/<provider>/callback` — see `DEPLOYMENT.md` §7.

---

## 3. Manual steps nobody can automate for you

1. **Create the runtime database role.** The application must not connect as the schema owner —
   an owner bypasses row-level security even with `FORCE`, which turns tenant isolation off
   without a single visible symptom. `DEPLOYMENT.md` §6.1 has the SQL. The API refuses to start
   if `DATABASE_URL == DIRECT_DATABASE_URL`, and `db:rls:check` verifies the role independently.
2. **Run `db:rls` after every deploy that adds a table.** RLS policies are derived from the
   schema by `apps/api/prisma/rls.ts`, not written into migrations. Migrated ≠ protected.
3. **Create the first tenant and its admin.** There is no self-service signup and, with
   `NODE_ENV=production`, the seed writes reference data only — no demo institute, no demo
   password. `DEPLOYMENT.md` §6.3.
4. **Point DNS and issue certificates**, including any tenant custom domains (each one is a row
   in `tenant_domains` plus a `CNAME` the customer creates).
5. **Publish SPF and DKIM** for the `MAIL_FROM` domain, or invitations land in spam and the
   product will be reported as broken.
6. **Set bucket CORS** to allow `GET` from `APP_URL`, so presigned media URLs play in the
   browser instead of falling back to streaming through the API.
7. **Turn on backups and PITR** at the Postgres provider, and versioning + soft delete on the
   storage container. Neither is an application setting.
8. **Set `TRUST_PROXY_HOPS` to the number of proxies in front of the API.** The application
   rate-limits by client address; with the wrong hop count that address is either the load
   balancer (one bucket for everybody) or attacker-chosen (no bucket at all). A CDN/WAF rule in
   front is still worth having, but it is no longer the only thing standing there.

---

## 4. Sizing to start with

For a first production tenant of a few thousand learners:

| Piece | Start at | Scale trigger |
|---|---|---|
| api | 1–3 instances, 1 vCPU / 1 GB each | p95 latency, or CPU > 70% sustained. Safe to scale horizontally now that rate limits, grants and tenant lookups are shared through Redis. |
| web | 1–2 instances, 1 vCPU / 1 GB | Stateless; scale freely |
| worker | Exactly 1 | Its jobs are not distributed-safe as written; a second copy would double-send |
| Postgres | 2 vCPU / 8 GB, 100 GB, PITR on | Connection count and IOPS. Every authenticated request holds a transaction for up to 10s by design |
| Object storage | Pay-as-you-go | Media dominates cost; set a lifecycle rule to a cool tier |

Connection budget matters more than CPU here: the request-scoped tenant transaction (ADR 0006)
pins one connection per in-flight request. Size `max_connections` and any pooler accordingly,
and remember that a transaction-mode pooler (PgBouncer) is safe **because** the tenant binding
uses `SET LOCAL`, not a session `SET`.

---

## 5. Production hardening checklist

- [ ] `NODE_ENV=production` everywhere, and boot verified — the env schema is the gate
- [ ] `DATABASE_URL` is a non-owner role; `db:rls:check` says "Runtime role is subject to RLS"
- [ ] `JWT_SECRET` and `SESSION_SECRET` are 48+ random characters, stored in a secret manager
- [ ] TLS terminated in front of `web`; HTTP redirects to HTTPS; HSTS set at the edge
- [ ] The API is **not** publicly routable, except the OAuth callback path if you use OAuth
- [ ] `CACHE_DRIVER=redis`, `RATE_LIMIT_ENABLED=true` and `TRUST_PROXY_HOPS` matching your topology — then verified by actually tripping a 429 from one address
- [ ] Storage bucket is private; objects are reached only through presigned URLs
- [ ] Backups on, with a restore actually tested and timed
- [ ] Worker running, and someone alerted if its logs go quiet
- [ ] Cross-tenant probe performed by hand after go-live (`DEPLOYMENT.md` §10, step 9)
- [ ] `gitleaks`, `pnpm audit` and Trivy green on the deployed commit (CI runs all three)

---

## 6. Where each integration is configured in the codebase

Nothing provider-specific is imported by a feature module; ESLint enforces it. If you need to
add or change a provider, these are the only files involved:

| Concern | Port / interface | Adapters |
|---|---|---|
| Object storage | `apps/api/src/infrastructure/storage/storage.adapter.ts` | `local-disk.adapter.ts`, `s3.adapter.ts`, `azure-blob.adapter.ts` |
| Email | `apps/api/src/infrastructure/mail/mail.port.ts` | `log.adapter.ts`, `smtp.adapter.ts` (`azure`, `resend` throw at boot) |
| Search | `apps/api/src/infrastructure/search/search-engine.port.ts` | Postgres (in the search module's SQL), `meilisearch.adapter.ts` |
| AI | `apps/api/src/infrastructure/ai/ai.port.ts` | `anthropic.adapter.ts`, or `disabled` (`openai`/`azure-openai` throw at boot) |
| Env contract | `apps/api/src/config/env.ts` | The single source of truth for what is required |
| Permission catalog | `packages/authz/src/catalog.ts` | Keys + role templates; CI fails on a key used but not catalogued |
| Web nav / permission map | `apps/web/src/config/navigation.ts` | Permission strings never live in component logic |

---

## 7. What is designed but not built

Stated plainly so it can be planned rather than discovered. None of it is faked in the UI.

| Area | Status | Practical consequence |
|---|---|---|
| CAPTCHA on public forms | Not built | The web-to-lead form is rate-limited twice over (per address, and per address *and* institute) but not challenged |
| BullMQ job queues | Not built | The worker polls Postgres instead — durable, just not a broker. Redis itself *is* now in use, for the cache and the limiter |
| Metrics / tracing | Not built (`OTEL_*`, `APPINSIGHTS_*` are accepted and ignored) | Rely on container metrics + structured logs |
| Terraform / Helm | Not written | Docker + your platform's console or CLI |
| CD pipeline | Not written (CI gates only) | Deploy is a manual, documented procedure |
| Payment gateway | Not built | Finance records invoices and payments; nothing is charged |
| SMS / WhatsApp | Not built | Email and in-app only |
| Meeting provider APIs | Not built | Paste an externally created join link |
| Media transcoding | Not built | Upload already-web-playable media |
| `azure` / `resend` mail drivers | Declared, throw at boot | Use `smtp` |
| SSO (SAML), SCIM | Not built | OAuth + invitations |

The honest summary: **the product is feature-complete against its roadmap, throttles its own
credential and public endpoints, and scales horizontally** — rate limits, permission grants and
tenant host lookups are shared state now, not per-process opinions. What is left between this
and a platform you would sell a 99.9% SLA against is mostly *operational visibility*: no metrics,
no traces, no CD pipeline, no tested restore. Those are the next things to build, and none of
them is faked in the meantime.
