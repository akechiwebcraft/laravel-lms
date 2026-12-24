# 08 — Infrastructure, DevOps & Security

Akechi Lms · v1.0 · 2026-07-22 · **Azure-first, portable by construction**

> ## As-built, 2026-07-28 — read this before following anything below
>
> This document is the **target design**. A meaningful part of it is not built, and following it
> as though it were would waste a day. What actually exists:
>
> | Section | Designed | Built |
> |---|---|---|
> | §2 Azure topology | App Service + Container Apps + Front Door + Key Vault | Nothing Azure-specific. Two Docker images that run anywhere; storage has a working `azure-blob` driver |
> | §3 Terraform | 10 modules, 3 envs, remote state | **Not written.** `infrastructure/` contains `docker/` only |
> | §4 Docker | 4 Dockerfiles + nginx | `api.Dockerfile` and `web.Dockerfile` (the API image runs the worker too — no separate worker image). No nginx, no jitsi, no adminer in compose; **azurite** is there and the list above does not mention it |
> | §5 CI/CD | 7 workflows incl. staging/prod deploy | `ci.yml` only — gates, no deployment. Blue/green, preview envs and auto-rollback are design |
> | §6 Config & secrets | Zod-validated env, Key Vault | **Built** (`apps/api/src/config/env.ts`). The table there also lists `SMS_*`, `WHATSAPP_*`, `RAZORPAY_*`, `STRIPE_*`, `ZOOM_*` — none of those exist; the real list is `.env.example` |
> | §7 Security | Defence in depth | Built: Helmet, CORS, `Sec-Fetch-Site` CSRF rejection, Argon2id, RLS + forced policies, deny-by-default authz, hash-chained audit, presigned media, and **Redis-backed rate limiting** (per client address, per route class — `auth` 10/min, `public-write` 5/min, `oauth` 30/min, `search` 120/min, `ai` 20/min, everything else 300/min; fails open when Redis is unreachable). **Not built:** CAPTCHA, CSP nonces, AV scanning of uploads, SSRF proxy, column-level PII encryption, step-up re-auth |
> | §8 Observability | pino + OTel + `/metrics` + Sentry | pino in the worker only; no OTel exporter, no `/metrics` route, no Sentry. `/health` and `/health/ready` are real |
> | §9 Reliability & DR | RPO 15m / RTO 2h, drills | Provider-level backups are a setup step (`docs/16` §3); no drill has been run |
> | §10 Failover matrix | Every dependency swappable by env var | **Built and true** for storage, search, mail, AI, database and now the cache (`CACHE_DRIVER=memory\|redis`) |
> | §11 Runbooks | 11 runbooks | **Not written.** `DEPLOYMENT.md` §11–13 carries the operational content |
>
> The deployment procedure that *is* current: [`../DEPLOYMENT.md`](../DEPLOYMENT.md).

---

## 1. Environments

| Env | Purpose | Data | Deploy trigger |
|---|---|---|---|
| `local` | Development | Seeded demo tenant | `docker compose up` |
| `ci` | Test | Ephemeral Postgres per job | Every PR |
| `dev` | Integration | Synthetic | Merge to `develop` |
| `staging` | Pre-prod, mirrors prod topology | Anonymized prod-like | Merge to `main` |
| `prod` | Live | Real | Manual approval on a tagged release |

Environments differ **only** by env vars and scale. No conditional code paths.

---

## 2. Azure deployment topology

```mermaid
flowchart TB
  U[Users] --> FD[Azure Front Door<br/>WAF · CDN · TLS · custom domains]
  FD --> WEB[App Service: web<br/>Next.js container, 2–10 instances]
  FD --> API[App Service: api<br/>NestJS container, 3–20 instances]
  FD --> CDN[Blob + CDN<br/>HLS · documents · static]
  API --> PG[(Azure Database for PostgreSQL<br/>Flexible Server · HA zone-redundant<br/>+ read replica)]
  API --> RED[(Azure Cache for Redis<br/>Premium, persistence on)]
  API --> BLOB[(Azure Blob Storage<br/>hot + cool tiers)]
  API --> SRCH[(Meilisearch on Container Apps)]
  API --> KV[Azure Key Vault]
  WRK[Container Apps: workers<br/>media · ai · notify · report · scheduler] --> PG & RED & BLOB
  API -.emit.-> RED -.jobs.-> WRK
  API --> AI[Azure OpenAI]
  API --> ACS[Azure Communication Services<br/>email/SMS]
  ALL[All services] --> AI2[Application Insights + Log Analytics]
```

**Sizing at 100k MAU (starting point, revisited each phase):**
API 3× P1v3 (autoscale to 20) · Web 2× P1v3 · Workers 4 Container Apps replicas (media scales
to 20 on queue depth) · Postgres D4ds_v5, 512GB, HA + 1 replica · Redis P1 6GB ·
Blob ~8TB hot + lifecycle to cool at 90 days · Front Door Premium.

**Regions:** primary `centralindia`, DR `southindia`, EU `westeurope` when residency is sold.
Blob is GRS; Postgres has geo-redundant backups + a read replica in the DR region.

---

## 3. Terraform

```
infrastructure/terraform/
├── modules/
│   ├── network/        vnet, subnets, private endpoints, NSGs
│   ├── database/       postgres flexible server, HA, replicas, backup policy, firewall
│   ├── cache/          redis
│   ├── storage/        blob accounts, containers, lifecycle rules, CORS, private endpoints
│   ├── app/            app service plan + apps, slots, autoscale, managed identity
│   ├── workers/        container apps env + jobs, KEDA queue scaling
│   ├── frontdoor/      WAF policy, routes, custom domains, TLS
│   ├── keyvault/       vault, access policies, CSI driver identity
│   ├── observability/  app insights, log analytics, workbooks, alert rules, action groups
│   └── ai/             azure openai deployments + quotas
├── envs/{dev,staging,prod}/  main.tf · variables.tf · terraform.tfvars
└── backend.tf          remote state in Azure Storage + state locking
```

Rules: **no click-ops** — anything created in the portal is deleted and re-created in Terraform.
`terraform plan` runs on every PR touching `infrastructure/` and posts the plan as a comment.
`apply` requires an approved plan and runs from CI with a federated identity (no long-lived
secrets). Every resource is tagged `env`, `owner`, `cost-center`, `data-classification`.

---

## 4. Docker

```
infrastructure/docker/
├── api.Dockerfile        multi-stage: deps → build → distroless runtime, non-root, HEALTHCHECK
├── web.Dockerfile        next standalone output
├── worker.Dockerfile     api image + ffmpeg, WORKER_QUEUES entrypoint
└── nginx.conf            local reverse proxy for the compose stack
```

`docker-compose.yml` (**must always boot the entire product with no cloud account**):
`postgres:16` · `redis:7` · `meilisearch` · `minio` (S3-compatible, replaces Blob) ·
`mailpit` (SMTP) · `jitsi` (meetings) · `api` · `web` · `worker` · `adminer`.
A CI job runs `docker compose up` and executes the smoke suite against it on every push to
`main` — the fallback path is tested, not aspirational.

Image rules: pinned digests, non-root user, read-only root filesystem, no secrets in layers,
Trivy scan gating merge on HIGH/CRITICAL, SBOM published per image.

---

## 5. CI/CD (GitHub Actions)

```mermaid
flowchart LR
  PR[Pull request] --> L[lint · typecheck · format]
  L --> U[unit tests]
  U --> I[integration tests<br/>ephemeral postgres+redis]
  I --> AZ[authz route-coverage<br/>+ catalog check]
  AZ --> MIG[migration drift check]
  MIG --> SEC[SAST · deps · secrets · Trivy]
  SEC --> B[build images]
  B --> E[playwright e2e + axe]
  E --> PV[preview environment]
  PV --> M{merge}
  M --> STG[deploy staging<br/>migrate → deploy → smoke]
  STG --> AP{manual approval}
  AP --> PRD[deploy prod<br/>slot swap → smoke → 10% → 100%]
  PRD --> RB[auto-rollback on SLO burn]
```

**Workflows:** `ci.yml` (PR gates) · `preview.yml` (ephemeral env per PR, torn down on close) ·
`deploy-staging.yml` · `deploy-prod.yml` (tag-triggered, manual approval) ·
`compose-smoke.yml` (the portability test) · `terraform.yml` · `nightly.yml` (full e2e matrix,
load test, dependency audit, restore drill on schedule).

**Merge is blocked unless:** all gates green · coverage not decreased · no route missing an
authz decorator · no migration drift · no HIGH/CRITICAL vulnerability · OpenAPI snapshot matches
or a changelog entry accompanies the change.

**Deployment strategy:** blue/green via App Service slots. Migrations run as a separate step
**before** the swap and must be backwards-compatible (expand → backfill → contract across
releases). Post-swap smoke suite; automatic rollback on error-rate or latency SLO burn within
15 minutes. Every deploy is a tagged, signed release with generated notes.

---

## 6. Configuration & secrets

All configuration is env vars validated by a Zod schema at boot; **the process refuses to start
in production if a secret is missing, default, or placeholder.**

| Variable group | Examples |
|---|---|
| Core | `NODE_ENV`, `APP_URL`, `API_URL`, `LOG_LEVEL` |
| Database | `DATABASE_URL`, `DATABASE_REPLICA_URL`, `DATABASE_POOL_SIZE` |
| Cache/queue | `REDIS_URL`, `QUEUE_PREFIX`, `WORKER_QUEUES` |
| Auth | `JWT_SECRET`, `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL`, `SESSION_SECRET`, `OAUTH_*_ID/SECRET` |
| Storage | `STORAGE_DRIVER=azure-blob\|s3\|local`, `STORAGE_*` |
| Mail/SMS | `MAIL_DRIVER`, `SMTP_*`, `SMS_DRIVER`, `WHATSAPP_*` |
| AI | `AI_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL_FAST`, `AI_MODEL_SMART`, `AI_MONTHLY_BUDGET_TOKENS` |
| Search | `SEARCH_DRIVER`, `MEILI_URL`, `MEILI_KEY` |
| Payments | `PAYMENT_PROVIDER`, `RAZORPAY_*`, `STRIPE_*`, `PAYMENT_WEBHOOK_SECRET` |
| Meeting | `MEETING_PROVIDER`, `ZOOM_*`, `JITSI_URL` |
| Observability | `OTEL_EXPORTER_OTLP_ENDPOINT`, `APPINSIGHTS_CONNECTION_STRING` |

Secrets live in Key Vault, mounted via the CSI driver; app identities are managed identities.
Rotation: JWT signing key quarterly (dual-key window), gateway/API keys on demand, database
credentials via managed identity where possible. Nothing sensitive is ever logged; a log
redaction list covers tokens, passwords, OTPs, card data, and PII fields.

---

## 7. Security design

### 7.1 Defense in depth
```
Front Door WAF (OWASP ruleset, bot protection, geo/IP rules, DDoS)
  → TLS 1.3 only, HSTS preload
    → App: Helmet, strict CSP, CORS allowlist, Sec-Fetch-Site CSRF rejection
      → AuthN (JWT, short-lived, rotating refresh with reuse detection)
        → Tenant binding (host ↔ claim assertion, RLS SET LOCAL)
          → AuthZ (deny-by-default guard, scoped predicates)
            → Validation (Zod, allowlist, size limits)
              → Data (RLS, column encryption for sensitive PII, audit)
```

### 7.2 Controls
| Area | Control |
|---|---|
| Passwords | Argon2id (m=64MB, t=3, p=4), breach-list check, per-tenant policy, history, lockout with backoff |
| Sessions | httpOnly + Secure + SameSite cookies, idle + absolute timeout, device list, revoke-all |
| Tokens | 15-min access, rotating refresh, family revocation on reuse, `pv` claim for instant permission revocation |
| Rate limiting | Redis-backed (works across replicas): per IP, per user, per tenant, per route class; strict on auth, OTP, public forms, search, AI |
| Uploads | Signed direct-to-storage, MIME sniffing, extension allowlist, size caps, ClamAV scan, quarantine bucket, served from a separate origin with `Content-Disposition` |
| Injection | Prisma parameterized queries only; raw SQL requires review and a lint exemption |
| XSS | React escaping + DOMPurify on all rich text + strict CSP with nonces, no `unsafe-inline` |
| CSRF | Cookie-auth routes reject cross-site `Sec-Fetch-Site` and require a double-submit token. **Built 2026-07-26** (`apps/api/src/common/middleware/fetch-metadata.middleware.ts`): unsafe methods with `Sec-Fetch-Site: cross-site` are refused before the guards run. A **missing** header is allowed on purpose — every non-browser client (curl, the SDK, a webhook sender, the integration suite) sends none, and an attacker's page cannot omit it. The double-submit token is still outstanding; `SameSite=Lax` plus this check is the current answer. |
| SSRF | Outbound fetches (YouTube metadata, webhooks, avatars) go through an allowlist proxy that blocks private ranges and redirects to them |
| Secrets in code | gitleaks in CI + pre-commit hook |
| Dependencies | Renovate + `npm audit` + Trivy; criticals block merge; SBOM per release |
| Media | Signed, short-lived, IP/referrer-bound playback URLs; dynamic learner watermark; DRM-ready packaging |
| Exam integrity | Server-authoritative timer, per-attempt paper snapshot, tab/focus telemetry, optional proctoring adapter, anomaly flags |
| PII | Column-level encryption for phone/DOB/government id; access logged; masked by default in lists and exports |
| Admin actions | Step-up re-authentication for role changes, refunds, bulk delete, impersonation |
| Impersonation | Time-boxed, persistent banner, finance writes blocked, fully audited both ends |

### 7.3 Compliance posture
GDPR + India DPDP: consent records, data export, right to erasure via crypto-shredding, breach
runbook (72h), DPA and subprocessor list published. FERPA-aligned student record handling.
SOC 2 Type II readiness by end of P5, with evidence automated out of the audit log.
Annual third-party penetration test; findings tracked to closure with SLAs by severity.

### 7.4 Threat model (top risks and their controls)
| Threat | Control |
|---|---|
| Cross-tenant data access | RLS + Prisma extension + scope predicates + CI negative tests |
| Privilege escalation via role editing | `authz.role.update` is itself permissioned, step-up authed, audited, last-admin protected |
| Exam answer leakage | Per-attempt snapshot, answers never sent to the client, solutions gated by release policy |
| Mass data exfiltration via export | Exports are permissioned, rate-limited, watermarked, and audited with row counts |
| Payment webhook forgery | HMAC verification + replay window + idempotency table |
| Media hotlinking | Signed short-lived URLs bound to session and IP |
| Account takeover | MFA, breach-list passwords, new-device alerts, refresh reuse detection |
| Malicious upload | AV scan, type sniffing, isolated origin, no execution path |
| Prompt injection via user content into AI | Content is data, never instruction; tool access is permission-scoped; outputs are drafts requiring human approval |

---

## 8. Observability

| Signal | Implementation |
|---|---|
| Logs | pino JSON → Log Analytics. Every line: `requestId`, `tenantId`, `userId`, `route`, `durationMs`. PII redacted. |
| Traces | OpenTelemetry, browser → BFF → API → DB/queue, sampled 10% (100% on error) |
| Metrics | Prometheus `/metrics`: RED per route, DB pool, queue depth/latency/failures, cache hit rate, AI tokens, storage, active exam attempts |
| Errors | Sentry with release tagging and source maps; `requestId` links a user report to a trace |
| Uptime | Synthetic checks on login, catalog, player, exam start from 3 regions |
| Status page | Public, fed by real health checks, with incident history |

**SLOs:** availability 99.9% · API read p95 < 300ms · exam autosave p95 < 500ms · video start
p95 < 2s · job success rate > 99.5%. Multi-window burn-rate alerts page on-call; everything
else opens a ticket. Dashboards: platform health, per-tenant health, learning funnel, media
pipeline, money, AI cost.

**Alerts that page:** SLO fast burn, error rate > 2%, DB CPU > 85% for 10m, replica lag > 60s,
queue depth > 10k or DLQ > 0, payment failure rate > 5%, cert expiry < 14d, storage > 90%,
exam-attempt error spike during a scheduled exam window.

---

## 9. Reliability & DR

| Concern | Target / practice |
|---|---|
| RPO / RTO | 15 min / 2 h |
| Backups | Postgres automated daily + 5-min PITR, 35-day retention, geo-redundant; Blob GRS + versioning + soft delete; Redis persistence (cache is rebuildable) |
| Restore drills | Quarterly, timed, documented; results published internally. An untested backup is not a backup. |
| Failure isolation | Every external integration fails soft with a queued retry and an honest UI state |
| Load shedding | Under saturation, degrade in this order: AI features → analytics → search → notifications. **Learning delivery and exam runtime are never shed.** |
| Exam-day mode | Pre-scale API/DB/Redis on a schedule, freeze deploys during scheduled exam windows, dedicated invigilator dashboard |
| Chaos | Quarterly game day: kill a worker, fail the AI provider, saturate the queue, force a replica failover |

---

## 10. Azure → free-tier failover matrix

Every dependency has a documented fallback. **Failover is an env-var swap plus a redeploy, never
a code change.** This is verified continuously by the `compose-smoke` CI job.

| Capability | Primary (Azure) | Fallback (free/self-hosted) | Swap |
|---|---|---|---|
| App hosting | App Service | Docker on any VM / k3s / Fly.io / Render | container image is identical |
| Frontend | App Service | Vercel free tier | build output is standard Next |
| PostgreSQL | Flexible Server | Neon / Supabase free, or Postgres container | `DATABASE_URL` |
| Redis | Azure Cache | Upstash free, or redis container | `REDIS_URL` |
| Object storage | Blob | Cloudflare R2 / MinIO / local disk | `STORAGE_DRIVER=s3\|local` |
| Search | Meilisearch on Container Apps | Meilisearch container, or Postgres FTS | `SEARCH_DRIVER` |
| Email | Communication Services | Resend / Brevo free / Mailpit | `MAIL_DRIVER`, `SMTP_*` |
| AI | Azure OpenAI | OpenAI / Anthropic / local model | `AI_PROVIDER`, `AI_API_KEY` |
| Meetings | Zoom | Jitsi (self-hosted, free) | `MEETING_PROVIDER` |
| Registry | ACR | GHCR | pipeline variable |
| Secrets | Key Vault | GitHub encrypted secrets + `.env` | mount path |
| Observability | App Insights | Grafana Cloud free, or Prometheus+Grafana+Loki | `OTEL_EXPORTER_OTLP_ENDPOINT` |
| CDN/DNS/TLS | Front Door | Cloudflare free | DNS change |
| CI/CD | GitHub Actions | unchanged (no Azure dependency) | — |

**Rules that keep this real:** no cloud SDK imports outside `infrastructure/` adapters · every
new dependency ships with both drivers on the same PR · a runbook maps each variable to its
primary and fallback value · an alert fires when production is running on a fallback, so the
return to primary is deliberate · free-tier limits are documented per service (they are for
continuity, not scale).

---

## 11. Runbooks (in `docs/runbooks/`, written before the phase that needs them)

`deploy-and-rollback` · `restore-from-backup` · `failover-to-fallback-provider` ·
`exam-day-readiness` · `media-pipeline-backlog` · `payment-reconciliation-mismatch` ·
`suspected-data-leak` · `tenant-offboarding-and-purge` · `key-rotation` ·
`incident-response-and-comms` · `on-call-onboarding`.
