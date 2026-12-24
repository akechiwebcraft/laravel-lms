# MEMORY.md — Akechi Lms Project Context

> **Read this first.** This file is the cold-start briefing for any human or AI agent
> joining this project. It answers: what are we building, what decisions are locked,
> where is everything, and what is the current state.
> Last updated: 2026-07-28 · Phase: **P5 complete — the build is feature-complete against the
> roadmap and is being prepared for its first deployment**

---

## 1. What we are building

**Akechi Lms** — a production-grade, multi-tenant, AI-first **Enterprise Learning
Management System**. Benchmark bar: Coursera, Udemy Business, Canvas LMS, Google
Classroom, Moodle Enterprise, BYJU'S, Pluralsight. It must feel *premium* — Linear /
Notion / Stripe class UI — not Moodle-class.

**Target customers:** schools, colleges, universities, coaching institutes, skill-training
companies, corporate L&D. Physical, online, and hybrid delivery all supported.

**Shape of the product:** ONE backend, ONE database, ONE frontend application.
Many tenants (institutes). Many roles. Role-based dashboards after a single login.

---

## 2. Locked architectural decisions

These are decided. Do not re-litigate them without an explicit ADR
(`docs/adr/`) and the user's sign-off.

| Decision | Choice | Why |
|---|---|---|
| Frontend | **Next.js 15 (App Router) + TypeScript + Tailwind + shadcn/ui** | RSC streaming, one app, role-based routing |
| Client state | **React Query** (server state) + **Zustand** (UI state) | No Redux |
| Backend | **NestJS (single modular monolith) + Prisma** | Single `/api`, modules not microservices |
| Database | **PostgreSQL 16, single database, shared schema** | `tenant_id` on every tenant-owned table + RLS |
| Multi-tenancy | **Shared DB / shared schema / row-level `tenant_id` + Postgres RLS** | Cheapest to operate; RLS is the hard boundary |
| Auth | **JWT access (15m) + rotating refresh (30d, httpOnly cookie)**, OAuth (Google/Microsoft/GitHub), email, mobile OTP | BFF pattern — tokens never in client JS |
| AuthZ | **Server-side deny-by-default RBAC**, permission keys `module.resource.action` | Frontend gating is UX only, never a boundary |
| Cache / queue | **Redis** (cache, sessions, rate limit) + **BullMQ** (jobs) | |
| Storage | **Storage adapter interface**: `azure-blob` \| `s3` \| `local-disk` | No cloud SDK leaks into domain code |
| Search | **Meilisearch** first, OpenSearch later behind a `SearchProvider` interface | |
| Realtime | **Socket.IO** namespaced per tenant | Live class presence, notifications, chat |
| AI | **Provider-abstracted** (`AiProvider`: OpenAI \| Azure OpenAI \| Anthropic) | Never call a vendor SDK from a feature module |
| Cloud | **Azure-first**, with a documented free/self-hosted fallback for every service | Failover = env-var swap, see `docs/08` |
| IaC / CI | Terraform + Docker + GitHub Actions | |
| Migrations | **`prisma migrate` only.** `db push` is banned outside a local scratch DB | Data-loss hazard |

---

## 3. Non-negotiable working rules

1. **Deny by default.** Every controller route ships with `@RequirePermission(...)` or an
   explicit `@Public()`. A lint rule enforces this.
2. **Tenant scoping is a server concern.** Every query filters by `tenantId`; a Prisma
   client extension asserts the predicate exists on tenant-owned models. RLS is the backstop.
3. **No fabricated data. Ever.** Unbuilt surfaces render an honest `ModuleStub`, never
   fake charts or placeholder numbers.
4. **Money is integer minor units + explicit ISO currency code.** No floats.
5. **Permission strings live in config registries**, never hardcoded inside components.
6. **Every mutation emits a domain event** → audit log + notification fan-out.
7. **Accessibility is CI.** WCAG 2.2 AA; axe checks fail the build; no drag-and-drop
   without keyboard *and* touch paths.
8. **Cloud-portable by default.** No provider SDK imports in app code — adapters only.
   `docker-compose.yml` must always boot the entire stack.
9. **Definition of Done** — see `docs/11-IMPLEMENTATION-APPROACH.md` §DoD. Backend +
   frontend + RBAC + validation + tests + audit + i18n keys + empty/loading/error states
   + mobile + a11y + docs. Anything less is not done.

---

## 4. Where everything lives

```
AkechiLms/
├── CLAUDE.md                  ← instructions for AI agents working in this repo
├── MEMORY.md                  ← you are here
└── docs/
    ├── 00-MASTER.md           ← the single source of truth; start here after this file
    ├── 01-BRD.md              ← business requirements, personas, journey maps
    ├── 02-SRS.md              ← functional + non-functional requirements, user stories
    ├── 03-ARCHITECTURE.md     ← system design, multi-tenancy, IA, folder structures, diagrams
    ├── 04-DATABASE.md         ← 250+ table schema design, ER diagrams, conventions
    ├── 05-API.md              ← REST contract, endpoint catalog, conventions
    ├── 06-RBAC.md             ← roles, permission catalog, permission matrix
    ├── 07-UIUX.md             ← design system, wireframes, dashboards, responsive rules
    ├── 08-INFRA-DEVOPS.md     ← Azure, Terraform, Docker, CI/CD, security design, fallbacks
    ├── 09-TESTING-QA.md       ← testing strategy, QA test cases
    ├── 10-ROADMAP.md          ← phases, sprints, estimation, team, cost
    ├── 11-IMPLEMENTATION-APPROACH.md ← how we actually build each module
    ├── 12-PROGRESS-TRACKER.md ← LIVING doc — update every session
    ├── 13-AI-AND-FUTURE.md    ← AI module design, future features, white-label/SaaS strategy
    ├── 14-CUSTOM-FIELDS-DESIGN.md ← JSONB custom fields (designed P2, shipped E27)
    ├── 15-SOC2-POLICY-SET.md  ← the policy set the audit log produces evidence for
    ├── 16-PRODUCTION-SETUP.md ← accounts, credentials, and where each one is configured
    └── adr/                   ← decisions that would otherwise surprise a new engineer
```

Deployment lives at the root: `DEPLOYMENT.md` (procedure) and `.env.production.example`
(the variable template it refers to).

---

## 5. Current state (2026-07-28)

- **Documentation:** complete (`docs/00`–`16`) plus 9 ADRs. `DEPLOYMENT.md` and
  `docs/16-PRODUCTION-SETUP.md` cover shipping it.
- **Design:** two Figma files, both in the account's *drafts* (the connector cannot create
  a project folder — move them into a project named "AkechiLms" by hand):
  - Flows & personas (FigJam): `figma.com/board/0VDiccP1qHTfsO3tP23tsl`
  - Wireframes & prototype: `figma.com/design/Ek9ScM8WC2M41mH5HqKbjo`
- **Code:** all five phases shipped (E0–E28). 31 API modules · 78 web routes · 135 Prisma
  models · 59 migrations · RLS forced on 114 tenant-owned tables · 272 permission keys, 264
  enforced on a route · 1,316 unit tests, 54 integration suites against a real Postgres,
  52 Playwright specs. Both apps build; both Docker images build and run.
- **Shared state (added 2026-07-28):** `CACHE_PORT` with `memory` and `redis` drivers
  (`CACHE_DRIVER`; production refuses `memory`). It backs three things that used to be
  per-process `Map`s: the rate limiter, the permission-grant cache and tenant host resolution.
  **The API is horizontally scalable from here** — the worker is still exactly one process
  (its jobs claim no rows, so a second copy would double-send).
- **Rate limiting (added 2026-07-28):** `RateLimitMiddleware`, before the guards, keyed by
  client address and route class. Fails open on a cache outage. Off under `NODE_ENV=test`;
  `TRUST_PROXY_HOPS` decides which address is believed and defaults to 0 (ignore
  `X-Forwarded-For`).
- **Known shape of the gaps** (none of them fake anything — see the tracker's module matrix):
  no Terraform/Helm (Docker + GitHub Actions is the shipped path) · no CD workflow · no
  observability exporter wired (`OTEL_*`, `APPINSIGHTS_*` are validated, not consumed) · no
  BullMQ (the worker polls a Postgres outbox) · no payment gateway or meeting-provider
  adapter · no CAPTCHA · `azure`/`resend` mail drivers fail loudly, `smtp` and `log` are real.
- **Next action:** first deployment. Follow `DEPLOYMENT.md`; what is left before calling it
  production-*grade* is operational visibility — metrics, traces, a CD workflow and a tested
  restore — rather than anything missing from the product.

See `docs/12-PROGRESS-TRACKER.md` for the per-task state — it is authoritative over this summary.

---

## 6. Glossary (terms used consistently across all docs)

| Term | Meaning |
|---|---|
| **Tenant** | One institute/organization. The isolation unit. Every row belongs to exactly one. |
| **Organization** | A group that may own several tenants (a university with campuses). Optional layer. |
| **Branch** | A physical campus/centre inside a tenant. Scoping unit for `BRANCH`-scoped roles. |
| **Program** | A multi-course credential (degree, diploma, bootcamp). |
| **Course** | The sellable/enrollable learning unit. |
| **Module → Unit → Lesson** | Course content hierarchy. A Lesson holds one primary content item. |
| **Content Item** | Video, PDF, quiz, assignment, lab, embed, SCORM package. |
| **Enrollment** | A learner's relationship to a course; carries progress and grades. |
| **Batch / Cohort** | A time-boxed group of learners moving through a course together. |
| **Assessment** | Umbrella for quiz, mock test, exam, and assignment. |
| **Attempt** | One learner run at an assessment. |
| **Permission key** | `module.resource.action`, e.g. `course.lesson.publish`. Wildcards allowed. |
| **ModuleStub** | Honest "not built yet" UI. Never fake data. |

---

## 7. If you are an AI agent starting a session

1. Read this file. 2. Read `CLAUDE.md`. 3. Read `docs/00-MASTER.md`.
4. Read `docs/12-PROGRESS-TRACKER.md` to find the current task.
5. Read the specific doc for the module you are about to touch.
6. When you finish work, **update `docs/12-PROGRESS-TRACKER.md`** and, if a decision
   changed, update §2 of this file and record an ADR.
