# 00 — MASTER DOCUMENT · Akechi Lms

**The single source of truth for the design.** Everything else in `docs/` expands a section of
this file.
Version 1.0 · written 2026-07-22 · Status: **built — all five phases (E0–E28) have shipped**

> This document describes the product as designed. For what is *actually built* — including the
> handful of things designed here and deliberately not built (Terraform, a CD pipeline, payment
> and meeting integrations, rate limiting, telemetry export) — read
> [`12-PROGRESS-TRACKER.md`](12-PROGRESS-TRACKER.md), and
> [`16-PRODUCTION-SETUP.md`](16-PRODUCTION-SETUP.md) §7 for the deployment-relevant subset.
> Where the two disagree, the tracker is right and this file is aspiration.

---

## 0. How to read this

| If you are… | Read |
|---|---|
| Joining cold (human or AI) | `MEMORY.md` → this file → `12-PROGRESS-TRACKER.md` |
| A product manager | `01-BRD`, `02-SRS`, `10-ROADMAP` |
| A backend engineer | `03-ARCHITECTURE`, `04-DATABASE`, `05-API`, `06-RBAC`, `11-IMPLEMENTATION-APPROACH` |
| A frontend engineer | `03-ARCHITECTURE` §7, `07-UIUX`, `05-API`, `06-RBAC` |
| DevOps / SRE | `08-INFRA-DEVOPS` |
| QA | `09-TESTING-QA`, `02-SRS` |
| Leadership | §1–§4 of this file, `10-ROADMAP` |

### Coverage map — where each requested deliverable lives

| # | Deliverable | Location |
|---|---|---|
| 1 | BRD | `01-BRD.md` |
| 2 | SRS | `02-SRS.md` |
| 3 | Functional requirements | `02-SRS.md` §3 |
| 4 | Non-functional requirements | `02-SRS.md` §4 |
| 5 | User stories | `02-SRS.md` §5 |
| 6 | Personas | `01-BRD.md` §5 |
| 7 | Journey maps | `01-BRD.md` §6 |
| 8 | Information architecture | `03-ARCHITECTURE.md` §7 |
| 9 | Database design | `04-DATABASE.md` |
| 10 | ER diagram | `04-DATABASE.md` §3 (Mermaid) |
| 11 | API documentation | `05-API.md` |
| 12 | Backend folder structure | `03-ARCHITECTURE.md` §8 |
| 13 | Frontend folder structure | `03-ARCHITECTURE.md` §9 |
| 14 | Azure deployment | `08-INFRA-DEVOPS.md` §2 |
| 15 | DevOps pipeline | `08-INFRA-DEVOPS.md` §5 |
| 16 | Docker | `08-INFRA-DEVOPS.md` §4 |
| 17 | Terraform | `08-INFRA-DEVOPS.md` §3 |
| 18 | Security design | `08-INFRA-DEVOPS.md` §7 |
| 19 | UI wireframes | `07-UIUX.md` §6 |
| 20 | Dashboard designs | `07-UIUX.md` §7 |
| 21 | Mobile responsive design | `07-UIUX.md` §8 |
| 22 | Role matrix | `06-RBAC.md` §2 |
| 23 | Permission matrix | `06-RBAC.md` §5 |
| 24 | Module-wise flow | `03-ARCHITECTURE.md` §10 |
| 25 | Sequence diagrams | `03-ARCHITECTURE.md` §11 |
| 26 | Activity diagrams | `03-ARCHITECTURE.md` §12 |
| 27 | State diagrams | `03-ARCHITECTURE.md` §13 |
| 28 | Class diagrams | `03-ARCHITECTURE.md` §14 |
| 29 | Testing strategy | `09-TESTING-QA.md` §1 |
| 30 | QA test cases | `09-TESTING-QA.md` §5 |
| 31 | Roadmap | `10-ROADMAP.md` §1 |
| 32 | Sprint planning | `10-ROADMAP.md` §3 |
| 33 | Estimation | `10-ROADMAP.md` §4 |
| 34 | Team structure | `10-ROADMAP.md` §5 |
| 35 | Cost estimation | `10-ROADMAP.md` §6 |
| 36 | Future AI features | `13-AI-AND-FUTURE.md` §4 |
| 37 | White-label strategy | `13-AI-AND-FUTURE.md` §5 |
| 38 | SaaS architecture | `13-AI-AND-FUTURE.md` §6 |
| 39 | Multi-tenant design | `03-ARCHITECTURE.md` §4 |
| 40 | Production-ready architecture | `03-ARCHITECTURE.md` (whole) + `08-INFRA-DEVOPS.md` |

---

## 1. Executive summary

Akechi Lms is a **single-backend, single-database, single-frontend** multi-tenant learning
platform. It replaces the fragmented stack most institutes run today (Moodle + Zoom + Google
Forms + Excel + WhatsApp + a payments link) with one system that handles the whole lifecycle:
**lead → admission → enrollment → learning → assessment → certification → placement**, with
finance, HR, CRM and analytics attached.

**The three bets that differentiate it:**

1. **AI-native content pipeline.** A teacher pastes a YouTube URL or uploads a video and gets
   back a transcript, chapters, notes, flashcards, an MCQ set and a summary — reviewable and
   editable, never auto-published. Content creation time drops from days to minutes.
2. **Assessment + interview depth.** A real question-bank engine (11 question types, blueprints,
   randomization, negative marking, proctoring hooks, item analytics) plus an interview module
   that coaching institutes and placement cells currently have no product for.
3. **Premium UX at Moodle's scope.** Command palette, keyboard shortcuts, dark mode, WCAG 2.2 AA,
   360px-first — the reason a decision-maker switches.

**Deployment shape:** `app.akechi.com` (or `<tenant>.akechi.com` / custom domain) served by one
Next.js app; `api.akechi.com` served by one NestJS app; one Azure PostgreSQL Flexible Server.
Role determines the dashboard, not the deployment.

**Non-goals for v1:** native mobile apps (PWA instead), payroll processing (records only,
no statutory filing), building our own video conferencing (integrate Zoom/Meet/Teams/Jitsi),
building our own transcoding cluster (FFmpeg worker → Azure Media/CDN).

---

## 2. Scope — the module catalog

23 functional modules. Each maps to one NestJS module, one permission namespace, one docs
section, and one epic in the roadmap.

| # | Module | Perm namespace | Purpose | Phase |
|---|---|---|---|---|
| 1 | Identity & Access | `identity.*` | Login, OAuth, OTP, MFA, sessions, invitations, SCIM | P1 |
| 2 | Tenancy & Org | `tenant.*` | Tenants, orgs, branches, domains, branding, plans | P1 |
| 3 | Authorization | `authz.*` | Roles, permissions, scopes, overrides, delegation | P1 |
| 4 | Audit & Compliance | `audit.*` | Immutable log, change diffs, retention, DSR | P1 |
| 5 | Notifications | `notify.*` | Email/SMS/push/WhatsApp/in-app, templates, digests | P2 |
| 6 | Catalog & Courses | `course.*` | Program→Course→Module→Unit→Lesson, versions, approval | P2 |
| 7 | Content & Media | `content.*` | Uploads, transcoding, YouTube/Vimeo embed, captions, DRM | P2 |
| 8 | Enrollment & Batches | `enroll.*` | Enrollments, cohorts, schedules, prerequisites, waitlists | P2 |
| 9 | Learning Delivery | `learn.*` | Player, progress, notes, bookmarks, resume, offline queue | P2 |
| 10 | Assessment Engine | `assess.*` | Question bank, papers, attempts, evaluation, analytics | P3 |
| 11 | Assignments | `assign.*` | Assignments, rubrics, submissions, plagiarism, grading | P3 |
| 12 | Live Classes | `live.*` | Zoom/Meet/Teams/Jitsi, attendance, recordings | P3 |
| 13 | Gradebook & Attendance | `grade.*`, `attend.*` | Grade schemes, transcripts, attendance registers | P3 |
| 14 | Certificates | `cert.*` | Templates, issuance, QR/public verification, signatures | P3 |
| 15 | Interview & Placement | `interview.*`, `placement.*` | Panels, scorecards, AI interview, recruiter access | P4 |
| 16 | AI Services | `ai.*` | Generation, tutor, grading assist, transcription, TTS | P2→P5 |
| 17 | Search | `search.*` | Global search, typeahead, permission-trimmed results | P2 |
| 18 | Analytics & Reports | `report.*` | Dashboards, report builder, exports, predictions | P4 |
| 19 | Finance & Billing | `finance.*` | Fees, invoices, gateways, coupons, refunds, GST, subs | P3 |
| 20 | CRM & Admissions | `crm.*` | Leads, enquiries, follow-ups, counselling, pipeline | P4 |
| 21 | HR | `hr.*` | Employees, attendance, leave, payroll records, docs | P5 |
| 22 | CMS & Marketing site | `cms.*` | Blogs, pages, events, FAQ, SEO, forms | P4 |
| 23 | Platform Ops | `platform.*` | Feature flags, jobs, storage, webhooks, API keys, health | P2→P4 |

---

## 3. Architecture at a glance

```mermaid
flowchart TB
  subgraph Client
    B[Browser / PWA<br/>Next.js 15 RSC]
  end
  subgraph Edge
    FD[Azure Front Door<br/>WAF + CDN + TLS]
  end
  subgraph Web["Next.js app (app.akechi.com)"]
    RSC[Server Components]
    BFF["/app/api/* BFF proxy<br/>httpOnly cookie → JWT"]
  end
  subgraph API["NestJS modular monolith (api.akechi.com)"]
    GW[Global guards: authN → tenant → authZ → rate limit]
    MODS[23 feature modules]
    INFRA["Adapters: storage | mail | ai | search | payments | meeting"]
  end
  subgraph Data
    PG[(PostgreSQL 16<br/>RLS by tenant_id)]
    RD[(Redis<br/>cache · sessions · BullMQ)]
    BLOB[(Blob / S3<br/>media + documents)]
    MS[(Meilisearch)]
  end
  subgraph Workers
    W1[Media worker<br/>FFmpeg · captions]
    W2[AI worker]
    W3[Notification worker]
    W4[Report / export worker]
  end
  B --> FD --> RSC --> BFF --> GW --> MODS --> PG
  MODS --> RD
  INFRA --> BLOB & MS
  MODS -- enqueue --> RD
  RD --> W1 & W2 & W3 & W4
  W1 --> BLOB
  W2 --> PG
```

**Why a modular monolith, not microservices.** One product team, one database, one
transaction boundary. Every module is a NestJS module with its own controller/service/repo
and communicates through an in-process event bus with typed contracts — the *same* contracts
that would travel over a broker. If a module ever needs to split out (media transcoding is the
likely first), the seam already exists. We pay no distributed-systems tax before we have the
traffic that justifies it. See `03-ARCHITECTURE.md` §2 for the full rationale and the
extraction playbook.

---

## 4. Multi-tenancy in one page

- **Model:** shared database, shared schema, `tenant_id UUID NOT NULL` on every tenant-owned
  table, enforced by **PostgreSQL Row-Level Security** using `SET LOCAL app.tenant_id` per
  request/transaction.
- **Resolution order:** custom domain → `<slug>.akechi.com` subdomain → JWT `tid` claim →
  explicit tenant switch (for users who belong to several).
- **Isolation layers (defence in depth):** ① RLS policy ② Prisma client extension asserting a
  `tenantId` predicate ③ service-layer context object ④ integration tests that attempt
  cross-tenant reads and must get 404.
- **Per tenant:** branding (logo, colors, fonts, email templates, certificate templates),
  domain, plan + feature flags, roles, storage quota, locale/timezone/currency, data-retention
  policy.
- **Escape hatch:** a tenant that outgrows shared hosting (or has a residency requirement)
  moves to a **dedicated database** — same code path, different connection string resolved
  from a tenant→shard map. Designed for now, built in Phase 5.

---

## 5. The 25 user roles

Roles are **per tenant** and fully customizable; these ship as system templates.

**Platform:** Super Admin · Support Executive (platform)
**Organization:** Organization Owner · Institute Admin · Principal · Vice Principal · Academic Head
**Teaching:** Teacher · Assistant Teacher · Course Creator · Content Writer · Video Creator
**Assessment:** Exam Manager · Question Paper Creator · Interviewer
**Learner side:** Student · Parent · Guest User
**Business:** Counsellor · HR · Placement Officer · Recruiter · Finance Manager · Receptionist · Marketing · Sales

Full capability matrix in `06-RBAC.md`. Rule: a role is a **named bundle of permission keys**
plus a **scope** (`GLOBAL | ORG | TENANT | BRANCH | DEPARTMENT | COURSE | BATCH | RECORD`).
Nothing in the code branches on a role *name* — only on permissions.

---

## 6. Data model summary

**~265 tables across 23 domains.** Full listing and Mermaid ER diagrams in `04-DATABASE.md`.

| Domain | Tables | Anchor entities |
|---|---:|---|
| Tenancy & org | 14 | `tenants`, `organizations`, `branches`, `tenant_domains`, `tenant_branding` |
| Identity | 18 | `users`, `user_identities`, `sessions`, `invitations`, `mfa_factors` |
| Authorization | 12 | `roles`, `permissions`, `role_permissions`, `user_roles`, `permission_overrides` |
| Catalog & course | 24 | `programs`, `courses`, `course_versions`, `modules`, `units`, `lessons` |
| Content & media | 19 | `media_assets`, `media_renditions`, `captions`, `chapters`, `transcripts` |
| Enrollment | 13 | `enrollments`, `batches`, `batch_members`, `waitlists`, `prerequisites` |
| Progress | 9 | `lesson_progress`, `course_progress`, `bookmarks`, `learner_notes` |
| Assessment | 28 | `question_banks`, `questions`, `question_options`, `assessments`, `attempts` |
| Assignment | 11 | `assignments`, `submissions`, `rubrics`, `rubric_scores`, `plagiarism_reports` |
| Live class | 10 | `live_sessions`, `session_attendance`, `recordings`, `polls` |
| Gradebook | 9 | `grade_schemes`, `grade_items`, `grades`, `transcripts` |
| Attendance | 7 | `attendance_registers`, `attendance_records`, `holidays` |
| Certificates | 6 | `certificate_templates`, `certificates`, `verifications` |
| Interview & placement | 14 | `interviews`, `interview_rounds`, `scorecards`, `job_posts`, `applications` |
| AI | 9 | `ai_jobs`, `ai_generations`, `ai_conversations`, `ai_usage` |
| Notifications | 10 | `notification_templates`, `notifications`, `preferences`, `digests` |
| Finance | 22 | `fee_plans`, `invoices`, `payments`, `coupons`, `refunds`, `subscriptions` |
| CRM | 13 | `leads`, `enquiries`, `activities`, `pipelines`, `call_logs` |
| HR | 15 | `employees`, `leave_requests`, `payroll_runs`, `employee_documents` |
| CMS | 11 | `pages`, `posts`, `menus`, `forms`, `form_submissions` |
| Search & analytics | 8 | `saved_views`, `report_definitions`, `report_runs`, `dashboards` |
| Platform | 14 | `feature_flags`, `webhooks`, `api_keys`, `jobs`, `storage_objects` |
| Audit & compliance | 9 | `audit_logs`, `login_logs`, `dsr_requests`, `retention_policies` |

Conventions: UUIDv7 PKs · `tenant_id` everywhere · `created_at/updated_at/deleted_at` ·
`created_by/updated_by` · monetary integers + currency · JSONB `custom_fields` with GIN index
on every major entity (custom fields designed in from day one, not retrofitted) · list tables
partitioned by month where they grow unbounded (`audit_logs`, `notifications`, `lesson_progress`).

---

## 7. Delivery plan summary

| Phase | Weeks | Theme | Exit criteria |
|---|---|---|---|
| **P0** | 1–2 | Foundation | Monorepo, CI, Docker, Terraform skeleton, design system seed |
| **P1** | 3–8 | Trust layer | Tenancy + identity + RBAC + audit. No unauthorized API access. RLS proven by test. |
| **P2** | 9–18 | Core LMS | Courses, content, media pipeline, enrollment, player, progress, search, notifications, AI content v1 |
| **P3** | 19–28 | Teach & assess | Assessments, assignments, live classes, gradebook, attendance, certificates, fees & payments |
| **P4** | 29–38 | Business layer | CRM/admissions, analytics & report builder, CMS, interview & placement, webhooks |
| **P5** | 39–52 | Scale & suite | HR, advanced AI, proctoring, multi-region, marketplace, mobile PWA parity, SOC 2 prep |

Team: 20 engineers across 6 squads. Detailed sprints, estimates, staffing and cost in
`10-ROADMAP.md`.

---

## 8. Risk register (top 10)

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | RBAC retrofitted late → every module rewritten | Critical | Epic 1 before any feature module; lint rule from day one |
| 2 | Media pipeline cost/complexity underestimated | High | Adapter + queue from day one; start with FFmpeg worker + CDN, not Media Services |
| 3 | AI cost per tenant unbounded | High | Per-tenant token budgets, `ai_usage` metering, caching, cheap-model routing |
| 4 | Multi-tenant data leak | Critical | RLS + Prisma extension + cross-tenant negative tests in CI |
| 5 | Scope creep from 23 modules | High | Phase gates; ModuleStub instead of half-built features |
| 6 | Exam integrity (cheating) undermines credibility | High | Proctoring hooks, randomization, item analytics, attempt telemetry from P3 |
| 7 | Live-class vendor lock-in | Medium | `MeetingProvider` interface; Jitsi as the free fallback |
| 8 | Payment gateway / GST compliance per region | Medium | `PaymentProvider` adapter; tax rules in a table, not code |
| 9 | Performance at 10k concurrent learners in one exam | High | Load test in P3; read replicas; attempt writes batched; Redis-backed timers |
| 10 | Custom fields retrofit | High | JSONB `custom_fields` + metadata tables designed in P2, shipped P4 |

---

## 9. Success metrics

**Product:** course completion rate ≥ 55% · median time-to-publish a course < 2h with AI
assist · teacher weekly active ≥ 70% · learner D30 retention ≥ 45%.
**Platform:** API p95 < 300ms · video start time p95 < 2s · uptime 99.9% · zero cross-tenant
incidents · WCAG 2.2 AA on 100% of shipped screens.
**Business:** tenant onboarding < 1 day self-serve · gross margin ≥ 75% at 10k MAU per tenant.

---

## 10. Open decisions (need an owner before the phase they block)

| Decision | Blocks | Default if unresolved |
|---|---|---|
| Video DRM required for v1? | P2 media | No — signed URLs + watermark only |
| Proctoring: build vs integrate | P3 assessment | Integrate (adapter), build later |
| Payment gateway per region (Razorpay/Stripe) | P3 finance | Adapter with Razorpay first (India-first GTM) |
| WhatsApp provider (Meta Cloud API vs aggregator) | P2 notifications | Meta Cloud API direct |
| Mobile: PWA only vs React Native in P5 | P5 | PWA only |
| SCORM/xAPI support | P3 content | xAPI statements out; SCORM import deferred to P5 |
