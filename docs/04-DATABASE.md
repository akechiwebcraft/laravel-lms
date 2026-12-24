# 04 — Database Design

PostgreSQL 16 · Prisma 6 · single database, shared schema, RLS-isolated · **~265 tables**
Akechi Lms · v1.0 · 2026-07-22

---

## 1. Conventions (apply to every table unless stated)

| Rule | Detail |
|---|---|
| Primary key | `id UUID` generated as **UUIDv7** (time-ordered → index locality) |
| Tenant column | `tenant_id UUID NOT NULL REFERENCES tenants(id)` on every tenant-owned table; part of every composite index prefix |
| Timestamps | `created_at`, `updated_at` (`timestamptz`, UTC), `deleted_at` nullable for soft delete |
| Actor columns | `created_by`, `updated_by`, `deleted_by` (UUID → users) |
| Naming | `snake_case` plural tables, singular columns; join tables `a_b`; enums UPPER_SNAKE |
| Soft delete | Default for user-authored content. Partial indexes use `WHERE deleted_at IS NULL` |
| Money | `amount_minor BIGINT` + `currency CHAR(3)`. Never `float`/`numeric` for money |
| Custom fields | `custom_fields JSONB NOT NULL DEFAULT '{}'` on every major entity + GIN index |
| Metadata | `metadata JSONB` for integration payloads (never queried for business logic) |
| Optimistic locking | `version INT NOT NULL DEFAULT 0` on concurrently edited entities |
| Ordering | `sort_order INT` with gap-based values (100, 200, …) to make reorder cheap |
| Text search | `search_vector tsvector` generated column + GIN where Postgres FTS is the fallback |
| Soft-unique | Unique constraints include `tenant_id` and are partial on `deleted_at IS NULL` |
| Audit | Every mutation writes an `audit_logs` row via the audit interceptor, not a DB trigger |

### RLS pattern (applied to all tenant-owned tables)
```sql
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON courses
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
```
The app connects as `akechi_app` (no `BYPASSRLS`). Migrations run as `akechi_migrator`.
Platform-wide tables (`tenants`, `permissions`, `plans`) are readable by all and writable only
under a `app.platform_admin = 'on'` setting.

### Partitioning
Range-partitioned by `created_at` (monthly), with an archival job moving cold partitions to
cheap storage: `audit_logs`, `login_logs`, `notifications`, `notification_deliveries`,
`lesson_progress_events`, `attempt_answers`, `video_analytics_events`, `webhook_deliveries`,
`ai_usage`.

### Indexing rules
1. Every FK gets an index. 2. Every list screen's exact filter+sort combination gets a covering
composite index, `tenant_id` first. 3. Partial indexes for hot boolean/status filters.
4. GIN on all `custom_fields` and `tsvector` columns. 5. No index without a query that uses it —
reviewed each phase against `pg_stat_user_indexes`.

---

## 2. Domain table catalog

Count per domain in the header. `†` = partitioned. `*` = has `custom_fields`.

### 2.1 Tenancy & Organization (14)
`tenants*` · `organizations` · `tenant_domains` · `tenant_branding` · `tenant_settings` ·
`tenant_locales` · `branches*` · `departments` · `org_units` (hierarchy for permission scopes) ·
`academic_years` · `terms` · `plans` · `plan_features` · `tenant_quotas`

### 2.2 Identity (18)
`users*` · `user_profiles` · `user_identities` (oauth provider links) · `user_tenant_memberships` ·
`credentials` (argon2 hash, history) · `password_policies` · `password_resets` ·
`email_verifications` · `phone_verifications` · `otp_challenges` · `mfa_factors` ·
`mfa_recovery_codes` · `sessions` · `refresh_tokens` · `invitations` · `oauth_handoffs`
(single-use code bridging the OAuth callback to the BFF, so no token is ever put in a
redirect URL) · `sso_connections` · `scim_tokens` · `impersonation_grants`

**RLS exemptions in this domain** (see `apps/api/prisma/rls.ts` for the full reasoning):
`sessions`, `user_tenant_memberships`, `permission_versions` and `invitations` carry a
`tenant_id` but are exempt, because each is read *in order to determine* the tenant, before
any binding can exist — accepting an invitation is a public request and the invitation is
what says which institute is being joined. Every access is keyed by an unguessable id or by
the authenticated user id, never by a caller-supplied predicate. `oauth_handoffs` has no
`tenant_id` at all, deliberately, so it falls outside the derivation rather than needing an
exemption; the session it points at carries the tenant.

### 2.3 Authorization (12)
`permissions` (global catalog) · `permission_groups` · `roles` · `role_permissions` ·
`user_roles` (with `scope_type`, `scope_id`) · `permission_sets` · `permission_set_items` ·
`user_permission_overrides` (ALLOW/DENY + expiry) · `permission_delegations` ·
`access_requests` · `role_templates` · `permission_versions`

### 2.4 Catalog & Courses (24)
`categories` · `subjects` · `topics` · `sub_topics` · `programs*` · `program_courses` ·
`courses*` · `course_versions` · `course_modules` · `units` · `lessons` · `content_items` ·
`course_outcomes` · `lesson_outcomes` · `course_prerequisites` · `course_tags` · `tags` ·
`course_templates` · `course_approvals` · `course_approval_steps` · `course_reviews` (learner
ratings) · `course_faqs` · `course_resources` · `course_instructors`

### 2.5 Content & Media (19)
`media_assets*` · `media_renditions` · `media_uploads` (chunk sessions) · `transcripts` ·
`transcript_segments` · `captions` · `chapters` · `video_bookmarks` · `video_watermarks` ·
`external_videos` (YouTube/Vimeo metadata cache) · `documents` · `document_pages` ·
`attachments` (polymorphic entity link) · `file_scan_results` · `storage_objects` ·
`storage_quotas` · `in_video_quizzes` · `video_analytics_events†` · `media_jobs`

### 2.6 Enrollment & Batches (13)
`batches*` · `batch_members` · `batch_teachers` · `timetable_slots` · `rooms` ·
`enrollments*` · `enrollment_history` · `waitlists` · `invite_codes` · `enrollment_transfers` ·
`course_access_grants` (manual/temporary access) · `learning_paths` · `learning_path_items`

### 2.7 Learning & Progress (9)
`course_progress` · `lesson_progress` · `lesson_progress_events†` · `learner_notes` ·
`bookmarks` · `favorites` · `learning_goals` · `streaks` · `resume_positions`

### 2.8 Assessment (28)
`question_banks` · `questions*` · `question_versions` · `question_options` ·
`question_matches` (match-pairs) · `question_blanks` · `question_media` · `question_tags` ·
`question_solutions` · `question_stats` (difficulty/discrimination index) ·
`coding_questions` · `coding_test_cases` · `coding_submissions` ·
`assessments*` · `assessment_sections` · `assessment_questions` · `blueprints` ·
`blueprint_rules` · `assessment_rules` · `assessment_targets` (batch/user targeting) ·
`attempts` · `attempt_answers†` · `attempt_events` (integrity telemetry) ·
`evaluations` · `evaluation_queue` · `regrades` · `leaderboards` · `proctoring_incidents`

### 2.9 Assignments (11)
`assignments*` · `assignment_attachments` · `submissions` · `submission_files` ·
`rubrics` · `rubric_criteria` · `rubric_levels` · `rubric_scores` ·
`plagiarism_reports` · `peer_reviews` · `submission_feedback`

### 2.10 Live Classes (10)
`live_sessions*` · `session_participants` · `session_attendance` · `recordings` ·
`session_polls` · `session_poll_responses` · `session_chat_messages` ·
`meeting_provider_accounts` · `session_reminders` · `breakout_rooms`

### 2.11 Attendance (7)
`attendance_registers` · `attendance_records` · `attendance_policies` ·
`regularization_requests` · `holidays` · `holiday_calendars` · `qr_checkins`

### 2.12 Gradebook (9)
`grade_schemes` · `grade_scheme_bands` · `grade_categories` · `grade_items` · `grades` ·
`grade_overrides` · `grade_releases` · `transcripts` · `transcript_lines`

### 2.13 Certificates (6)
`certificate_templates` · `certificate_template_fields` · `certificates` ·
`certificate_verifications` (public lookups log) · `certificate_revocations` · `signatures`

### 2.14 Interview & Placement (14)
`interviews*` · `interview_rounds` · `interview_panels` · `interview_panel_members` ·
`interview_slots` · `interview_questions` · `interview_responses` (async video) ·
`scorecards` · `scorecard_criteria` · `scorecard_scores` · `interview_recordings` ·
`job_posts*` · `job_applications` · `placement_drives`

### 2.15 AI (9)
`ai_providers` · `ai_prompts` (versioned prompt registry) · `ai_jobs` ·
`ai_generations` (input hash, output, provenance) · `ai_conversations` · `ai_messages` ·
`ai_usage†` (tokens, cost, per tenant/user/feature) · `ai_budgets` · `ai_feedback`

### 2.16 Notifications (10)
`notification_templates` · `notification_template_versions` · `notification_categories` ·
`notifications` † · `notification_deliveries` † · `notification_preferences` ·
`digest_schedules` · `push_subscriptions` · `campaigns` · `automation_rules`

### 2.17 Finance (22)
`fee_plans` · `fee_plan_installments` · `student_fee_plans` · `invoices*` · `invoice_lines` ·
`payments` · `payment_methods` · `payment_attempts` · `refunds` · `credit_notes` ·
`wallets` · `wallet_transactions` · `coupons` · `coupon_redemptions` · `discounts` ·
`scholarships` · `tax_rates` · `dunning_attempts` · `subscriptions` (platform SaaS billing) ·
`subscription_items` · `usage_records` · `payouts`

### 2.18 CRM & Admissions (13)
`leads*` · `lead_sources` · `pipelines` · `pipeline_stages` · `lead_activities` ·
`call_logs` · `follow_up_tasks` · `enquiries` · `applications` · `application_documents` ·
`counselling_sessions` · `lead_assignment_rules` · `lead_merges`

### 2.19 HR (15)
`employees*` · `employee_documents` · `designations` · `employment_history` ·
`hr_attendance` · `leave_types` · `leave_policies` · `leave_balances` · `leave_requests` ·
`payroll_runs` · `payslips` · `salary_components` · `employee_salaries` ·
`performance_reviews` · `review_cycles`

### 2.20 CMS (11)
`pages` · `page_versions` · `posts*` · `post_categories` · `menus` · `menu_items` ·
`events` · `galleries` · `gallery_items` · `forms` · `form_submissions`

### 2.21 Search, Reporting & Views (8)
`search_documents` (denormalized fallback index) · `saved_views` · `saved_searches` ·
`report_definitions` · `report_schedules` · `report_runs` · `dashboards` · `dashboard_widgets`

### 2.22 Platform Ops (14)
`feature_flags` · `feature_flag_overrides` · `api_keys` · `api_key_scopes` ·
`webhook_endpoints` · `webhook_subscriptions` · `webhook_deliveries†` ·
`jobs` · `job_runs` · `schedules` · `system_settings` · `announcements` ·
`support_tickets` · `ticket_comments`

### 2.23 Audit & Compliance (9)
`audit_logs†` · `login_logs†` · `data_retention_policies` · `dsr_requests` · `legal_holds` ·
`consent_records` · `webhook_events` (inbound idempotency) · `outbox_events` · `idempotency_keys`

**Total: 265 tables.**

---

## 3. ER diagrams

### 3.1 Tenancy, identity, authorization
```mermaid
erDiagram
  ORGANIZATIONS ||--o{ TENANTS : owns
  TENANTS ||--o{ BRANCHES : has
  TENANTS ||--o{ TENANT_DOMAINS : maps
  TENANTS ||--|| TENANT_BRANDING : styled_by
  TENANTS ||--o{ ORG_UNITS : structures
  TENANTS ||--o{ USER_TENANT_MEMBERSHIPS : includes
  USERS ||--o{ USER_TENANT_MEMBERSHIPS : belongs_to
  USERS ||--o{ USER_IDENTITIES : authenticates_with
  USERS ||--o{ SESSIONS : opens
  SESSIONS ||--o{ REFRESH_TOKENS : rotates
  USERS ||--o{ MFA_FACTORS : secures
  TENANTS ||--o{ ROLES : defines
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : referenced_by
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : assigned_to
  ORG_UNITS ||--o{ USER_ROLES : scopes
  USERS ||--o{ USER_PERMISSION_OVERRIDES : overridden_by
  USERS ||--o{ PERMISSION_DELEGATIONS : delegates
```

### 3.2 Course, content, enrollment, progress
```mermaid
erDiagram
  PROGRAMS ||--o{ PROGRAM_COURSES : bundles
  COURSES ||--o{ PROGRAM_COURSES : part_of
  COURSES ||--o{ COURSE_VERSIONS : versioned_as
  COURSES ||--o{ COURSE_MODULES : contains
  COURSE_MODULES ||--o{ UNITS : contains
  UNITS ||--o{ LESSONS : contains
  LESSONS ||--|| CONTENT_ITEMS : renders
  CONTENT_ITEMS }o--|| MEDIA_ASSETS : may_reference
  MEDIA_ASSETS ||--o{ MEDIA_RENDITIONS : encoded_as
  MEDIA_ASSETS ||--o{ TRANSCRIPTS : transcribed_as
  MEDIA_ASSETS ||--o{ CAPTIONS : captioned_by
  MEDIA_ASSETS ||--o{ CHAPTERS : segmented_by
  COURSES ||--o{ BATCHES : scheduled_as
  BATCHES ||--o{ BATCH_MEMBERS : enrolls
  COURSES ||--o{ ENROLLMENTS : enrolled_by
  USERS ||--o{ ENROLLMENTS : holds
  ENROLLMENTS ||--o{ LESSON_PROGRESS : tracks
  LESSONS ||--o{ LESSON_PROGRESS : measured_by
  ENROLLMENTS ||--|| COURSE_PROGRESS : summarized_by
```

### 3.3 Assessment
```mermaid
erDiagram
  QUESTION_BANKS ||--o{ QUESTIONS : stores
  SUBJECTS ||--o{ TOPICS : has
  TOPICS ||--o{ QUESTIONS : classifies
  QUESTIONS ||--o{ QUESTION_OPTIONS : offers
  QUESTIONS ||--o{ QUESTION_VERSIONS : revised_as
  QUESTIONS ||--o{ CODING_TEST_CASES : validated_by
  ASSESSMENTS ||--o{ ASSESSMENT_SECTIONS : divided_into
  ASSESSMENT_SECTIONS ||--o{ ASSESSMENT_QUESTIONS : includes
  ASSESSMENTS ||--o| BLUEPRINTS : generated_by
  BLUEPRINTS ||--o{ BLUEPRINT_RULES : specifies
  ASSESSMENTS ||--o{ ATTEMPTS : attempted_in
  USERS ||--o{ ATTEMPTS : makes
  ATTEMPTS ||--o{ ATTEMPT_ANSWERS : records
  ATTEMPT_ANSWERS ||--o{ EVALUATIONS : scored_by
  ATTEMPTS ||--o{ ATTEMPT_EVENTS : monitored_by
  ATTEMPTS ||--o{ PROCTORING_INCIDENTS : flags
```

### 3.4 Finance & admissions
```mermaid
erDiagram
  LEADS ||--o{ LEAD_ACTIVITIES : logs
  LEADS ||--o{ FOLLOW_UP_TASKS : schedules
  LEADS ||--o| APPLICATIONS : converts_to
  APPLICATIONS ||--o| ENROLLMENTS : results_in
  FEE_PLANS ||--o{ FEE_PLAN_INSTALLMENTS : schedules
  ENROLLMENTS ||--o{ STUDENT_FEE_PLANS : billed_by
  STUDENT_FEE_PLANS ||--o{ INVOICES : generates
  INVOICES ||--o{ INVOICE_LINES : itemizes
  INVOICES ||--o{ PAYMENTS : settled_by
  PAYMENTS ||--o{ REFUNDS : reversed_by
  REFUNDS ||--|| CREDIT_NOTES : documented_by
  INVOICES ||--o{ DUNNING_ATTEMPTS : chased_by
  COUPONS ||--o{ COUPON_REDEMPTIONS : redeemed_as
```

### 3.5 Assessment→gradebook→certificate chain
```mermaid
erDiagram
  GRADE_SCHEMES ||--o{ GRADE_SCHEME_BANDS : defines
  COURSES ||--o{ GRADE_CATEGORIES : weights
  GRADE_CATEGORIES ||--o{ GRADE_ITEMS : contains
  ASSESSMENTS ||--o| GRADE_ITEMS : feeds
  ASSIGNMENTS ||--o| GRADE_ITEMS : feeds
  ATTENDANCE_REGISTERS ||--o| GRADE_ITEMS : may_feed
  GRADE_ITEMS ||--o{ GRADES : produces
  ENROLLMENTS ||--o{ GRADES : earns
  ENROLLMENTS ||--o| CERTIFICATES : qualifies_for
  CERTIFICATE_TEMPLATES ||--o{ CERTIFICATES : renders
  CERTIFICATES ||--o{ CERTIFICATE_VERIFICATIONS : verified_by
```

---

## 4. Key table definitions (illustrative Prisma)

```prisma
model Course {
  id             String   @id @default(dbgenerated("uuidv7()")) @db.Uuid
  tenantId       String   @map("tenant_id") @db.Uuid
  categoryId     String?  @map("category_id") @db.Uuid
  title          String
  slug           String
  summary        String?
  description    String?
  level          CourseLevel @default(BEGINNER)
  language       String   @default("en")
  status         ContentStatus @default(DRAFT)
  currentVersion Int      @default(1) @map("current_version")
  thumbnailId    String?  @map("thumbnail_id") @db.Uuid
  priceMinor     BigInt   @default(0) @map("price_minor")
  currency       String   @default("INR") @db.Char(3)
  durationMinutes Int?    @map("duration_minutes")
  seats          Int?
  outcomes       CourseOutcome[]
  modules        CourseModule[]
  versions       CourseVersion[]
  enrollments    Enrollment[]
  customFields   Json     @default("{}") @map("custom_fields")
  version        Int      @default(0)
  createdAt      DateTime @default(now()) @map("created_at")
  updatedAt      DateTime @updatedAt @map("updated_at")
  deletedAt      DateTime? @map("deleted_at")
  createdBy      String?  @map("created_by") @db.Uuid

  @@unique([tenantId, slug])
  @@index([tenantId, status, categoryId])
  @@index([tenantId, updatedAt(sort: Desc)])
  @@map("courses")
}

model Attempt {
  id           String   @id @default(dbgenerated("uuidv7()")) @db.Uuid
  tenantId     String   @map("tenant_id") @db.Uuid
  assessmentId String   @map("assessment_id") @db.Uuid
  userId       String   @map("user_id") @db.Uuid
  enrollmentId String?  @map("enrollment_id") @db.Uuid
  attemptNo    Int      @map("attempt_no")
  status       AttemptStatus @default(CREATED)
  paperSnapshot Json    @map("paper_snapshot")   // questions frozen at start
  startedAt    DateTime @map("started_at")
  deadlineAt   DateTime @map("deadline_at")
  submittedAt  DateTime? @map("submitted_at")
  scoreRaw     Decimal? @map("score_raw") @db.Decimal(10,2)
  scorePercent Decimal? @map("score_percent") @db.Decimal(5,2)
  rank         Int?
  integrityScore Int?   @map("integrity_score")
  answers      AttemptAnswer[]

  @@unique([tenantId, assessmentId, userId, attemptNo])
  @@index([tenantId, assessmentId, status])
  @@index([tenantId, userId, submittedAt(sort: Desc)])
  @@map("attempts")
}

model AuditLog {                 // partitioned monthly on created_at
  id           String   @id @default(dbgenerated("uuidv7()")) @db.Uuid
  tenantId     String?  @map("tenant_id") @db.Uuid
  actorId      String?  @map("actor_id") @db.Uuid
  action       String                                   // e.g. course.published
  entityType   String   @map("entity_type")
  entityId     String?  @map("entity_id") @db.Uuid
  before       Json?
  after        Json?
  diff         Json?
  ip           String?
  userAgent    String?  @map("user_agent")
  correlationId String? @map("correlation_id")
  prevHash     String?  @map("prev_hash")               // hash chain
  hash         String                                    // sha256(prev_hash || row)
  createdAt    DateTime @default(now()) @map("created_at")

  @@index([tenantId, entityType, entityId, createdAt(sort: Desc)])
  @@index([tenantId, actorId, createdAt(sort: Desc)])
  @@map("audit_logs")
}
```

---

## 5. Enumerations (selected)

`ContentStatus` DRAFT · IN_REVIEW · APPROVED · PUBLISHED · ARCHIVED
`EnrollmentStatus` PENDING_PAYMENT · ACTIVE · SUSPENDED · COMPLETED · EXPIRED · CANCELLED
`ProgressStatus` NOT_STARTED · IN_PROGRESS · PAUSED · COMPLETED
`AttemptStatus` CREATED · IN_PROGRESS · SUBMITTED · AUTO_SUBMITTED · EVALUATING · EVALUATED · PUBLISHED · REGRADED · VOIDED
`QuestionType` MCQ · MSQ · TRUE_FALSE · SHORT_ANSWER · ESSAY · CODING · FILL_BLANK · MATCH · ORDERING · NUMERIC · MEDIA
`MediaStatus` UPLOADING · SCANNING · QUARANTINED · PROCESSING · TRANSCODING · CAPTIONING · READY · FAILED · ARCHIVED
`ScopeType` GLOBAL · ORG · TENANT · BRANCH · DEPARTMENT · COURSE · BATCH · RECORD
`OverrideEffect` ALLOW · DENY
`InvoiceStatus` DRAFT · ISSUED · PARTIALLY_PAID · PAID · OVERDUE · VOID · REFUNDED
`AttendanceStatus` PRESENT · ABSENT · LATE · EXCUSED · HALF_DAY
`NotificationChannel` IN_APP · EMAIL · SMS · PUSH · WHATSAPP · TELEGRAM

---

## 6. Performance design

**Hot queries and their indexes**

| Query | Index |
|---|---|
| Learner dashboard "continue learning" | `enrollments(tenant_id, user_id, status)` + `course_progress(enrollment_id)` |
| Course catalog with filters | `courses(tenant_id, status, category_id)` partial `deleted_at IS NULL` |
| Gradebook grid (batch × items) | `grades(tenant_id, grade_item_id, enrollment_id)` |
| Exam autosave | `attempt_answers(tenant_id, attempt_id, question_id)` unique |
| Leaderboard | materialized view refreshed per assessment on publish |
| Audit trail for an entity | `audit_logs(tenant_id, entity_type, entity_id, created_at DESC)` |
| Notification inbox | `notifications(tenant_id, user_id, read_at, created_at DESC)` + cursor pagination |
| Lead inbox | `leads(tenant_id, owner_id, stage_id, next_follow_up_at)` |

**Materialized views:** `mv_course_completion`, `mv_learner_engagement_daily`,
`mv_revenue_daily`, `mv_teacher_output`, `mv_question_stats`, `mv_attendance_summary`.
Refreshed on a schedule (1–15 min) by the scheduler worker, never synchronously in a request.

**Read replicas:** all analytics/report/export queries are routed to a replica via a
`@ReadReplica()` decorator; the primary serves only transactional traffic.

**Connection management:** PgBouncer in transaction mode. Prisma pool sized per pod. RLS uses
`SET LOCAL` inside the transaction so it is pooler-safe.

---

## 7. Data lifecycle

| Concern | Rule |
|---|---|
| Soft delete | User content is soft-deleted; a nightly job hard-deletes rows past the tenant's retention window unless under legal hold |
| Archival | Cold partitions (> 13 months) moved to archive storage; queryable on request |
| Tenant offboarding | Suspend → 90-day read-only → export bundle → purge with a signed deletion certificate |
| GDPR erasure | PII columns crypto-shredded (per-user data key destroyed); audit rows keep a tombstone with the actor id anonymized |
| Backups | Automated daily full + 5-min PITR WAL; 35-day retention; geo-redundant; **quarterly restore drill** |
| Migrations | Expand → backfill → contract, always. No destructive step in the same release as the code that stops using the column |

**What is built (2026-07-26).** The lifecycle rules above are the target; several now have tables and
routes behind them rather than only a policy:

- `plans` — the platform price list. Global (no `tenant_id`, so it sits outside the RLS derivation by
  construction) and referenced by `tenants.plan_key` as a **real foreign key**: a dangling plan key
  would make quota resolution fall back silently, which is the one failure mode a limit must not have.
  Limits are nullable and `NULL` means *unlimited* — a different fact from a very large number, so
  enforcement short-circuits on it before counting anything. Counted resources are the ones the schema
  can answer honestly (seats = active memberships, courses, hosted bytes excluding external videos, AI
  tokens this month); there is no `max_students`, because separating students from staff needs role
  resolution per user and a seat count that quietly means something else is worse than none.
- `data_retention_policies` — one row per (tenant, subject), with `retain_days >= 1` enforced by a
  CHECK constraint as well as by Zod. Applied by an explicit route, never at read time: a log that
  shows different rows depending on when you ask has lost the property that made it worth keeping.
  `last_run_at` stays null until it has actually run, so "configured" and "enforced" stay
  distinguishable states.
- `legal_holds` — whole-tenant (`entity_type IS NULL`) or entity-scoped. Released by stamping
  `released_at` rather than deleting, because the fact that a hold existed is itself evidence. A hold
  beats retention and beats erasure; that ordering is the reason the table exists.
- `dsr_requests` — access and erasure modelled as *requests with a status*, not function calls,
  because both need a human decision and an evidence trail: who asked, who approved, when it
  completed. Erasure anonymises the identity only when no institute still holds a membership (one
  school must not erase a person out of another) and deliberately does **not** touch `audit_logs` —
  the hash chain would break, and those rows are the proof the erasure was carried out. That is the
  crypto-shredding shape the GDPR row above describes.

`tenants` also gained `academic_year_start_month` (1–12, CHECK-constrained — a bound that lives only
in one caller is not an invariant), plus `status_reason` and `status_changed_at`. A suspension with no
stated reason is unusable in support: the person who has to answer "why can't we sign in" is never the
one who clicked the button.

---

## 8. Seed data

`prisma/seed/` populates: permission catalog (~420 keys), 25 system role templates, plans and
features, notification templates (en-IN/hi-IN), grade schemes, a demo tenant with 2 branches,
40 users across all roles, 3 programs, 12 courses with real (CC-licensed) content, a question
bank of 300 questions, batches, enrollments, historical progress and attempts, invoices and
payments — enough for every dashboard to render meaningfully in development.
Seeded data is clearly marked `is_demo = true` and is never created in production.
