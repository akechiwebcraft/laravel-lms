# 01 — Business Requirements Document (BRD)

Akechi Lms · v1.0 · 2026-07-22

---

## 1. Business context

Education delivery institutions — schools, colleges, universities, coaching centres, skill
academies, and corporate L&D teams — run their operations on a stack of disconnected tools:

| Job to be done | What they use today | Cost of the gap |
|---|---|---|
| Host course content | Google Drive / YouTube unlisted | No progress tracking, no access control |
| Deliver live classes | Zoom / Meet, scheduled by WhatsApp | Attendance reconciled manually |
| Assess | Google Forms / printed papers | No item analytics, heavy manual grading |
| Track attendance & marks | Excel | Error-prone, no parent visibility |
| Collect fees | Payment link + spreadsheet | Reconciliation is manual, no dunning |
| Admissions | Phone + notebook / basic CRM | Leads leak, no attribution |
| Certificates | Canva + email | Unverifiable, forgeable |
| Report to management | Manual monthly compilation | Decisions run 30 days late |

Moodle covers a third of this, but its UX actively repels the modern learner and its
multi-tenancy, mobile experience and AI story are weak. Coursera/Udemy are marketplaces, not
systems of record for an institute. The gap is a **premium, unified, multi-tenant system of
record for learning** that an institute can run its entire operation on.

---

## 2. Business objectives

| ID | Objective | Measure | Target |
|---|---|---|---|
| BO-1 | Replace 5+ tools with one platform | Tools retired per tenant at 90 days | ≥ 4 |
| BO-2 | Cut course production time | Median hours from outline to published course | < 2h (from ~3 days) |
| BO-3 | Raise completion rates | Course completion % across tenants | ≥ 55% |
| BO-4 | Make institutes' revenue visible | Tenants using finance module for ≥80% of collections | ≥ 70% of tenants |
| BO-5 | Sell to enterprises | Pass a mid-market security questionnaire; SSO + SCIM + audit + DPA | By end of P4 |
| BO-6 | White-label as a growth channel | Tenants on a custom domain with own branding | ≥ 40% |
| BO-7 | Operate at SaaS margins | Gross margin at 10k MAU/tenant | ≥ 75% |

---

## 3. Scope

### 3.1 In scope (v1.0 — Phases 0–4)
Multi-tenant platform · identity & SSO · dynamic RBAC · course authoring with approval
workflow & versioning · media pipeline (upload, transcode, captions, chapters, analytics) ·
YouTube/Vimeo/Drive integration · AI content generation & tutoring · enrollment, batches,
schedules · learning player with progress/notes/bookmarks · assessment engine (11 question
types, blueprints, proctoring hooks, auto/manual/AI evaluation) · assignments with rubrics &
plagiarism · live classes via Zoom/Meet/Teams/Jitsi · attendance · gradebook & transcripts ·
certificates with public QR verification · CRM & admissions · fees, invoices, payment gateway,
coupons, refunds · notifications across 6 channels · CMS/marketing site per tenant · global
search · analytics & report builder · interview & placement module · audit & compliance ·
webhooks & public API.

### 3.2 In scope (Phase 5)
HR (employees, leave, attendance, payroll *records*) · proctoring integration · multi-region
data residency · marketplace · advanced AI (adaptive learning paths, dropout prediction) ·
mobile PWA parity · SOC 2 evidence automation.

### 3.3 Explicitly out of scope
Native iOS/Android apps (PWA instead) · statutory payroll filing and tax computation ·
building our own video-conferencing stack · building our own transcoding cluster ·
government/board result integrations · hardware (biometric devices) beyond a webhook ingest ·
being a public course marketplace (each tenant is private by default).

---

## 4. Stakeholders

| Stakeholder | Interest | Success looks like |
|---|---|---|
| Institute Owner | Revenue, growth, cost | One dashboard shows collections, enrolments, teacher output |
| Principal / Academic Head | Academic quality, compliance | Curriculum coverage and outcomes visible per batch |
| Teacher | Less admin, more teaching | Publishes a course in an afternoon; grading half-automated |
| Student | Pass, learn, get placed | Knows exactly what to do next; mobile-first |
| Parent | Visibility, value for money | Weekly digest of attendance, marks, fees |
| Counsellor / Sales | Convert leads | No lead lost; follow-ups automated |
| Finance | Collections, reconciliation | Invoices, gateway, dunning automated; GST-ready reports |
| Placement Officer | Placement % | Pipeline from interview practice to offer |
| Platform Super Admin | Uptime, tenants, margin | Provision a tenant in minutes; usage and cost per tenant visible |

---

## 5. Personas

### P1 — Rajesh, Institute Owner (48)
Runs 3 branches, 2,400 students, 40 staff. Non-technical, decides on the demo.
**Goals:** know today's revenue and enrolments; cut software spend; expand online without hiring.
**Frustrations:** monthly numbers arrive too late; every branch keeps its own spreadsheet.
**Needs:** consolidated multi-branch dashboard, teacher productivity view, fee collection funnel.
**Kills the deal if:** it looks like Moodle, or migration from Excel looks painful.

### P2 — Meera, Academic Head (39)
Owns curriculum quality across 60 courses.
**Goals:** enforce a course template; approve before publish; see coverage vs plan.
**Needs:** approval workflow, course versioning, curriculum-mapping report, teacher analytics.

### P3 — Arjun, Teacher (31)
Teaches 4 batches, records lectures on a phone.
**Goals:** publish content fast, grade fast, know who's falling behind.
**Frustrations:** re-creating quizzes each term; chasing submissions on WhatsApp.
**Needs:** AI generation from his own video, question bank reuse, one-click reminders,
"at-risk students" list. **Adopts only if** the authoring flow works on a laptop in one sitting.

### P4 — Sana, Student (19)
Phone-first, patchy 4G, studies late at night.
**Goals:** know what's due, watch on mobile, practise, pass.
**Needs:** resume-where-I-left-off, downloadable notes, offline-tolerant player, mock tests
with rank, reminders, dark mode. **Churns if** video buffers or the app is desktop-shaped.

### P5 — Vikram, Parent (46)
**Goals:** is my child attending, performing, and are fees paid?
**Needs:** weekly digest (email + WhatsApp), attendance %, marks trend, fee due with a pay link.
Low tolerance for another login — magic link is the answer.

### P6 — Priya, Counsellor (26)
Handles 60 enquiries/week.
**Needs:** lead inbox, call log, WhatsApp/SMS templates, follow-up reminders, conversion view.

### P7 — Karan, Placement Officer (34)
**Needs:** student skill profiles, mock interviews with scorecards, recruiter portal, drives,
placement funnel report.

### P8 — Divya, Platform Super Admin (30)
**Needs:** provision tenants, plans & feature flags, usage/quota per tenant, impersonation for
support, health and cost dashboards, audit of everything.

---

## 6. Journey maps

### 6.1 Student — first enrolment to certificate
```mermaid
journey
  title Student journey
  section Discover
    Sees institute landing page: 4: Student
    Signs up (Google / OTP): 4: Student
  section Enroll
    Browses catalog, previews lesson: 4: Student
    Pays fee / applies coupon: 3: Student
    Enrollment confirmed + welcome mail: 5: Student
  section Learn
    Dashboard shows "next up": 5: Student
    Watches video, takes AI notes: 5: Student
    Live class + attendance auto-marked: 4: Student
    Submits assignment, gets rubric feedback: 4: Student
  section Assess
    Mock test with rank + item analysis: 5: Student
    Final exam (proctored): 3: Student
  section Finish
    Certificate issued with QR: 5: Student
    Shares to LinkedIn; recruiter verifies: 5: Student
```
**Friction to design out:** payment failure recovery, video buffering on 4G, "what do I do
next" ambiguity, exam anxiety from unclear rules.

### 6.2 Teacher — idea to published course
`Create course (template) → AI generates outline → edit modules/units/lessons → upload video
or paste YouTube URL → pipeline returns transcript + chapters + captions → AI drafts notes,
flashcards, 20 MCQs → teacher edits and approves → attach assignment + rubric → submit for
review → Academic Head approves → publish v1 → assign to batch → learners notified.`
**Design targets:** every AI output lands in an editable draft state; nothing auto-publishes;
the whole flow is resumable and autosaved.

### 6.3 Admissions — lead to enrolled
`Web form / call / walk-in / import → lead created + auto-assigned by rule → counsellor calls,
logs outcome → follow-up task scheduled → WhatsApp/email nurture → demo class booked →
application → fee plan chosen (installments) → payment → student + parent accounts provisioned →
batch allocated → onboarding checklist.`

### 6.4 Institute onboarding (tenant go-live)
`Super Admin creates tenant → owner invited → branding wizard (logo, colors, domain) → import
staff & students (CSV, dry-run first) → roles assigned → course import/creation → payment
gateway connected → first batch launched.` Target: **under one working day.**

---

## 7. Business rules (selected — full list in `02-SRS` §3)

| ID | Rule |
|---|---|
| BR-1 | A user may belong to multiple tenants; identity is global, membership is per tenant. |
| BR-2 | Course content is versioned. Published versions are immutable; edits create a new draft version. |
| BR-3 | Learners enrolled on version N stay on N until migrated explicitly by an admin. |
| BR-4 | A certificate is issued only when all *required* grade items are complete and the pass threshold is met. |
| BR-5 | Assessment attempts are immutable once submitted; regrading creates a new evaluation record, never an edit. |
| BR-6 | Fees support installment plans; an unpaid overdue installment can (per tenant policy) suspend course access. |
| BR-7 | Refunds never mutate the original invoice; they create a credit note. |
| BR-8 | Attendance can be auto-marked from live-session presence but is always teacher-overridable, with the override audited. |
| BR-9 | AI-generated content is always `status = draft` and carries an `ai_generated` provenance flag. |
| BR-10 | Deleting a user anonymizes rather than removes when audit or academic records reference them. |
| BR-11 | Parent access is derived from a guardian link and is strictly read-only plus payments. |
| BR-12 | A tenant exceeding its storage or seat quota is blocked from *creating*, never from *reading*. |

---

## 8. Assumptions & dependencies

**Assumptions:** India-first go-to-market (₹ pricing, Razorpay, GST, WhatsApp are first-class,
but nothing is hardcoded to one region) · tenants supply their own Zoom/Meet accounts or use
Jitsi · average tenant ≤ 20k learners, largest ≤ 500k · video is the dominant content type and
the dominant cost.

**External dependencies:** payment gateway, meeting provider, WhatsApp Business API, SMS
provider, email provider, AI provider, YouTube Data API, plagiarism service, proctoring vendor
(P5). Each sits behind an adapter interface with a documented fallback (`08-INFRA-DEVOPS` §8).

---

## 9. Constraints

Azure-first hosting with a free/self-hosted fallback for every dependency · every dependency
swap must be an env-var change, not a code change · WCAG 2.2 AA is a contractual requirement
for education customers · data residency: India + EU regions required by P5 · the entire stack
must boot from `docker compose up` with no cloud account.

---

## 10. Acceptance of this document

This BRD is accepted when: the module catalog (`00-MASTER` §2) is agreed, the phase gates
(`10-ROADMAP`) are agreed, and the six open decisions in `00-MASTER` §10 have owners.
