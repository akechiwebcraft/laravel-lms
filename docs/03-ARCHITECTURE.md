# 03 — System Architecture

Akechi Lms · v1.0 · 2026-07-22

---

## 1. Architectural principles

1. **One backend, one database, one frontend.** Complexity must be justified by traffic, not anticipated.
2. **Modular monolith with real seams.** Every module owns its tables, exposes a service interface, and communicates through typed events. Extraction is possible; it is not premature.
3. **Deny by default.** Security decisions are made server-side, in one place, and are impossible to forget (lint + route-coverage test).
4. **The tenant is a property of the request context, never of the request body.**
5. **Adapters at every external boundary.** Cloud, payments, meetings, AI, search, messaging. Swapping a vendor is an env change.
6. **Contracts are shared, not duplicated.** One Zod schema powers validation, types, and forms.
7. **Async by default for anything slow.** Uploads, transcoding, AI, exports, notifications, reports all run as jobs with visible status.
8. **Honest states everywhere.** Loading, empty, error, partial-failure, degraded. No fake data.

---

## 2. Why a modular monolith (and how we'd split it)

**Context:** one product team (20 engineers, 6 squads), one relational domain with heavy
cross-entity reads (a gradebook joins enrollment, assessment, assignment and attendance), and a
need to ship a very broad surface fast.

**Decision:** a NestJS modular monolith deployed as a single API service, plus separate
**worker** processes (same codebase, different entrypoint) for media, AI, notifications and reports.

**Consequences we accept:** one deploy unit for the API; one database to scale vertically
first, then with read replicas and partitioning.
**Consequences we avoid:** distributed transactions, 22 CI pipelines, cross-service auth,
eventual-consistency bugs in a gradebook, and a platform team we do not have.

**Extraction playbook** (when a module earns it):
1. It already talks to the rest of the system only through `packages/contracts` events and its own service interface.
2. Move its tables to a separate schema, then a separate database.
3. Replace the in-process event bus binding with a broker binding — the contract is unchanged.
4. Front it with the same guard package (`packages/authz`).
Likely order if ever needed: **media pipeline → assessment runtime → AI services**.

---

## 3. Logical architecture

```mermaid
flowchart TB
  subgraph L1["Presentation"]
    W["Next.js 15 App Router<br/>RSC + Client Islands"]
    P["PWA shell · Service Worker"]
  end
  subgraph L2["BFF (Next.js route handlers)"]
    S["Session: httpOnly cookie ↔ JWT"]
    Q["Aggregation · caching · CSRF (Sec-Fetch-Site)"]
  end
  subgraph L3["API — NestJS"]
    G1["Global pipeline:<br/>correlation → authN → tenant resolve → RLS bind → authZ → rate limit → validation"]
    M["Feature modules (23)"]
    E["In-process event bus (typed contracts)"]
  end
  subgraph L4["Domain"]
    D["Services · policies · state machines"]
    R["Repositories (Prisma)"]
  end
  subgraph L5["Infrastructure adapters"]
    A1[Storage] --- A2[Mail/SMS/WhatsApp] --- A3[AI] --- A4[Search] --- A5[Payments] --- A6[Meeting] --- A7[Plagiarism/Proctoring]
  end
  subgraph L6["Data & async"]
    PG[(PostgreSQL)] --- RDS[(Redis)] --- OBJ[(Object storage)] --- IDX[(Meilisearch)]
    WK["Workers: media · ai · notify · report · scheduler"]
  end
  W --> S --> G1 --> M --> D --> R --> PG
  P --> W
  Q --> G1
  M --> E --> WK
  D --> L5
  WK --> PG & OBJ & IDX
  M --> RDS
```

### Request pipeline (order is load-bearing)
`RequestId/correlation → Helmet/CORS → RateLimit(pre-auth) → AuthGuard (JWT) →
TenantResolutionGuard (domain/subdomain/claim) → PrismaTenantBinding (SET LOCAL app.tenant_id) →
FeatureFlagGuard (feature off ⇒ 404) → PermissionsGuard (@RequirePermission) →
ZodValidationPipe → Controller → Service (transaction) → Event emit → Response envelope`

**Feature flags are checked before permissions** so a disabled feature *hides* (404) rather
than *forbids* (403) — a 403 tells an attacker the feature exists.

---

## 4. Multi-tenant design

### 4.1 Model
Shared database, shared schema, `tenant_id UUID NOT NULL` on every tenant-owned table.

**Rejected alternatives:** database-per-tenant (thousands of migration targets, connection
exhaustion), schema-per-tenant (same problem at lower cost, still unmanageable past ~500
tenants), and full isolation via separate deployments (unaffordable). The chosen model is the
Salesforce/Notion/Linear pattern; RLS makes it safe.

### 4.2 Enforcement — four independent layers
```mermaid
flowchart LR
  A["① Postgres RLS<br/>USING (tenant_id = current_setting('app.tenant_id')::uuid)"] --> B["② Prisma client extension<br/>asserts tenantId predicate on tenant-owned models"]
  B --> C["③ TenantContext service<br/>tenantId comes only from the auth context"]
  C --> D["④ CI negative tests<br/>cross-tenant read must 404"]
```
A bug must defeat **all four** to leak. RLS uses a non-superuser app role so `BYPASSRLS`
is unavailable; the migration role is separate.

### 4.3 Tenant resolution
```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Next.js middleware
  participant A as API TenantGuard
  B->>W: GET https://learn.acme.edu/dashboard
  W->>W: lookup host in tenant_domains (Redis cache, 5m TTL)
  W->>W: attach x-tenant-slug + branding to the RSC render
  W->>A: proxy with session cookie
  A->>A: tenantId = JWT.tid, assert it matches the resolved host
  A->>A: SET LOCAL app.tenant_id = <uuid> inside the transaction
  A-->>W: data (RLS-scoped)
```
Mismatch between host-derived tenant and token tenant ⇒ **401 + audit event**. Users belonging
to several tenants switch context explicitly, which mints a new token.

### 4.4 Per-tenant configuration surface
Branding (logo, favicon, palette, fonts, email header/footer, certificate templates, login
copy) · domain · plan + feature flags + quotas · roles & permission overrides · locale, timezone,
currency, academic year, grading scheme · notification templates · retention policy · SSO
connection · payment gateway credentials (encrypted, per tenant).

### 4.5 Noisy-neighbour controls
Per-tenant rate limits and job-queue concurrency caps · per-tenant AI token budget · storage
quota · a "large tenant" flag that routes its reads to a dedicated replica · the P5 escape
hatch to a dedicated database via a tenant→connection map.

---

## 5. Identity & session architecture

- Browser holds **only** an httpOnly, Secure, SameSite=Lax session cookie. Tokens never touch client JS.
- The Next.js BFF exchanges the session for the JWT it attaches to API calls; refresh happens server-side.
- Access token 15 min; refresh token 30 days, rotated on every use, with **reuse detection** that revokes the whole token family and alerts.
- JWT claims: `sub`, `tid` (tenant), `sid` (session), `roles[]`, `pv` (permission version), `scope[]`, `exp`, `iat`, `jti`.
- **Permission version (`pv`)**: any role/permission change bumps the tenant-or-user `pv` in Redis; a request whose token `pv` is stale forces a silent re-issue. This closes the classic "revocation needs re-login" hole.
- A second, non-httpOnly `ak_user` cookie carries **display-only** name/avatar/locale for instant first paint. Documented as untrusted; never read for authorization.

---

## 6. Caching strategy

| Layer | What | TTL / invalidation |
|---|---|---|
| CDN (Front Door) | Static assets, HLS segments, public CMS pages, certificate verification pages | Immutable hashed assets; 5 min for CMS |
| Next.js | RSC segment cache + `revalidateTag` per entity | Tag-based on mutation |
| BFF | Facet lists (categories, subjects, branches) | 60 s |
| Redis | Tenant resolution, permission grants (keyed by `pv`), feature flags, session, rate counters, exam timers | Explicit bust on write |
| Postgres | Materialized views for dashboards and leaderboards | Refreshed by scheduler (1–15 min by view) |
| Client | React Query with staleTime tuned per query class | Invalidate on mutation |

Rule: **never cache a permission decision longer than 60 s**, and always key it by `pv`.

---

## 7. Information architecture

### 7.1 Navigation model
One app; the sidebar is generated from a **navigation registry** where every entry declares
`{ href, label, icon, permission, featureFlag, scope }`. No role-name branching anywhere.

```
/(auth)         login · signup · oauth/callback · forgot · reset · invite/[token] · mfa · select-tenant
/(app)
  /                     → role-aware redirect to the right home
  /dashboard            role-scoped widget grid
  /courses              catalog · [slug] · builder · versions · approvals
  /learn/[courseId]     player · syllabus · notes · qna · resources
  /assessments          bank · papers · schedule · attempts · evaluate · analytics
  /assignments          list · [id] · submissions · grading
  /live                 calendar · sessions · [id] · recordings
  /batches              list · [id] · timetable · members · attendance
  /gradebook            grid · schemes · transcripts
  /students             directory · [id] (profile · progress · fees · attendance)
  /teachers             directory · [id] · performance
  /interviews           panels · schedule · scorecards · practice
  /placements           jobs · applications · drives · recruiters
  /crm                  leads · pipeline · enquiries · follow-ups
  /finance              invoices · payments · fee-plans · coupons · reports
  /hr                   employees · attendance · leave · payroll · documents
  /certificates         templates · issued · verify
  /reports              dashboards · builder · scheduled
  /cms                  pages · blog · events · forms · menus · seo
  /admin                users · roles · permissions · branding · domains · integrations · flags · audit · jobs · storage · webhooks · api-keys
  /settings             profile · security · sessions · notifications · preferences
  /parent               children · [id] progress · attendance · fees · messages
/verify/[serial]        PUBLIC certificate verification (no auth)
/(site)                 tenant public site rendered from CMS
```

### 7.2 Role → home mapping
| Role class | Landing |
|---|---|
| Student | `/dashboard` (learner grid) |
| Parent | `/parent` |
| Teacher / Assistant | `/dashboard` (teaching grid) |
| Course Creator / Content Writer / Video Creator | `/courses` |
| Exam Manager / Paper Creator | `/assessments` |
| Counsellor / Sales / Marketing | `/crm` |
| Finance | `/finance` |
| HR | `/hr` |
| Placement / Recruiter / Interviewer | `/placements` |
| Admin / Principal / Academic Head / Owner | `/dashboard` (management grid) |
| Super Admin | `/admin` (platform grid) |

### 7.3 URL conventions
Plural resources · stable ids in the path, filters in the query string (`?status=&page=&sort=`)
so every list view is shareable and back-button correct · `slug` for public/SEO pages, `id` for app pages.

---

## 8. Backend folder structure

```
apps/api/
├── src/
│   ├── main.ts                       # HTTP entrypoint
│   ├── worker.ts                     # BullMQ worker entrypoint (WORKER_QUEUES env selects)
│   ├── app.module.ts
│   ├── common/
│   │   ├── decorators/               # @CurrentUser @Tenant @RequirePermission @Public @Idempotent
│   │   ├── guards/                   # auth · tenant · permissions · feature-flag · quota
│   │   ├── interceptors/             # correlation · envelope · timing · audit
│   │   ├── filters/                  # exception → problem+json
│   │   ├── pipes/                    # zod validation
│   │   ├── pagination/               # cursor + offset helpers
│   │   └── events/                   # typed event bus
│   ├── config/                       # zod-validated env schema, fails fast in prod
│   ├── database/
│   │   ├── prisma.service.ts         # + tenant binding extension
│   │   ├── rls.ts
│   │   └── seed/
│   ├── infrastructure/               # ADAPTERS ONLY — the only place vendor SDKs may appear
│   │   ├── storage/                  # azure-blob | s3 | local
│   │   ├── mail/ sms/ whatsapp/ push/
│   │   ├── ai/                       # openai | azure-openai | anthropic + prompt registry
│   │   ├── search/                   # meilisearch | opensearch
│   │   ├── payments/                 # razorpay | stripe
│   │   ├── meeting/                  # zoom | meet | teams | jitsi
│   │   ├── media/                    # ffmpeg · packaging · captions
│   │   ├── plagiarism/ proctoring/
│   │   └── cache/ queue/ realtime/
│   ├── modules/
│   │   ├── identity/  tenancy/  authz/  audit/  notification/
│   │   ├── catalog/   content/  enrollment/  learning/
│   │   ├── assessment/ assignment/ live-class/ attendance/ gradebook/ certificate/
│   │   ├── interview/ placement/
│   │   ├── ai/ search/ analytics/ report/
│   │   ├── finance/ crm/ hr/ cms/
│   │   └── platform/                 # flags · jobs · storage · webhooks · api-keys · health
│   └── jobs/                         # queue definitions, processors, schedules
├── prisma/
│   ├── schema/                       # split by domain, merged by prisma
│   └── migrations/                   # committed, always
└── test/                             # integration + contract tests
```

**Every module folder:**
```
<module>/
  <module>.module.ts
  api/          controllers, route DTO mapping, OpenAPI decorators
  domain/       services, policies, state machines, pure logic (no Prisma import)
  data/         repositories (the only Prisma consumers)
  events/       emitted + handled event definitions
  jobs/         queue processors owned by this module
  __tests__/
```
Rule: `domain/` never imports Prisma; `api/` never imports a repository directly. This is what
makes extraction cheap and unit tests fast.

---

## 9. Frontend folder structure

```
apps/web/
├── src/
│   ├── app/
│   │   ├── (auth)/ (app)/ (site)/ verify/[serial]/
│   │   └── api/                      # BFF route handlers: session, proxy, upload signing, webhooks
│   ├── components/
│   │   ├── layout/                   # AppShell, Sidebar, Topbar, CommandPalette, TenantSwitcher
│   │   ├── data/                     # DataTable, FilterBuilder, BulkActionBar, SavedViews, VirtualList
│   │   ├── forms/                    # zod-resolver form primitives, ImportWizard, FileUpload
│   │   ├── media/                    # VideoPlayer, TranscriptPane, ChapterList, Uploader
│   │   ├── learning/                 # SyllabusTree, LessonShell, ProgressRing, NotesPanel
│   │   ├── assessment/               # QuestionRenderer(11 types), Palette, Timer, ResultReport
│   │   └── charts/                   # ChartContainer + typed chart primitives
│   ├── features/<module>/            # queries, mutations, schemas, hooks, feature components
│   ├── config/                       # navigation.ts, widgets.ts, permissions.ts, routes.ts
│   ├── lib/                          # api client, session, rbac matcher, format, i18n
│   ├── stores/                       # zustand: ui, player, exam-runtime, drafts
│   └── styles/
├── messages/                         # i18n catalogs: en-IN, en-US, hi-IN, ar (RTL)
└── e2e/                              # playwright
```

**State rules:** server data → React Query only (never mirrored into Zustand). Zustand holds
ephemeral UI, player state, exam runtime, and unsaved drafts. URL holds all list state
(filters, sort, page) so views are shareable.

---

## 10. Module-wise flow

### 10.1 Course authoring
`Create (blank/template/AI) → structure (modules/units/lessons, drag+keyboard reorder) →
attach content per lesson → set completion + drip rules → attach assessments/assignments →
preview as learner → submit for review → approval chain → publish (freeze version N) →
assign to batches → notify learners.`
Autosave every 2s (debounced), optimistic reorder with rollback, and a version diff at review.

### 10.2 Media ingestion
`Client requests a signed upload URL → chunked direct-to-storage upload → client confirms →
job: virus scan → ffprobe → HLS ladder transcode → thumbnails → captions (ASR) → chapters
(LLM over transcript) → publish renditions → lesson becomes playable.`
Every stage writes status to `media_assets.status` so the UI shows real progress, not a spinner.
Failure is retryable per stage; partial success is displayed honestly.

### 10.3 Exam attempt
`Eligibility check (enrollment + attendance rule + attempt count + window + access code) →
create attempt, snapshot the paper (questions frozen per attempt) → serve question set →
autosave answers every 10s (idempotent by `attemptId+questionId+revision`) → server-authoritative
timer in Redis with a DB backstop → submit (or auto-submit) → objective auto-eval → subjective to
the grading queue → publish result per release policy → item analytics recomputed nightly.`

### 10.4 Enrollment & payment
`Choose course → fee plan → invoice created (idempotency key) → gateway redirect → webhook
(signature verified, idempotent) → payment recorded → enrollment ACTIVE → welcome notification →
access granted.` A failed/abandoned payment leaves the enrollment `PENDING_PAYMENT` with a
retry CTA and a dunning schedule; nothing is ever half-granted.

### 10.5 Live class
`Schedule (conflict check) → provider adapter creates the meeting → reminders queued →
learner joins through our redirect (identity stamped) → provider webhooks stream join/leave →
attendance computed against the presence threshold → recording webhook → ingest into the media
pipeline → attach to the lesson → notify.`

### 10.6 Lead to enrollment
`Capture (form/API/import/call) → dedupe → assign by rule → pipeline stages with tasks →
counselling activities → application → fee plan → payment → student + parent provisioning →
batch allocation → onboarding checklist.`

### 10.7 Certificate issuance
`Completion criteria met (event) → eligibility re-verified server-side → render template with
merge fields → PDF sign → serial + QR + content hash stored → notify learner → public
verification page live.`

---

## 11. Sequence diagrams

### 11.1 Login (email + password + MFA)
```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant N as Next BFF
  participant A as API /auth
  participant D as Postgres
  participant R as Redis
  B->>N: POST /api/auth/login {email, password}
  N->>A: POST /v1/auth/login (+tenant host)
  A->>D: find user + identity, verify Argon2id
  alt locked or invalid
    A->>D: increment failures, audit
    A-->>N: 401 (generic message)
  else valid, MFA required
    A->>R: store mfa_challenge (5m)
    A-->>N: 200 {mfaRequired, challengeId}
    B->>N: POST /api/auth/mfa {challengeId, code}
    N->>A: verify TOTP
  end
  A->>D: create session, refresh token family
  A->>R: cache permission set keyed by pv
  A-->>N: {access, refresh, user, permissions}
  N->>B: Set-Cookie ak_session (httpOnly) + ak_user (display-only)
  N-->>B: 200 redirect to role home
```

### 11.2 Video upload → playable
```mermaid
sequenceDiagram
  autonumber
  participant T as Teacher
  participant N as BFF
  participant A as API
  participant S as Object storage
  participant Q as BullMQ
  participant M as Media worker
  T->>N: request upload (filename, size, type)
  N->>A: POST /v1/media/uploads
  A->>A: quota + type checks
  A->>S: create signed multipart URL
  A-->>T: {uploadId, urls}
  T->>S: PUT chunks (resumable, progress)
  T->>A: POST /v1/media/uploads/:id/complete
  A->>Q: enqueue media.process
  Q->>M: job
  M->>S: scan → probe → transcode HLS → thumbs
  M->>A: ASR → captions → chapters (AI)
  M->>A: PATCH asset status=READY (+renditions)
  A-->>T: realtime (Socket.IO) status updates
```

### 11.3 Exam attempt with disconnect
```mermaid
sequenceDiagram
  autonumber
  participant S as Student
  participant A as API
  participant R as Redis
  participant D as Postgres
  S->>A: POST /v1/assessments/:id/attempts
  A->>A: eligibility (enrollment, window, attempts, attendance rule)
  A->>D: create attempt + snapshot paper
  A->>R: SET timer:attempt:<id> deadline
  A-->>S: {attemptId, questions, serverNow, deadline}
  loop every 10s
    S->>A: PUT /attempts/:id/answers (idempotent revision)
    A->>D: upsert answer
  end
  Note over S: network drops
  S->>A: GET /attempts/:id (resume)
  A->>R: remaining = deadline - now
  A-->>S: saved answers + remaining time
  S->>A: POST /attempts/:id/submit
  A->>D: freeze, auto-evaluate objective
  A->>D: queue subjective for manual/AI grading
  A-->>S: result per release policy
```

### 11.4 Payment webhook (idempotent)
```mermaid
sequenceDiagram
  autonumber
  participant G as Gateway
  participant A as API /webhooks/payments
  participant D as Postgres
  G->>A: POST event (signed)
  A->>A: verify HMAC signature
  A->>D: INSERT webhook_events (provider, event_id) ON CONFLICT DO NOTHING
  alt already processed
    A-->>G: 200 (no-op)
  else new
    A->>D: tx: record payment → settle invoice → activate enrollment
    A->>A: emit payment.succeeded → notify + audit
    A-->>G: 200
  end
```

### 11.5 Permission check with revocation
```mermaid
sequenceDiagram
  participant C as Controller
  participant G as PermissionsGuard
  participant R as Redis
  participant Z as Authz service
  C->>G: @RequirePermission('assess.attempt.evaluate')
  G->>G: read pv from JWT
  G->>R: GET perms:<user>:<tenant>:<pv>
  alt hit
    R-->>G: grants
  else miss / pv stale
    G->>Z: resolve effective grants (roles → scope → overrides → delegation)
    Z-->>G: grants (+current pv)
    G->>R: SETEX 60s
  end
  G->>G: match key against grants incl. wildcards; DENY wins
  G-->>C: allow | 403 (+ sampled decision audit)
```

---

## 12. Activity diagrams

### 12.1 Course approval
```mermaid
flowchart TD
  A[Author edits draft] --> B{Submit for review?}
  B -- no --> A
  B -- yes --> C[Status: IN_REVIEW · lock edits]
  C --> D[Reviewer opens version diff]
  D --> E{Decision}
  E -- Request changes --> F[Comments recorded] --> A
  E -- Reject --> G[Status: DRAFT · notify author]
  E -- Approve --> H{More approvers in chain?}
  H -- yes --> D
  H -- no --> I[Status: APPROVED]
  I --> J{Publish now or schedule?}
  J -- now --> K[Freeze version N · PUBLISHED]
  J -- schedule --> L[Job at T] --> K
  K --> M[Index for search · notify batches · audit]
```

### 12.2 Assignment submission → grade
```mermaid
flowchart TD
  A[Student opens assignment] --> B{Before deadline?}
  B -- no --> C{Late policy}
  C -- blocked --> D[Read-only + request extension]
  C -- penalized --> E[Warn penalty %]
  B -- yes --> E2[Upload files / text / repo]
  E --> E2
  E2 --> F[Virus scan + type check]
  F -- fail --> G[Reject with reason]
  F -- pass --> H[Submission recorded]
  H --> I{Plagiarism enabled?}
  I -- yes --> J[Similarity report]
  I -- no --> K[Grading queue]
  J --> K
  K --> L{AI assist enabled?}
  L -- yes --> M[Draft rubric scores + feedback]
  L -- no --> N[Blank rubric]
  M --> O[Teacher reviews · edits · confirms]
  N --> O
  O --> P[Grade → gradebook · notify · audit]
```

### 12.3 Tenant provisioning
```mermaid
flowchart TD
  A[Super admin: new tenant] --> B[Create tenant + plan + quotas]
  B --> C[Seed system roles + permission catalog]
  C --> D[Create owner user + invitation]
  D --> E{Custom domain?}
  E -- yes --> F[Create DNS TXT challenge] --> G[Verify + issue TLS]
  E -- no --> H[Assign slug subdomain]
  G --> I[Branding wizard]
  H --> I
  I --> J[Import staff/students - dry run first]
  J --> K[Connect payment gateway]
  K --> L[Tenant ACTIVE · welcome email · audit]
  B -. any step fails .-> X[Report the failed step honestly · retry that step only]
```

---

## 13. State diagrams

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> IN_REVIEW: submit
  IN_REVIEW --> DRAFT: changes requested / rejected
  IN_REVIEW --> APPROVED: all approvers approve
  APPROVED --> PUBLISHED: publish (freeze version)
  PUBLISHED --> DRAFT: edit (creates version N+1)
  PUBLISHED --> ARCHIVED: archive
  ARCHIVED --> PUBLISHED: restore
  ARCHIVED --> [*]
  note right of PUBLISHED: Course lifecycle. Published versions are immutable.
```

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT
  PENDING_PAYMENT --> ACTIVE: payment succeeded / admin grant
  PENDING_PAYMENT --> CANCELLED: expired / abandoned
  ACTIVE --> SUSPENDED: overdue installment / policy breach
  SUSPENDED --> ACTIVE: dues cleared
  ACTIVE --> COMPLETED: completion criteria met
  ACTIVE --> EXPIRED: validity window ended
  COMPLETED --> [*]
  note right of COMPLETED: Enrollment lifecycle → triggers certificate eligibility.
```

```mermaid
stateDiagram-v2
  [*] --> NOT_STARTED
  NOT_STARTED --> IN_PROGRESS: first heartbeat
  IN_PROGRESS --> PAUSED: disconnect / leave
  PAUSED --> IN_PROGRESS: resume (exact position)
  IN_PROGRESS --> COMPLETED: threshold met (view % / quiz pass / submit)
  COMPLETED --> [*]
  note right of PAUSED: Lesson progress. Offline events queue and replay in order.
```

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> IN_PROGRESS: started
  IN_PROGRESS --> IN_PROGRESS: autosave
  IN_PROGRESS --> SUBMITTED: submit
  IN_PROGRESS --> AUTO_SUBMITTED: timer expired
  SUBMITTED --> EVALUATING
  AUTO_SUBMITTED --> EVALUATING
  EVALUATING --> EVALUATED: objective auto + subjective graded
  EVALUATED --> PUBLISHED: release policy
  EVALUATED --> REGRADED: key correction / appeal
  REGRADED --> PUBLISHED
  IN_PROGRESS --> VOIDED: integrity violation
  PUBLISHED --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> UPLOADING
  UPLOADING --> SCANNING: upload complete
  SCANNING --> QUARANTINED: infected
  SCANNING --> PROCESSING: clean
  PROCESSING --> TRANSCODING
  TRANSCODING --> CAPTIONING
  CAPTIONING --> READY
  PROCESSING --> FAILED
  TRANSCODING --> FAILED
  FAILED --> PROCESSING: retry stage
  READY --> ARCHIVED: retention policy
```

---

## 14. Class diagrams (domain model)

### 14.1 Learning core
```mermaid
classDiagram
  class Tenant { +UUID id; +String slug; +String name; +Plan plan; +Json settings }
  class User { +UUID id; +String email; +String phone; +String name; +Locale locale }
  class Membership { +UUID id; +UUID tenantId; +UUID userId; +Status status }
  class Program { +UUID id; +String title; +Int durationMonths }
  class Course { +UUID id; +String title; +String slug; +Level level; +Money price; +Status status; +Int currentVersion }
  class CourseVersion { +UUID id; +Int version; +Json snapshot; +DateTime publishedAt }
  class CourseModule { +UUID id; +String title; +Int order }
  class Unit { +UUID id; +String title; +Int order }
  class Lesson { +UUID id; +String title; +Int order; +ContentType type; +Json releaseRule; +Json completionRule }
  class ContentItem { +UUID id; +ContentType type; +UUID mediaAssetId; +Json payload }
  class Batch { +UUID id; +String name; +Date startsAt; +Date endsAt; +Int capacity }
  class Enrollment { +UUID id; +UUID userId; +UUID courseId; +UUID batchId; +Int version; +Status status; +Decimal progress }
  class LessonProgress { +UUID id; +UUID enrollmentId; +UUID lessonId; +Int seconds; +Decimal percent; +Status status }
  Tenant "1" o-- "*" Membership
  User "1" o-- "*" Membership
  Program "1" o-- "*" Course
  Course "1" o-- "*" CourseVersion
  Course "1" *-- "*" CourseModule
  CourseModule "1" *-- "*" Unit
  Unit "1" *-- "*" Lesson
  Lesson "1" *-- "1" ContentItem
  Course "1" o-- "*" Batch
  Enrollment "*" --> "1" Course
  Enrollment "*" --> "0..1" Batch
  Enrollment "1" o-- "*" LessonProgress
```

### 14.2 Assessment
```mermaid
classDiagram
  class QuestionBank { +UUID id; +String name; +UUID subjectId }
  class Question { +UUID id; +QType type; +String stem; +Difficulty difficulty; +Int bloom; +Decimal marks; +Decimal negativeMarks; +Int version }
  class QuestionOption { +UUID id; +String text; +Boolean isCorrect; +String rationale }
  class Assessment { +UUID id; +AType type; +Json rules; +DateTime opensAt; +DateTime closesAt; +Int attemptsAllowed }
  class Blueprint { +UUID id; +Json spec }
  class AssessmentQuestion { +UUID id; +Int order; +Decimal marks }
  class Attempt { +UUID id; +UUID userId; +Status status; +DateTime startedAt; +DateTime deadline; +Decimal score }
  class AttemptAnswer { +UUID id; +Json response; +Decimal awarded; +Boolean flagged; +Int revision }
  class Evaluation { +UUID id; +Evaluator by; +Decimal score; +String feedback; +Boolean aiAssisted }
  QuestionBank "1" o-- "*" Question
  Question "1" *-- "*" QuestionOption
  Assessment "1" o-- "0..1" Blueprint
  Assessment "1" o-- "*" AssessmentQuestion
  AssessmentQuestion "*" --> "1" Question
  Assessment "1" o-- "*" Attempt
  Attempt "1" *-- "*" AttemptAnswer
  AttemptAnswer "1" o-- "*" Evaluation
```

### 14.3 Authorization
```mermaid
classDiagram
  class Permission { +String key; +String module; +String resource; +String action; +Boolean isSystem }
  class Role { +UUID id; +UUID tenantId; +String key; +String name; +Boolean isSystem }
  class RolePermission { +UUID roleId; +String permissionKey }
  class UserRole { +UUID userId; +UUID roleId; +ScopeType scopeType; +UUID scopeId }
  class PermissionOverride { +UUID userId; +String permissionKey; +Effect effect; +DateTime expiresAt; +String reason }
  class Delegation { +UUID fromUserId; +UUID toUserId; +String permissionKey; +DateTime startsAt; +DateTime endsAt }
  class OrgUnit { +UUID id; +UUID parentId; +OrgUnitType type; +String name }
  Role "1" o-- "*" RolePermission
  RolePermission "*" --> "1" Permission
  Role "1" o-- "*" UserRole
  UserRole "*" --> "0..1" OrgUnit : scopeId
  PermissionOverride "*" --> "1" Permission
  Delegation "*" --> "0..1" Permission
```

---

## 15. Integration architecture

| Integration | Interface | Primary | Fallback | Failure mode |
|---|---|---|---|---|
| Storage | `StorageProvider` | Azure Blob | S3/R2, MinIO, local disk | Upload disabled, reads from CDN cache |
| Email | `MailProvider` | Azure Comm. Services | Resend / Brevo / Mailpit | Queued, retried, DLQ visible in admin |
| SMS / WhatsApp | `MessagingProvider` | Meta Cloud API + SMS gateway | Log-only sink | Falls back to email channel |
| Payments | `PaymentProvider` | Razorpay | Stripe | Manual/offline payment recording stays available |
| Meeting | `MeetingProvider` | Zoom | Meet, Teams, Jitsi | Jitsi always available (self-hostable) |
| AI | `AiProvider` | Azure OpenAI | OpenAI, Anthropic, local | Feature hidden; learning never blocked |
| Search | `SearchProvider` | Meilisearch | Postgres full-text | Degraded search with a visible notice |
| Plagiarism | `PlagiarismProvider` | vendor | none | Submission accepted, check marked pending |
| Proctoring | `ProctoringProvider` | vendor | browser-signal-only mode | Exam proceeds with reduced integrity signals |
| Video source | `ExternalVideoProvider` | YouTube Data API | oEmbed | Manual metadata entry |

**Webhooks out:** signed with HMAC-SHA256, timestamped, retried with exponential backoff up to
24h, with a delivery log and manual replay.
**Webhooks in:** signature verified, stored by `(provider, event_id)` for idempotency, processed
in a transaction, always answered 200 once persisted.

---

## 16. Realtime architecture

Socket.IO, namespaced `/t/<tenantId>`, rooms per user, per batch, per live session, per media
job. Auth on connect via the same JWT; permission re-checked per room join. Used for:
notification badges, media processing status, live class presence and polls, exam invigilator
view, collaborative grading locks. Redis adapter for horizontal scale. Every realtime feature
degrades to polling — nothing is realtime-only.

---

## 17. Error handling & API envelope

All responses share one envelope; errors follow RFC 7807 `application/problem+json`:
```jsonc
// success
{ "data": {...}, "meta": { "requestId": "...", "cursor": {...} } }
// error
{ "type": "https://docs.akechi.com/errors/quota-exceeded", "title": "Storage quota exceeded",
  "status": 402, "detail": "Tenant storage limit of 500 GB reached.",
  "code": "QUOTA_EXCEEDED", "requestId": "...", "errors": [{ "field": "file", "message": "..." }] }
```
Rules: 401 = not authenticated · 403 = authenticated, not permitted · 404 = not found **or**
feature disabled **or** other tenant's resource · 409 = idempotency/version conflict ·
422 = validation · 429 = rate limit (with `Retry-After`). Never leak whether a resource exists
in another tenant.

---

## 18. Architecture Decision Records

ADRs live in `docs/adr/NNNN-title.md`. Ship-blocking decisions already recorded implicitly here
and to be written up before Epic 0 closes:
`0001` modular monolith · `0002` shared-schema multi-tenancy with RLS · `0003` BFF cookie auth ·
`0004` permission key convention `module.resource.action` · `0005` storage/AI/payment adapters ·
`0006` Meilisearch first · `0007` Prisma migrations only · `0008` versioned immutable course
content · `0009` server-authoritative exam timer · `0010` JSONB custom fields from day one.
