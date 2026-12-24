# 02 — Software Requirements Specification (SRS)

Akechi Lms · v1.0 · 2026-07-22 · IEEE-830 shaped, pragmatically applied

Requirement IDs are stable. `FR-<MODULE>-<n>` functional, `NFR-<CATEGORY>-<n>` non-functional,
`US-<ROLE>-<n>` user story. Every FR must trace to at least one API endpoint (`05-API.md`),
one permission key (`06-RBAC.md`), and one test case (`09-TESTING-QA.md`).

---

## 1. Purpose & audience

Defines *what* Akechi Lms must do, testably. Engineering builds against it; QA writes cases
from it; product accepts against it. Design rationale lives in `03-ARCHITECTURE.md`, not here.

## 2. Product perspective

A greenfield, self-contained SaaS platform. External systems it integrates with (payments,
meetings, messaging, AI, plagiarism, proctoring) are consumed through adapter interfaces and
are individually replaceable.

---

## 3. Functional requirements

### 3.1 Identity & Access (`identity.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-IDN-1 | Register via email+password, Google, Microsoft, GitHub, or mobile OTP; identities link to one user account by verified email/phone. | P0 |
| FR-IDN-2 | Passwords hashed with Argon2id; per-tenant configurable policy (length, classes, history, expiry). | P0 |
| FR-IDN-3 | Account lockout after N failed attempts (configurable), with exponential backoff and an audit entry. | P0 |
| FR-IDN-4 | JWT access token (15 min) + rotating refresh token (30 days) with reuse detection that revokes the family. | P0 |
| FR-IDN-5 | TOTP MFA with recovery codes; per-tenant enforcement policy (off / optional / required for roles X). | P1 |
| FR-IDN-6 | Session list per user with device, IP, last-seen; revoke one or all. | P1 |
| FR-IDN-7 | Idle timeout + absolute session cap, with a client-side expiry warning. | P1 |
| FR-IDN-8 | Forgot-password: single-use, time-limited token; no user-existence disclosure. | P0 |
| FR-IDN-9 | Invitation flow: invite by email with role + scope preset, expiry, resend, revoke, accept page. | P1 |
| FR-IDN-10 | Bulk import users from CSV/XLSX with column mapping, dry-run validation, per-row error report, and rollback. | P1 |
| FR-IDN-11 | Enterprise SSO: OIDC and SAML 2.0 per tenant, with JIT provisioning and attribute→role mapping. | P2 |
| FR-IDN-12 | SCIM 2.0 `/Users` and `/Groups` for lifecycle sync. | P2 |
| FR-IDN-13 | Parent accounts created via guardian link; magic-link login supported. | P1 |
| FR-IDN-14 | Impersonation by authorized platform staff: time-boxed, banner-visible, fully audited, blocked for finance write actions. | P1 |

### 3.2 Tenancy & Organization (`tenant.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-TEN-1 | Create/suspend/resume/archive a tenant; archived tenants are read-only for 90 days then purged per policy. | P0 |
| FR-TEN-2 | Tenant resolution by custom domain, subdomain, or JWT claim; a user in multiple tenants can switch context. | P0 |
| FR-TEN-3 | Custom domain with DNS TXT verification and automated TLS. | P1 |
| FR-TEN-4 | Branding: logo, favicon, color palette, typography, email header/footer, certificate templates, login page copy. | P1 |
| FR-TEN-5 | Organization → tenant → branch → department hierarchy, used as a permission scope. | P1 |
| FR-TEN-6 | Per-tenant locale, timezone, currency, academic-year definition, week start, grading scheme. | P1 |
| FR-TEN-7 | Plans and quotas (seats, storage GB, AI tokens, live-class minutes) with soft-warn at 80% and create-block at 100%. | P1 |
| FR-TEN-8 | Feature flags per plan with per-tenant overrides; a disabled feature is hidden (404), not 403. | P1 |

### 3.3 Authorization (`authz.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-AUTHZ-1 | Global permission catalog keyed `module.resource.action`; wildcards `module.resource.*`, `module.*`, `*`. | P0 |
| FR-AUTHZ-2 | Roles are per-tenant, clonable from system templates, with a permission picker and a "what changes" diff preview. | P0 |
| FR-AUTHZ-3 | Every API route is deny-by-default; enforcement is server-side. Frontend gating is UX only. | P0 |
| FR-AUTHZ-4 | Role assignment carries a scope: `GLOBAL/ORG/TENANT/BRANCH/DEPARTMENT/COURSE/BATCH/RECORD` + scope id. | P1 |
| FR-AUTHZ-5 | Per-user ALLOW/DENY overrides with expiry and reason; DENY always wins. | P2 |
| FR-AUTHZ-6 | Time-boxed delegation (out-of-office) of a permission or all permissions to another user. | P2 |
| FR-AUTHZ-7 | Access requests: user requests a permission, approver grants with expiry; fully audited. | P3 |
| FR-AUTHZ-8 | Permission changes invalidate affected sessions within 60 seconds (perm-version claim bump). | P1 |
| FR-AUTHZ-9 | Effective-permission explorer: "why can this user do X?" showing role/override/delegation source. | P2 |

### 3.4 Catalog & Courses (`course.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-CRS-1 | Hierarchy: Program → Course → Module → Unit → Lesson → Content Item, each reorderable by drag **and** keyboard. | P0 |
| FR-CRS-2 | Course metadata: title, slug, summary, outcomes, prerequisites, level, language, tags, category, thumbnail, promo video, price, duration, seats. | P0 |
| FR-CRS-3 | Lifecycle `DRAFT → IN_REVIEW → APPROVED → PUBLISHED → ARCHIVED` with configurable approval chain. | P1 |
| FR-CRS-4 | Immutable published versions; editing a published course creates version N+1; learners stay on their version until migrated. | P1 |
| FR-CRS-5 | Course templates and clone-course (with or without content). | P2 |
| FR-CRS-6 | Drip/release rules: immediate, on date, N days after enrollment, or on prior-item completion. | P1 |
| FR-CRS-7 | Completion criteria per lesson (view %, quiz pass, assignment submit) and per course (all required items + min grade). | P1 |
| FR-CRS-8 | Content types: video, PDF, slide deck, rich text, external link, embed, downloadable file, quiz, assignment, coding lab, live session, SCORM (P5). | P1 |
| FR-CRS-9 | Curriculum mapping to outcomes/Bloom levels, with a coverage report. | P3 |

### 3.5 Content & Media (`content.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-MED-1 | Chunked resumable upload with progress, pause/resume, and per-tenant size/type limits. | P0 |
| FR-MED-2 | Post-upload pipeline: virus scan → probe → transcode to HLS ladder (240/360/480/720/1080) → thumbnail → duration; status visible in UI. | P1 |
| FR-MED-3 | External video: paste a YouTube/Vimeo/Drive/OneDrive URL; auto-fetch title, thumbnail, duration, description, channel; embed with our player chrome. | P1 |
| FR-MED-4 | Auto transcription → captions (WebVTT) with a caption editor; translated caption tracks. | P1 |
| FR-MED-5 | Chapters/timestamps, auto-suggested from the transcript and editable. | P1 |
| FR-MED-6 | In-video quiz checkpoints that pause playback and optionally gate progress. | P2 |
| FR-MED-7 | Playback: speed 0.5–2×, quality selector, resume position, keyboard shortcuts, PiP, dynamic learner-identifying watermark. | P1 |
| FR-MED-8 | Signed, short-lived, IP/referrer-bound playback URLs; download disabled unless explicitly allowed. DRM-ready but not required for v1. | P1 |
| FR-MED-9 | Video analytics: views, unique viewers, average watch %, completion, drop-off curve, replayed segments. | P2 |
| FR-MED-10 | Storage adapter supporting `azure-blob`, `s3` (R2/MinIO), `local-disk`, selected by env. | P0 |

### 3.6 Enrollment & Batches (`enroll.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-ENR-1 | Enroll by self-serve (paid/free), admin assignment, bulk CSV, or invite code. | P0 |
| FR-ENR-2 | Batches/cohorts with start/end dates, capacity, assigned teachers, timetable, and waitlist promotion. | P1 |
| FR-ENR-3 | Prerequisite enforcement at enrollment with an admin override. | P2 |
| FR-ENR-4 | Enrollment states: `PENDING_PAYMENT → ACTIVE → SUSPENDED → COMPLETED → CANCELLED/EXPIRED`, with validity windows. | P1 |
| FR-ENR-5 | Transfer a learner between batches, preserving progress and grades with an audit trail. | P2 |

### 3.7 Learning Delivery (`learn.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-LRN-1 | Player shell: content pane, syllabus outline with progress, tabs (notes, transcript, Q&A, resources, announcements). | P0 |
| FR-LRN-2 | Progress recorded per content item; heartbeat every 15s; resumes exactly where left off across devices. | P0 |
| FR-LRN-3 | Timestamped learner notes, exportable to PDF/Markdown. | P1 |
| FR-LRN-4 | Bookmarks, favorites, wishlist, and downloadable resources (when permitted). | P2 |
| FR-LRN-5 | "Next up" recommendation on the dashboard driven by due dates, drip, and progress. | P1 |
| FR-LRN-6 | Learning goals (weekly minutes) with streaks and reminders. | P3 |
| FR-LRN-7 | Course Q&A threads and per-lesson discussion, moderated, with @-mentions. | P2 |
| FR-LRN-8 | Offline tolerance: progress events queue in IndexedDB and sync on reconnect. | P2 |

### 3.8 Assessment Engine (`assess.*`)
| ID | Requirement | Priority |
|---|---|---|
| FR-ASM-1 | Question types: MCQ, MSQ, True/False, Short answer, Essay, Coding, Fill-in-blank, Match, Ordering, Numeric, and media-based (image/audio/video). | P0 |
| FR-ASM-2 | Question bank with subject/topic/sub-topic taxonomy, difficulty, Bloom level, tags, marks, negative marks, solution, and hint. | P0 |
| FR-ASM-3 | Question versioning, review workflow, duplicate detection, and bulk import (CSV/Word/QTI). | P1 |
| FR-ASM-4 | Assessment types: practice quiz, graded quiz, mock test, midterm/final exam, survey. | P0 |
| FR-ASM-5 | Paper construction: manual pick, or **blueprint** (n questions from topic T at difficulty D), with per-attempt randomization of questions and options. | P1 |
| FR-ASM-6 | Rules: time limit, per-section timing, attempts allowed, scoring policy (best/last/average), negative marking, passing score, navigation lock, shuffle, calculator, resume-on-disconnect. | P0 |
| FR-ASM-7 | Availability window, access code, IP restriction, and batch targeting. | P1 |
| FR-ASM-8 | Attempt runtime: server-authoritative timer, autosave every 10s, palette with mark-for-review, submit confirmation, auto-submit on expiry, safe resume after crash. | P0 |
| FR-ASM-9 | Evaluation: auto for objective, manual queue with anonymized grading for subjective, AI-assisted scoring with rubric and mandatory human confirmation. | P1 |
| FR-ASM-10 | Results: score, rank, percentile, section breakdown, topic strengths/weaknesses, solutions (gated by policy), leaderboard. | P1 |
| FR-ASM-11 | Item analytics: difficulty index, discrimination index, distractor analysis, flag for review. | P2 |
| FR-ASM-12 | Integrity: full-screen enforcement, tab-switch counter, copy/paste block, webcam snapshots and screen recording via a proctoring adapter, incident log. | P2 |
| FR-ASM-13 | Coding questions: multi-language editor, test cases (public/hidden), sandboxed execution with time/memory limits, partial scoring. | P2 |
| FR-ASM-14 | Regrade a question across all attempts (e.g. wrong key) with recomputation and an audit record. | P2 |

### 3.9 Assignments (`assign.*`)
| ID | Requirement |
|---|---|
| FR-ASG-1 | Types: assignment, project, lab, case study, homework, group assignment. |
| FR-ASG-2 | Submission types: file upload, text, URL, code repo; multiple files; resubmission policy. |
| FR-ASG-3 | Deadlines with late-submission policy (blocked / penalized %/day / allowed) and per-student extensions. |
| FR-ASG-4 | Rubrics: criteria × levels with weights; scores roll into the gradebook. |
| FR-ASG-5 | Plagiarism check via adapter, with a similarity report and source links. |
| FR-ASG-6 | Grading queue with bulk feedback, inline annotation on PDFs, audio/video feedback, and AI-drafted feedback the teacher edits. |
| FR-ASG-7 | Peer review (optional): anonymous assignment of N reviewers with a review rubric. |
| FR-ASG-8 | Automated reminders before due date and on missed submission. |

### 3.10 Live Classes (`live.*`)
| ID | Requirement |
|---|---|
| FR-LIV-1 | Provider adapter: Zoom, Google Meet, Microsoft Teams, Jitsi (free fallback). |
| FR-LIV-2 | Schedule one-off or recurring sessions bound to a course/batch; conflict detection against teacher and room. |
| FR-LIV-3 | Join from the platform (no separate credentials); waiting room; role-mapped host/co-host. |
| FR-LIV-4 | Attendance auto-captured from join/leave events with a duration threshold, teacher-overridable. |
| FR-LIV-5 | Recording ingested into the media pipeline and attached to the lesson automatically. |
| FR-LIV-6 | In-session: chat, raise hand, polls, whiteboard, breakout rooms, screen share (as the provider supports; degraded features are disclosed in the UI). |
| FR-LIV-7 | Reminders at T-24h, T-1h, T-10m across the learner's chosen channels. |

### 3.11 Attendance & Gradebook (`attend.*`, `grade.*`)
| ID | Requirement |
|---|---|
| FR-ATT-1 | Registers per batch/session; mark present/absent/late/excused; bulk mark; QR self-check-in; biometric webhook ingest. |
| FR-ATT-2 | Attendance % per student per course with a configurable minimum-attendance rule that can gate exam eligibility. |
| FR-ATT-3 | Regularization request → approval workflow. |
| FR-GRD-1 | Grade scheme per tenant/course: points, percentage, letter, GPA, weighted categories, drop-lowest. |
| FR-GRD-2 | Gradebook grid: students × grade items, inline edit, override with reason, curve tools, export. |
| FR-GRD-3 | Grade release control (hidden until published) and per-student release. |
| FR-GRD-4 | Transcript/report card generation as PDF, per term and cumulative. |

### 3.12 Certificates (`cert.*`)
| ID | Requirement |
|---|---|
| FR-CRT-1 | Drag-and-drop certificate template designer with merge fields, background image, and signature images. |
| FR-CRT-2 | Auto-issue on completion criteria, or manual issue; bulk issue per batch. |
| FR-CRT-3 | Unique serial + QR code linking to a **public** verification page (no login) showing holder, course, dates, and status. |
| FR-CRT-4 | Revoke a certificate with a reason; the public page then shows REVOKED. |
| FR-CRT-5 | Digital signature (PDF signing); a content hash is stored so blockchain anchoring can be added later without re-issuing. |

### 3.13 Interview & Placement (`interview.*`, `placement.*`)
| ID | Requirement |
|---|---|
| FR-INT-1 | Interview types: technical, HR, behavioral, aptitude, coding, video (async), live, panel, AI. |
| FR-INT-2 | Interview question bank with competencies and expected-answer guidance. |
| FR-INT-3 | Scheduling with panel members, slots, and candidate self-booking. |
| FR-INT-4 | Scorecards per competency with weights, notes, and a hire/no-hire recommendation; aggregate view across rounds. |
| FR-INT-5 | Async video interview: timed questions, retake policy, recording stored and reviewable. |
| FR-INT-6 | AI mock interview: generated questions, speech-to-text answers, rubric feedback, improvement plan. |
| FR-PLC-1 | Job posts, applications, drives, eligibility rules, recruiter portal with scoped access to shortlisted profiles only. |
| FR-PLC-2 | Placement funnel report: eligible → applied → shortlisted → interviewed → offered → joined. |

### 3.14 AI Services (`ai.*`)
| ID | Requirement |
|---|---|
| FR-AI-1 | Generate from a topic/syllabus/transcript: course outline, lesson plan, notes, summary, slide outline, glossary, flashcards, mind map, MCQs/subjective questions, coding exercises, case studies, assignments, revision notes. |
| FR-AI-2 | All generations land as editable drafts with `ai_generated` provenance and a "regenerate section" control. |
| FR-AI-3 | Student tutor: RAG-grounded in the learner's enrolled course content only, cites the lesson/timestamp, refuses out-of-scope and exam-answer requests. |
| FR-AI-4 | Teacher assistant: drafts announcements, feedback, question variants, and difficulty rebalancing. |
| FR-AI-5 | Speech-to-text (transcripts, interview answers) and text-to-speech (audio lessons, accessibility). |
| FR-AI-6 | Translation of content and captions into tenant-configured locales. |
| FR-AI-7 | Provider abstraction (OpenAI / Azure OpenAI / Anthropic) with model routing by task cost tier. |
| FR-AI-8 | Per-tenant token budgets, `ai_usage` metering, prompt/response logging with PII redaction, and rate limits. |
| FR-AI-9 | Every AI action is permission-checked against the *underlying data* the user may see, and is audited. |

### 3.15 Notifications (`notify.*`)
| ID | Requirement |
|---|---|
| FR-NTF-1 | Channels: in-app, email, SMS, push (web), WhatsApp, Telegram. |
| FR-NTF-2 | Versioned templates per channel per locale with merge fields, preview, and test-send. |
| FR-NTF-3 | Per-user preferences by category × channel; quiet hours; digest (daily/weekly). |
| FR-NTF-4 | Queue with retry, exponential backoff, dead-letter queue, and a delivery log. |
| FR-NTF-5 | Event-driven triggers plus scheduled campaigns and automation rules. |

### 3.16 Finance (`finance.*`)
| ID | Requirement |
|---|---|
| FR-FIN-1 | Fee plans with installment schedules, due dates, and late fees. |
| FR-FIN-2 | Invoices (sequential per tenant per fiscal year), taxes (GST/VAT via a rates table), discounts, coupons, scholarships. |
| FR-FIN-3 | Payment gateway adapter (Razorpay first, Stripe second) with webhook reconciliation and idempotency. |
| FR-FIN-4 | Partial payments, wallet/credit balance, refunds as credit notes, and a dunning sequence. |
| FR-FIN-5 | Reports: collections, outstanding ageing, revenue by course/branch/counsellor, tax summary; exportable. |
| FR-FIN-6 | Platform-side SaaS billing: plans, subscriptions, usage metering, invoices to tenants. |

### 3.17 CRM & Admissions (`crm.*`)
| ID | Requirement |
|---|---|
| FR-CRM-1 | Lead capture from web forms, landing pages, API, CSV import, phone, and walk-in; source attribution and UTM capture. |
| FR-CRM-2 | Assignment rules (round-robin, by course, by branch), pipelines with configurable stages, and a Kanban board that is keyboard and touch accessible. |
| FR-CRM-3 | Activity logging: calls, notes, meetings, WhatsApp/SMS/email sent from the record with templates. |
| FR-CRM-4 | Follow-up tasks with reminders and an overdue view; automation rules on stage change. |
| FR-CRM-5 | Convert lead → application → enrollment, carrying data forward without re-entry. |
| FR-CRM-6 | Duplicate detection and merge. |

### 3.18 CMS, Search, Analytics, Platform Ops
| ID | Requirement |
|---|---|
| FR-CMS-1 | Per-tenant public site: pages, blogs, news, events, gallery, FAQ, menus, footer, forms, SEO metadata, sitemap, redirects. |
| FR-SRC-1 | Global search across courses, lessons, questions, users, leads, tickets; typeahead; filters; **results trimmed by permission**. |
| FR-SRC-2 | Saved searches and saved views (shared or private) per entity. |
| FR-ANA-1 | Role-scoped dashboards with widgets that each declare a permission; hidden widgets collapse the grid. |
| FR-ANA-2 | Report builder: pick entity, columns, filters, grouping, aggregation; save, share, schedule to email; CSV/XLSX/PDF export. |
| FR-ANA-3 | Analytics: learner engagement, completion funnel, video drop-off, question analytics, teacher output, revenue, dropout-risk prediction (P5). |
| FR-PLT-1 | Feature flags, background-job console (retry/cancel), storage browser with quotas, webhook endpoints with HMAC signing and delivery logs, API keys with one-time reveal and rotation, health/status page. |
| FR-AUD-1 | Immutable audit log of every mutation with actor, tenant, entity, before/after diff, IP, user agent, correlation id; hash-chained for tamper evidence. |
| FR-AUD-2 | Retention policies, legal hold, GDPR export and erasure (crypto-shredding where records must survive), consent records. |

---

## 4. Non-functional requirements

### 4.1 Performance
| ID | Requirement |
|---|---|
| NFR-PRF-1 | API p95 < 300 ms, p99 < 800 ms for reads at 10k concurrent users (excluding media). |
| NFR-PRF-2 | Video start time p95 < 2 s on a 4 Mbps connection; adaptive bitrate switching under 3 s. |
| NFR-PRF-3 | LCP < 2.5 s, INP < 200 ms, CLS < 0.1 on a mid-tier Android over 4G. |
| NFR-PRF-4 | Exam engine sustains 10,000 concurrent attempts per tenant with autosave < 500 ms p95. |
| NFR-PRF-5 | Any list endpoint returns in < 500 ms at 1M rows via cursor pagination and covering indexes. |
| NFR-PRF-6 | Background jobs: transcode a 60-min 1080p lecture in < 20 min; notifications dispatched < 60 s from trigger. |

### 4.2 Scalability
| ID | Requirement |
|---|---|
| NFR-SCL-1 | Stateless API and web tiers; horizontal autoscale on CPU and request depth. |
| NFR-SCL-2 | Support 5,000 tenants / 5M users / 50M enrollment-progress rows on the shared cluster. |
| NFR-SCL-3 | Read replicas for analytics and reporting; no report query touches the primary. |
| NFR-SCL-4 | Unbounded tables (`audit_logs`, `notifications`, `lesson_progress`, `attempt_answers`) are time-partitioned with an archival job. |
| NFR-SCL-5 | A tenant can be relocated to a dedicated database without code changes. |

### 4.3 Availability & resilience
| ID | Requirement |
|---|---|
| NFR-AVL-1 | 99.9% monthly uptime for the core app; 99.5% for AI features (degrade gracefully, never block learning). |
| NFR-AVL-2 | RPO ≤ 15 min, RTO ≤ 2 h; restore drills quarterly with published results. |
| NFR-AVL-3 | Every external integration fails soft: a down provider produces a queued retry and a clear UI state, never a 500. |
| NFR-AVL-4 | Zero-downtime deploys; expand/contract migrations only; instant rollback path. |

### 4.4 Security
| ID | Requirement |
|---|---|
| NFR-SEC-1 | OWASP ASVS L2. TLS 1.3 in transit, AES-256 at rest; secrets only in Key Vault. |
| NFR-SEC-2 | Deny-by-default authorization on 100% of routes, verified by an automated route-coverage test. |
| NFR-SEC-3 | Zero cross-tenant data access, proven by RLS plus negative integration tests in CI. |
| NFR-SEC-4 | Rate limiting per IP, per user, per tenant, per route class; CAPTCHA on auth and public forms. |
| NFR-SEC-5 | All uploads virus-scanned; content-type sniffed; served from a separate origin with strict CSP. |
| NFR-SEC-6 | PII encrypted at column level where required (phone, DOB, government id); access to PII columns is audited. |
| NFR-SEC-7 | Dependency, container, secret and SAST scans gate every PR; criticals block merge. |
| NFR-SEC-8 | Annual third-party pen test; SOC 2 Type II readiness by end of P5. |

### 4.5 Usability & accessibility
| ID | Requirement |
|---|---|
| NFR-USA-1 | WCAG 2.2 AA across every shipped screen; axe checks fail CI. |
| NFR-USA-2 | Full keyboard operability including all drag-and-drop (equivalent menu action required). |
| NFR-USA-3 | Mobile-first from 360px; touch targets ≥ 44px; no horizontal scroll on any page body. |
| NFR-USA-4 | Light and dark themes with AA contrast in both; respects `prefers-reduced-motion`. |
| NFR-USA-5 | Global command palette (⌘K) and documented keyboard shortcuts. |
| NFR-USA-6 | A first-time user completes their primary task without training (validated in usability tests each phase). |

### 4.6 Internationalization
| ID | Requirement |
|---|---|
| NFR-I18N-1 | All UI strings externalized; no hardcoded copy. |
| NFR-I18N-2 | Locale per tenant and per user; date/number/currency formatting via ICU. |
| NFR-I18N-3 | RTL layout support (Arabic, Urdu). |
| NFR-I18N-4 | Launch locales: en-IN, en-US, hi-IN. Content translation via the AI module. |

### 4.7 Observability
| ID | Requirement |
|---|---|
| NFR-OBS-1 | Structured JSON logs (pino) with correlation id, tenant id, user id; no PII in logs. |
| NFR-OBS-2 | OpenTelemetry traces end-to-end browser → BFF → API → DB. |
| NFR-OBS-3 | Prometheus `/metrics` on API and workers; RED + USE dashboards; queue depth and job latency. |
| NFR-OBS-4 | Alerts on SLO burn rate, error rate, queue backlog, quota exhaustion, failed payments, DLQ depth. |
| NFR-OBS-5 | Public status page fed by real health checks. |

### 4.8 Maintainability & compliance
| ID | Requirement |
|---|---|
| NFR-MNT-1 | ≥ 80% unit coverage on domain services; every endpoint has an integration test; critical journeys have Playwright tests. |
| NFR-MNT-2 | Migrations only; drift check in CI; no `db push` outside local. |
| NFR-MNT-3 | Public API versioned `/api/v1` with a deprecation policy and OpenAPI published. |
| NFR-CMP-1 | GDPR + India DPDP: consent, export, erasure, breach process, DPA, subprocessor list. |
| NFR-CMP-2 | FERPA-aligned handling of student records; parent access strictly scoped to their children. |
| NFR-CMP-3 | Data residency selectable per tenant (India, EU, US) by P5. |

---

## 5. User stories (representative — one epic's worth per role)

**Format:** `As a <role>, I want <capability>, so that <outcome>.` AC = acceptance criteria.

### Student
- **US-STU-1** As a student, I want my dashboard to show exactly what to do next, so I never wonder where I left off.
  *AC:* shows resume-lesson, items due in 7 days, upcoming live classes, unpaid dues; empty state has a CTA; loads < 1.5s on 4G.
- **US-STU-2** As a student, I want to watch lectures at 1.5× with captions and take timestamped notes, so I revise faster.
  *AC:* speed persists per user; captions toggle; note stores the timestamp and jumps back on click; works at 360px.
- **US-STU-3** As a student, I want a mock test with rank and topic-wise analysis, so I know what to fix.
  *AC:* timer is server-authoritative; autosave every 10s; disconnect resumes with remaining time; result shows percentile and weakest 3 topics.
- **US-STU-4** As a student, I want to pay a fee installment from my phone, so access isn't blocked.
  *AC:* gateway redirect; on failure a retry CTA with the reason; receipt emailed; access restored within 10s of webhook.
- **US-STU-5** As a student, I want a verifiable certificate, so employers trust it.
  *AC:* QR opens a public page with holder, course, date, serial, status; revoked certificates show REVOKED.

### Teacher
- **US-TCH-1** As a teacher, I want to paste a YouTube URL and get chapters, notes and 20 MCQs, so I publish in an afternoon.
  *AC:* metadata auto-fetched; jobs show progress; every output is an editable draft flagged AI-generated; failures are retryable.
- **US-TCH-2** As a teacher, I want a grading queue with a rubric and AI-drafted feedback, so grading takes half the time.
  *AC:* anonymized mode; rubric scores roll into the gradebook; AI feedback requires explicit teacher confirmation; bulk release.
- **US-TCH-3** As a teacher, I want an at-risk list per batch, so I intervene early.
  *AC:* ranks by attendance + progress + last activity + recent scores; one click to message selected students.
- **US-TCH-4** As a teacher, I want to schedule a live class that auto-marks attendance and attaches the recording.
  *AC:* conflict warning; reminders at T-24h/1h/10m; attendance derived from a configurable presence threshold and overridable.

### Institute Admin / Academic Head
- **US-ADM-1** As an admin, I want to import 2,000 students from Excel with a dry run, so I onboard in a day.
  *AC:* column mapping UI; validation report with row numbers; commit is atomic; invitations optional; result downloadable.
- **US-ADM-2** As an academic head, I want to approve courses before publish, so quality is enforced.
  *AC:* configurable chain; reviewer comments; version diff; publish blocked until approved; all steps audited.
- **US-ADM-3** As an admin, I want to create a custom role and see exactly what changes, so I don't over-grant.
  *AC:* clone from template; permission picker grouped by module; diff preview; affected users listed; sessions refresh in ≤ 60s.

### Owner / Finance / Counsellor / Parent / Recruiter / Super Admin
- **US-OWN-1** As an owner, I want a multi-branch revenue and enrolment dashboard, so I steer weekly not monthly.
  *AC:* branch filter; period compare; drill-through to invoices; no fabricated values — missing data renders an honest state.
- **US-FIN-1** As a finance manager, I want an outstanding-ageing report with a one-click reminder run.
  *AC:* buckets 0-30/31-60/61-90/90+; reminder respects preferences and quiet hours; dispatch is logged.
- **US-CNS-1** As a counsellor, I want my lead inbox with due follow-ups and one-tap WhatsApp templates.
  *AC:* overdue first; call log with outcome; template merge fields; conversion attributed to me.
- **US-PAR-1** As a parent, I want a weekly digest of attendance, marks and dues, so I stay informed without logging in.
  *AC:* email + WhatsApp; links use a magic link; strictly read-only; covers all my children.
- **US-REC-1** As a recruiter, I want to review shortlisted candidates' profiles and scorecards, and nothing else.
  *AC:* scoped access to the drive's shortlist only; every profile view audited; access expires with the drive.
- **US-SUP-1** As a super admin, I want to provision a tenant with branding, plan and an owner invite in one wizard.
  *AC:* under 3 minutes; partial failure is reported honestly with a retry per step; fully audited.

> The full backlog (≈340 stories) is maintained in the issue tracker, generated from §3.
> Every story must reference its FR id; every FR must have ≥ 1 story before its sprint starts.

---

## 6. Traceability

| Artifact | Rule |
|---|---|
| FR → API | Every FR names its endpoints in `05-API.md`. Unreferenced FRs are not schedulable. |
| FR → permission | Every mutating FR names a permission key in `06-RBAC.md` §5. |
| FR → tests | Every FR has ≥1 case in `09-TESTING-QA.md`; P0 FRs also have a Playwright path. |
| FR → tracker | Every FR appears under an epic in `12-PROGRESS-TRACKER.md`. |
