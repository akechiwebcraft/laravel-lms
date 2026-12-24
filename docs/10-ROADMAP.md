# 10 — Roadmap, Sprints, Estimation, Team & Cost

Akechi Lms · v1.0 · 2026-07-22 · 52-week plan to a sellable enterprise product

---

## 1. Phase plan

| Phase | Weeks | Theme | Ships | Exit gate |
|---|---|---|---|---|
| **P0** | 1–2 | Foundation | Monorepo, CI/CD, Docker, Terraform skeleton, design-system seed, ADRs | `docker compose up` boots; a hello-world route passes every CI gate |
| **P1** | 3–8 | Trust layer | Tenancy, identity (all login methods), RBAC engine, audit, admin shell | Zero unauthorized API access; RLS proven by test; a tenant can be provisioned in < 1 day |
| **P2** | 9–18 | Core LMS | Courses, content/media pipeline, YouTube ingest, enrollment, player, progress, search, notifications, AI content v1 | A teacher publishes a course with video + AI-generated material and a student completes it |
| **P3** | 19–28 | Teach & assess | Assessment engine, assignments, live classes, attendance, gradebook, certificates, fees & payments | A full term runs end to end: teach → assess → grade → certify → collect fees |
| **P4** | 29–38 | Business layer | CRM/admissions, analytics + report builder, CMS, interview & placement, webhooks, bulk/import/export, saved views | An institute runs its whole operation on the platform; passes a mid-market security questionnaire |
| **P5** | 39–52 | Scale & suite | HR, advanced AI, proctoring, custom fields GA, workflow builder, multi-region, marketplace, PWA parity, SOC 2 prep | 10k-seat reference customer live; SOC 2 evidence automated |

**Non-negotiable ordering:** P1 precedes every feature module. Anything built on top of missing
authorization gets rewritten — this is the single most expensive mistake available to us.

---

## 2. Epics

| Epic | Phase | Squad | Summary |
|---|---|---|---|
| E0 Foundation | P0 | Platform | Monorepo, tooling, CI, Docker, Terraform, ADRs, design tokens |
| E1 Tenancy | P1 | Platform | Tenants, orgs, branches, domains, branding, plans, quotas, RLS |
| E2 Identity | P1 | Platform | All auth methods, MFA, sessions, invitations, imports, SSO groundwork |
| E3 Authorization | P1 | Platform | Catalog, guard, scopes, overrides, delegation, role editor, access review |
| E4 Audit | P1 | Platform | Immutable log, diffs, hash chain, history UI, retention |
| E5 App shell | P1 | Web | Layout, navigation registry, command palette, theming, i18n runtime, design system v1 |
| E6 Catalog | P2 | Learning | Programs, courses, structure, versions, approval workflow, templates |
| E7 Media | P2 | Media | Upload, transcode, captions, chapters, external video, player, analytics |
| E8 Enrollment | P2 | Learning | Enrollments, batches, timetables, waitlists, transfers |
| E9 Delivery | P2 | Learning | Player shell, progress, notes, bookmarks, Q&A, next-up, offline sync |
| E10 Search | P2 | Platform | Meilisearch, indexing pipeline, permission trimming, saved views |
| E11 Notifications | P2 | Platform | 6 channels, templates, preferences, digests, automation |
| E12 AI v1 | P2 | AI | Provider abstraction, generation suite, transcription, budgets, metering |
| E13 Assessment | P3 | Assess | Question bank, blueprints, attempts, evaluation, analytics, integrity |
| E14 Assignments | P3 | Assess | Assignments, rubrics, submissions, plagiarism, grading queue |
| E15 Live classes | P3 | Learning | Provider adapters, scheduling, attendance, recordings |
| E16 Gradebook | P3 | Assess | Schemes, items, grid, overrides, release, transcripts |
| E17 Certificates | P3 | Learning | Designer, issuance, public verification, revocation |
| E18 Finance | P3 | Business | Fee plans, invoices, gateway, coupons, refunds, dunning, reports |
| E19 CRM | P4 | Business | Leads, pipelines, activities, applications, conversion |
| E20 Analytics | P4 | Data | Dashboards, report builder, scheduled reports, read models |
| E21 CMS | P4 | Web | Pages, blog, events, forms, SEO |
| E22 Interview & placement | P4 | Business | Panels, scorecards, AI interview, jobs, drives, recruiter portal |
| E23 Platform ops | P4 | Platform | Flags, webhooks, API keys, job console, storage browser, status page |
| E24 Bulk & data | P4 | Platform | Selection model, bulk APIs, import wizard, export jobs, saved views |
| E25 HR | P5 | Business | Employees, leave, attendance, payroll records, documents |
| E26 AI v2 | P5 | AI | Adaptive paths, dropout prediction, AI interview, tutor upgrades |
| E27 Custom fields & workflow | P5 | Platform | Metadata service, dynamic forms, workflow/approval builder |
| E28 Scale & compliance | P5 | Platform | Multi-region, proctoring, SOC 2, marketplace, PWA parity |

---

## 3. Sprint plan (2-week sprints, 26 sprints)

| Sprint | Weeks | Focus | Key deliverables |
|---|---|---|---|
| S1 | 1–2 | E0 | Monorepo, CI with all gates, Docker compose, Terraform dev, tokens, 15 primitives, ADR 1–10 |
| S2 | 3–4 | E1 + E2a | Tenant CRUD, RLS everywhere, resolution, branding; email+password auth, sessions, refresh rotation |
| S3 | 5–6 | E2b + E3a | OAuth ×3, OTP, MFA, invitations, user import; permission catalog, guard, decorators, matcher |
| S4 | 7–8 | E3b + E4 + E5a | Scopes, overrides, delegation, role editor, access review; audit log + history UI; app shell, nav registry, palette |
| S5 | 9–10 | E6a + E5b | Course/module/unit/lesson CRUD, accessible reorder, drafts+autosave; DataTable, forms, i18n runtime |
| S6 | 11–12 | E6b + E7a | Versions, approval workflow, templates; chunked upload, storage adapter, AV scan, media status UI |
| S7 | 13–14 | E7b | Transcode pipeline, HLS player, captions, chapters, YouTube/Vimeo ingest, signed playback |
| S8 | 15–16 | E8 + E9a | Enrollments, batches, timetables; player shell, progress heartbeat, resume, notes, bookmarks |
| S9 | 17–18 | E9b + E10 + E11a | Drip rules, completion, Q&A, next-up; Meilisearch + trimming; in-app + email notifications |
| S10 | 19–20 | E12 + E11b | AI abstraction, generation suite, transcription, budgets/metering; SMS/WhatsApp/push, templates, preferences |
| S11 | 21–22 | E13a | Question bank (11 types), import, blueprints, assessment CRUD, rules |
| S12 | 23–24 | E13b | Attempt runtime, server timer, autosave, resume, auto-eval, results, palette UI |
| S13 | 25–26 | E13c + E14a | Manual/AI evaluation queue, item analytics, regrade, leaderboard; assignments + rubrics |
| S14 | 27–28 | E14b + E15 | Submissions, plagiarism, grading queue; live-class adapters, scheduling, attendance, recordings |
| S15 | 29–30 | E16 + E17 | Grade schemes, gradebook grid, release, transcripts; certificate designer, issuance, public verify |
| S16 | 31–32 | E18a | Fee plans, invoices, tax, coupons, gateway integration, webhooks, reconciliation |
| S17 | 33–34 | E18b + E24a | Refunds, credit notes, dunning, finance reports; selection model + bulk APIs |
| S18 | 35–36 | E19 + E24b | Leads, pipelines, activities, applications, conversion; import wizard, export jobs, saved views |
| S19 | 37–38 | E20 | Read models, dashboards, report builder, schedules, exports |
| S20 | 39–40 | E21 + E23a | CMS + public site + SEO; feature flags, webhooks out, API keys |
| S21 | 41–42 | E22 | Interviews, panels, scorecards, async video, jobs, drives, recruiter portal |
| S22 | 43–44 | E23b + hardening | Job console, storage browser, status page, load tests, perf fixes |
| S23 | 45–46 | E25 | HR: employees, leave, attendance, payroll records, documents |
| S24 | 47–48 | E27 | Custom fields GA, dynamic forms/tables, workflow + approval builder |
| S25 | 49–50 | E26 + E28a | AI v2 (adaptive paths, dropout prediction, AI interview); proctoring adapter |
| S26 | 51–52 | E28b | Multi-region, marketplace v1, PWA parity, SOC 2 evidence, GA hardening |

Each sprint reserves **20% capacity** for bugs, tech debt, and support — plans that assume 100%
feature capacity slip by definition. Every sprint ends with a demo against `02-SRS.md` acceptance
criteria, not a status update.

---

## 4. Estimation

**Method:** story points (Fibonacci) at three-point estimates, calibrated after S3 against
actual velocity. The figures below are person-weeks of *engineering* effort, excluding QA and
design which are staffed in parallel.

| Epic | BE | FE | Total pw | Notes |
|---|---:|---:|---:|---|
| E0 Foundation | 4 | 4 | 8 | Pays for itself by S3 |
| E1 Tenancy | 6 | 3 | 9 | RLS work is subtle; don't compress |
| E2 Identity | 10 | 6 | 16 | Six auth methods + MFA + import |
| E3 Authorization | 10 | 6 | 16 | Highest-leverage epic in the plan |
| E4 Audit | 4 | 3 | 7 | |
| E5 App shell + DS | 2 | 14 | 16 | Design system pays back across 23 modules |
| E6 Catalog | 10 | 10 | 20 | Versioning + approval is the complexity |
| E7 Media | 16 | 10 | 26 | Largest technical risk |
| E8 Enrollment | 7 | 5 | 12 | |
| E9 Delivery | 8 | 12 | 20 | Player UX is the product |
| E10 Search | 5 | 3 | 8 | |
| E11 Notifications | 8 | 4 | 12 | Six channels |
| E12 AI v1 | 12 | 7 | 19 | Abstraction + prompts + budgets |
| E13 Assessment | 20 | 16 | 36 | The deepest module; 11 question types |
| E14 Assignments | 9 | 8 | 17 | |
| E15 Live classes | 9 | 5 | 14 | Four providers |
| E16 Gradebook | 7 | 8 | 15 | Grid UX is non-trivial |
| E17 Certificates | 5 | 6 | 11 | Designer is the cost |
| E18 Finance | 14 | 10 | 24 | Money correctness is expensive and must be |
| E19 CRM | 9 | 8 | 17 | |
| E20 Analytics | 12 | 10 | 22 | Read models + builder |
| E21 CMS | 6 | 8 | 14 | |
| E22 Interview & placement | 11 | 9 | 20 | |
| E23 Platform ops | 8 | 6 | 14 | |
| E24 Bulk & data | 7 | 8 | 15 | Reused by every module |
| E25 HR | 10 | 8 | 18 | |
| E26 AI v2 | 11 | 6 | 17 | |
| E27 Custom fields + workflow | 14 | 11 | 25 | Cheaper now than retrofitted later |
| E28 Scale & compliance | 12 | 6 | 18 | |
| **Total** | **276** | **230** | **506 pw** | |

Plus QA ~120 pw, design ~90 pw, DevOps ~70 pw → **≈ 786 person-weeks**.
At 20 people × 52 weeks = 1,040 person-weeks of capacity, that leaves ~24% for the unknown —
which is the correct amount of slack for a plan this size, not padding.

**Confidence:** P0–P2 high (well-understood work) · P3 medium (assessment depth, payment
compliance) · P4–P5 low (scope will change as real customers arrive — expect to re-plan at
week 28).

---

## 5. Team structure (20 engineers + 7 supporting)

| Squad | People | Owns |
|---|---|---|
| **Platform** | 1 TL + 3 BE + 1 FE | Tenancy, identity, authz, audit, search, ops, webhooks, bulk |
| **Learning** | 1 TL + 2 BE + 2 FE | Catalog, enrollment, delivery, live classes, certificates |
| **Media** | 1 BE + 1 FE (+ contractor for encoding) | Upload, transcode, captions, player, analytics |
| **Assess** | 1 TL + 2 BE + 2 FE | Assessment, assignments, gradebook, proctoring |
| **Business** | 2 BE + 2 FE | Finance, CRM, HR, placement, CMS |
| **AI/Data** | 1 AI eng + 1 BE + 1 data eng | AI services, analytics, read models, predictions |

**Supporting:** 1 Engineering Manager · 1 Product Manager · 1 Product Designer + 1 UX
researcher (part-time) · 2 QA engineers · 1 DevOps/SRE · 1 Technical Writer (part-time).

**Working agreements:** trunk-based development with short-lived branches · every PR reviewed
within 4 working hours · squad owns its modules end to end including on-call · a weekly
architecture forum owns ADRs · design and engineering pair on every new screen before build ·
the 20% reserve is protected by the EM, not negotiable per sprint.

---

## 6. Cost estimation

### 6.1 Build (52 weeks, indicative blended rates — India-based team)

| Role | Count | Blended cost/yr (₹ lakh) | Total (₹ lakh) |
|---|---:|---:|---:|
| Tech lead | 3 | 45 | 135 |
| Senior engineer (BE/FE) | 9 | 32 | 288 |
| Engineer (BE/FE) | 6 | 20 | 120 |
| AI engineer | 1 | 40 | 40 |
| Data engineer | 1 | 30 | 30 |
| DevOps/SRE | 1 | 35 | 35 |
| QA | 2 | 18 | 36 |
| Designer + researcher | 1.5 | 28 | 42 |
| EM + PM | 2 | 45 | 90 |
| Writer (0.5) | 0.5 | 16 | 8 |
| **Total people** | **27** | | **≈ ₹824 lakh (~$990k)** |

Add tooling and services (~₹35 lakh: GitHub, Figma, Sentry, test management, licenses) and a
15% contingency → **≈ ₹9.9 crore / ~$1.19M for the first year.**

### 6.2 Infrastructure (monthly, Azure, by scale)

| Component | 1k MAU | 10k MAU | 100k MAU |
|---|---:|---:|---:|
| App Service (api+web) | $180 | $520 | $2,400 |
| Container Apps (workers) | $60 | $260 | $1,300 |
| PostgreSQL Flexible (HA + replica) | $190 | $560 | $2,300 |
| Redis | $50 | $150 | $600 |
| Blob storage + egress | $40 | $320 | $2,800 |
| Front Door + CDN | $45 | $180 | $1,100 |
| Meilisearch | $30 | $90 | $350 |
| App Insights / Log Analytics | $30 | $120 | $600 |
| Azure OpenAI | $80 | $700 | $5,500 |
| Email / SMS / WhatsApp | $25 | $180 | $1,400 |
| **Total / month** | **≈$730** | **≈$3,080** | **≈$18,350** |
| **Per MAU** | $0.73 | $0.31 | $0.18 |

Free-tier fallback (Neon + Upstash + R2 + Vercel + Grafana Cloud + Jitsi) runs the same product
at **under $100/month** up to roughly 1k MAU — the path for pilots, demos, and the first design
partners.

**Cost controls:** CDN offload target > 95% of video bytes · storage lifecycle to cool at 90
days · per-tenant AI budgets with cheap-model routing for non-critical tasks · autoscale floors
reviewed monthly · a per-tenant cost dashboard so unit economics are visible, not inferred.

### 6.3 Unit economics (illustrative, ₹ per seat per month)

At a ₹99/learner/month list price and $0.31/MAU infrastructure cost (~₹26), gross margin is
~74% before support, reaching the ≥75% target at 100k MAU (~₹15/MAU). AI is the swing factor:
uncapped generation can double per-tenant cost, which is why budgets and metering are P2
requirements, not P5 nice-to-haves.

---

## 7. Milestones & decision points

| Week | Milestone | Decision to make |
|---|---|---|
| 2 | Foundation complete | Confirm stack; ADRs signed |
| 8 | **Security gate** — P1 exit | Go/no-go on building features; if authz isn't done, do not proceed |
| 14 | Media pipeline working | Build vs buy transcoding at scale; DRM for v1? |
| 18 | **Core LMS demo** — P2 exit | First design partner onboarded; AI budget model validated |
| 24 | Exam engine load-tested | Proctoring: build or integrate |
| 28 | **Term-complete** — P3 exit | Pricing and packaging locked; second design partner |
| 32 | Payment reconciliation live | Multi-currency/region timing |
| 38 | **Business layer** — P4 exit | Security questionnaire passed; enterprise GTM starts |
| 44 | Custom fields + workflow GA | Marketplace scope |
| 52 | **GA** — P5 exit | SOC 2 audit start; multi-region rollout |

---

## 8. What we deliberately defer, and why

| Deferred | Until | Reason |
|---|---|---|
| Native mobile apps | Post-GA | PWA covers the learner journey; native cost is not repaid before product-market fit |
| Microservices split | When a module proves it needs it | The seams exist; the tax doesn't have to be paid yet |
| Payroll processing | Never (records only) | Statutory compliance per jurisdiction is a product of its own |
| Public course marketplace | Post-GA | Changes the trust and moderation model entirely |
| Blockchain certificates | Post-GA | Content hash is stored now, so anchoring later needs no re-issue |
| SCORM import | P5 | Real demand exists but is narrow; xAPI statements out first |
| GraphQL | On customer demand | REST + the SDK covers every current consumer |
