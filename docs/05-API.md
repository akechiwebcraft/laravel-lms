# 05 — API Design & Documentation

Base URL `https://api.akechi.com/v1` · OpenAPI 3.1 published at `/docs` and `/openapi.json`
Akechi Lms · v1.0 · 2026-07-22

---

## 1. Conventions

| Concern | Rule |
|---|---|
| Style | REST, resource-oriented, plural nouns. GraphQL is *not* exposed in v1 (the schema layer is designed so it can be added over the same services). |
| Versioning | Path prefix `/v1`. Breaking changes require `/v2`; deprecations announced via `Deprecation` and `Sunset` headers ≥ 90 days ahead. |
| Auth | `Authorization: Bearer <jwt>` (server-to-server, BFF) or the session cookie (browser → BFF only). API keys use `X-Api-Key` and are scoped. |
| Tenancy | Derived from the token/host. **Never accepted from the body.** A mismatch is 401 + audit. |
| Correlation | `X-Request-Id` accepted or generated; echoed on every response and present in every log line. |
| Idempotency | Required on all POSTs that create money or side effects: `Idempotency-Key` header, stored 24h. |
| Pagination | **Cursor** by default: `?limit=50&cursor=<opaque>` → `meta.cursor.next`. Offset (`?page=&perPage=`) only on small admin lists. |
| Filtering | `?field=value`, `?field[gte]=`, `?field[in]=a,b`, `?q=` for full-text. Documented per endpoint. |
| Sorting | `?sort=-createdAt,title`. Server-side only — the UI never sorts a paginated page client-side. |
| Sparse fields | `?fields=id,title,status` and `?include=modules,instructors` (whitelisted per endpoint). |
| Rate limits | Per IP / user / tenant / route class. Headers: `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`. |
| Payload limits | 1 MB JSON; uploads go through the signed-URL flow, never through the API body. |
| Time | ISO-8601 UTC everywhere (`2026-07-22T09:30:00Z`). Tenant timezone is a display concern. |
| Money | `{ "amountMinor": 250000, "currency": "INR" }`. |
| Long operations | Return `202 Accepted` + a job resource; poll `GET /jobs/:id` or subscribe over Socket.IO. |

### Response envelope
```jsonc
// 200
{ "data": { … }, "meta": { "requestId": "req_01J…" } }
// list
{ "data": [ … ], "meta": { "requestId": "…", "cursor": { "next": "eyJ…", "hasMore": true }, "total": 1240 } }
// error — RFC 7807
{ "type": "https://docs.akechi.com/errors/validation-failed", "title": "Validation failed",
  "status": 422, "code": "VALIDATION_FAILED", "requestId": "req_01J…",
  "errors": [{ "field": "email", "message": "Must be a valid email" }] }
```

### Status codes
`200` ok · `201` created · `202` accepted (async) · `204` no content · `400` malformed ·
`401` unauthenticated · `403` authenticated but not permitted · `404` not found / feature
disabled / other tenant · `409` conflict (idempotency, version, duplicate) · `410` gone ·
`422` validation · `423` locked (e.g. exam window closed) · `429` rate limited ·
`500` server · `503` dependency unavailable (with `Retry-After`).

Every route in the catalog below lists its **permission key**. Routes marked `PUBLIC` carry
`@Public()`; there is no third option.

---

## 2. Auth & identity — `/auth`, `/users`

| Method | Path | Permission | Notes |
|---|---|---|---|
| POST | `/auth/register` | PUBLIC | **Built 2026-09-26.** `{ email, password, name, roleKey }`. `roleKey` must be one of the tenant's own self-registerable roles — every template except `super-admin` (the one `defaultScope: 'GLOBAL'` template; ADR 0016) — re-validated server-side regardless of what the form offered. Tenant is resolved from the host, exactly like `/auth/login`; the web BFF forwards the visitor's real address as `X-Forwarded-Host` since its own call to this API is server-to-server over one fixed internal address (ADR 0017) — never from the request body. No admin-toggle to turn this off per tenant yet — see ADR 0016 |
| GET | `/auth/registerable-roles` | PUBLIC | The roles the caller's resolved tenant's `/signup` page may offer, tenant's own clone preferred over the system template. Same `X-Forwarded-Host` forwarding as `/auth/register` (ADR 0017) |
| POST | `/auth/login` | PUBLIC | Returns tokens or `{ mfaRequired, challengeId }` |
| POST | `/auth/mfa/verify` | PUBLIC | TOTP or recovery code |
| POST | `/auth/otp/request` · `/auth/otp/verify` | PUBLIC | Mobile OTP login |
| GET | `/auth/oauth/:provider` · `/:provider/callback` | PUBLIC | google \| microsoft \| github |
| GET | `/auth/oauth/providers` | PUBLIC | Which providers have credentials — the sign-in page renders buttons for these only |
| POST | `/auth/oauth/exchange` | PUBLIC | **BFF only.** Trades the callback's one-time handoff code for the token pair. The callback creates the session and redirects with `?code=` — never with tokens, which a redirect URL would leave in browser history. Code is SHA-256 at rest, single-use, 2 min TTL (`oauth_handoffs`) |
| POST | `/auth/refresh` | PUBLIC | Rotates; reuse detection revokes the family |
| POST | `/auth/logout` · `/auth/logout-all` | authenticated | |
| POST | `/auth/password/forgot` · `/reset` | PUBLIC | No user-existence disclosure |
| POST | `/auth/password/change` | authenticated | Requires current password |
| GET/POST/DELETE | `/auth/mfa/factors` | authenticated | Enroll / list / remove |
| GET/DELETE | `/auth/sessions` · `/auth/sessions/:id` | authenticated | List & revoke devices |
| GET | `/auth/me` | authenticated | User + memberships + effective permissions + `pv` |
| POST | `/auth/switch-tenant` | authenticated | Mints a token for another membership |
| GET | `/auth/sso/:connection/start` · `/callback` | PUBLIC | OIDC / SAML |
| ALL | `/scim/v2/Users`, `/scim/v2/Groups` | SCIM token | RFC 7644 subset |
| GET | `/tenants/current/members` · `/members/:userId` | `identity.user.view` | **Built.** The people directory: id, name, email, status, joinedAt for ACTIVE members of the caller's institute, `?q=` filtered. Read-only on purpose — it exists so the access screens can name a person, and user administration is the unbuilt module below. `users`/`user_tenant_memberships` are RLS-exempt, so the `tenantId` predicate in the repository **is** the isolation control. |
| GET/POST/PATCH/DELETE | `/users` · `/users/:id` | `identity.user.{view,create,update,delete}` | |
| POST | `/users/import` | `identity.user.import` | 202 → job; supports `?dryRun=true` |
| GET | `/users/export` | `identity.user.export` | 202 → job → signed CSV URL |
| POST | `/users/:id/deactivate` · `/reactivate` | `identity.user.update` | |
| POST | `/users/:id/impersonate` | `identity.user.impersonate` | Time-boxed, audited, finance writes blocked |
| GET/POST | `/users/:id/guardians` | `identity.guardian.{view,manage}` | **Built 2026-07-27.** Who is recorded as a learner's parent or guardian (FR-IDN-13). Both people must belong to the caller's institute, checked against the authenticated tenant **by hand** — `user_tenant_memberships` is RLS-exempt, so an unqualified membership test matches a membership of any institute (it did, once; `test/family.int-spec.ts` pins it). Re-linking revives the soft-deleted row rather than colliding with the unique index |
| PATCH/DELETE | `/guardians/:id` | `identity.guardian.manage` | Re-label or remove a link. Removal ends the parent's access on the next request |
| GET | `/family/children` · `/family/children/:learnerId` | `learn.progress.view` | **Built 2026-07-27.** The parent portal. The learner is resolved from the **signed-in guardian's own links** — a learner who is not theirs is a 404, not a 403, because confirming the child is itself a disclosure (NFR-CMP-2). Returns course progress and the child's E16 gradebook line unchanged, so released-only is inherited rather than re-implemented and a parent cannot see a result before the learner |
| GET/POST/DELETE | `/invitations` · `/invitations/:id` | `identity.invitation.{view,create,delete}` | Create emails the link and also returns the raw token, so an admin can pass it on when mail is not configured |
| POST | `/auth/invitations/lookup` | PUBLIC | `{ token }` → `{ email, tenantName, roleKey, expiresAt, hasAccount }`. POST so the token stays out of access logs. Invalid/expired/spent/revoked all answer one 401 |
| POST | `/auth/invitations/accept` | PUBLIC | `{ token, name?, password? }`. Name and password are **required for a new address and refused for an existing one** — setting a password from an invitation link would turn a forwarded email into a takeover of an account the sender never controlled. Returns `createdAccount`, which is how the BFF knows whether it can sign the person straight in |

## 3. Tenancy — `/tenants`, `/branches`, `/org-units`

| Method | Path | Permission |
|---|---|---|
| GET/POST/PATCH | `/tenants` · `/tenants/:id` | `tenant.tenant.{view,create,update}` |
| POST | `/tenants/current/status` | `tenant.tenant.manage` — **built.** `{ status, reason }`; the reason is required for SUSPENDED and ARCHIVED because support has to be able to answer "why can't we sign in". Enforced for real: `establishSession` refuses a suspended or archived institute (the one point password login, the MFA challenge, the OAuth handoff and switch-tenant all pass through), and the change revokes live sessions — without that second half the status would be decorative for up to 30 days. Nothing is deleted, so the opposite call reverses it. |
| GET/PUT | `/tenants/:id/branding` | `tenant.branding.{view,update}` |
| GET/POST/DELETE | `/tenants/:id/domains` · POST `/domains/:id/verify` | `tenant.domain.manage` |
| GET/PATCH | `/tenants/current/settings` (locale, tz, currency, academic year) | `tenant.settings.{view,update}` — **built.** Split from `tenant.tenant.update`, which now only renames the institute: regional configuration is office administration and the catalog always drew that line, but both keys pointed at one route. `academicYearStartMonth` is one integer with a CHECK constraint, not a term calendar — terms and holidays belong to the attendance epic. |
| GET | `/tenants/current/usage` | `tenant.usage.view` — **built.** Seats (active memberships), courses, hosted bytes (external videos excluded — a YouTube link costs no storage) and this month's AI tokens, each against the plan. `limit: null` is unlimited, a distinct fact from a large limit. Always renders, even over quota: **a quota refuses the next addition, never a read.** |
| GET | `/plans` | `tenant.usage.view` — **built.** The price list and the limits each plan grants. Behind a permission rather than public because plan limits are a competitor's favourite reading; the marketing site publishes what it chooses to. No write route: authoring plans arrives with billing (E18), and an operator setting a limit no invoice reflects would be worse than no editor. |
| CRUD | `/branches`, `/departments`, `/org-units`, `/academic-years`, `/terms` | `tenant.<resource>.*` |

## 4. Authorization — `/roles`, `/permissions`, `/authz`

| Method | Path | Permission |
|---|---|---|
| GET | `/permissions` (catalog, grouped) | `authz.permission.view` |
| GET/POST/PATCH/DELETE | `/roles` · `/roles/:id` | `authz.role.{view,create,update,delete}` |
| POST | `/roles/:id/clone` | `authz.role.create` |
| POST | `/roles/:id/preview-diff` | `authz.role.view` — "what changes if I apply this" |
| PUT | `/roles/:id/permissions` | `authz.role.update` |
| GET/POST/DELETE | `/users/:id/roles` | `authz.assignment.{view,create,delete}` — body carries `scopeType`/`scopeId` |
| GET | `/authz/users/:id/effective?scopeType=&scopeId=` | `authz.assignment.view` — with source attribution |
| POST | `/authz/check` · `/authz/check-many` | authenticated | Self-check only unless `authz.assignment.view` |
| CRUD | `/authz/overrides`, `/authz/delegations`, `/authz/access-requests` | `authz.override.*`, `authz.delegation.*`, `authz.request.*` |

## 5. Catalog & courses — `/courses`, `/programs`

| Method | Path | Permission |
|---|---|---|
| GET | `/courses` (filters: status, category, level, instructor, q) | `course.course.view` |
| POST/GET/PATCH/DELETE | `/courses` · `/courses/:id` | `course.course.{create,view,update,delete}` |
| POST | `/courses/:id/clone` | `course.course.create` |
| GET/POST | `/courses/:id/versions` · GET `/versions/:n` · GET `/versions/:a/diff/:b` | `course.course.view` |
| POST | `/courses/:id/submit-review` | `course.course.submit` |
| POST | `/courses/:id/approve` · `/reject` (body: comments) | `course.course.approve` |
| POST | `/courses/:id/publish` (body: `publishAt?`) · `/unpublish` · `/archive` | `course.course.publish` |
| CRUD | `/courses/:id/modules`, `/modules/:id/units`, `/units/:id/lessons` | `course.{module,unit,lesson}.*` |
| POST | `/courses/:id/structure/apply` (body: `outline`) — appends a whole outline in one transaction; the only path by which a generated or imported outline becomes real structure | `course.module.create` **+** `course.unit.create` **+** `course.lesson.create` (all three) |
| PATCH | `/courses/:id/reorder` (body: ordered ids tree) | `course.course.update` |
| GET | `/lessons/:id/content` — the lesson's written content (Markdown source) | `course.course.view` |
| PUT | `/lessons/:id/content` (body: Markdown source, max 50 000 chars; empty → null) | `course.lesson.update` |
| PUT | `/lessons/:id/rules` (release + completion) | `course.lesson.update` |
| CRUD | `/programs`, `/categories`, `/subjects`, `/topics`, `/tags`, `/course-templates` | `course.<resource>.*` |
| GET | `/catalog` (learner-facing, published only) | `course.catalog.view` |

## 6. Content & media — `/media`

| Method | Path | Permission |
|---|---|---|
| POST | `/media/uploads` → signed multipart URLs | `content.media.upload` |
| POST | `/media/uploads/:id/complete` · `/abort` | `content.media.upload` |
| GET | `/media/assets` · `/media/assets/:id` (status, renditions) | `content.media.view` |
| DELETE | `/media/assets/:id` | `content.media.delete` |
| POST | `/media/external` (body: url) → fetched metadata | `content.media.create` |
| GET | `/media/assets/:id/playback` → signed, short-lived HLS URL + token | `content.media.play` |
| CRUD | `/media/assets/:id/{captions,chapters,transcripts}` | `content.{caption,chapter}.*` |
| POST | `/media/assets/:id/retry/:stage` | `content.media.update` |
| GET | `/media/assets/:id/analytics` | `content.media.analytics` |
| CRUD | `/attachments` (polymorphic: entityType, entityId) | `content.attachment.*` |

## 7. Enrollment & batches

| Method | Path | Permission |
|---|---|---|
| GET/POST/PATCH | `/enrollments` · `/enrollments/:id` | `enroll.enrollment.{view,create,update}` |
| POST | `/enrollments/bulk` · `/enrollments/import` | `enroll.enrollment.bulk` / `.import` |
| POST | `/enrollments/:id/transfer` · `/suspend` · `/resume` · `/cancel` | `enroll.enrollment.manage` |
| POST | `/courses/:id/enroll` (self-serve) | `enroll.enrollment.self` |
| CRUD | `/batches`, `/batches/:id/members`, `/batches/:id/teachers`, `/timetable-slots` | `enroll.batch.*` |
| GET/POST | `/waitlists` · POST `/waitlists/:id/promote` | `enroll.waitlist.*` |

## 8. Learning delivery

| Method | Path | Permission |
|---|---|---|
| GET | `/learn/courses/:id` (syllabus + my progress + drip state) | `learn.course.access` |
| GET | `/learn/lessons/:id` | `learn.lesson.access` |
| GET | `/learn/lessons/:id/content` — the reading, for an **enrolled** learner (permission + live enrolment) | `learn.lesson.access` |
| POST | `/learn/lessons/:id/progress` (heartbeat: seconds, percent) | `learn.progress.write` |
| POST | `/learn/lessons/:id/complete` | `learn.progress.write` |
| POST | `/learn/progress/sync` (offline batch replay, ordered, idempotent) | `learn.progress.write` |
| CRUD | `/learn/notes`, `/learn/bookmarks`, `/learn/favorites`, `/learn/goals` | `learn.<resource>.*` |
| GET | `/learn/next-up` | `learn.course.access` |
| CRUD | `/learn/qna` (threads, answers, votes, accept) | `learn.qna.*` |

## 9. Assessment

| Method | Path | Permission |
|---|---|---|
| CRUD | `/question-banks`, `/questions` | `assess.question.{view,create,update,delete}` |
| POST | `/questions/import` (CSV/Word/QTI, dry-run) · GET `/questions/export` | `assess.question.import` / `.export` |
| POST | `/questions/:id/review` (approve/reject) | `assess.question.review` |
| GET | `/questions/:id/stats` (difficulty, discrimination, distractors) | `assess.question.analytics` |
| CRUD | `/assessments` · `/assessments/:id/sections` (E13.2 — built) | `assess.assessment.{view,create,update,delete}` |
| POST | `/assessment-sections/:id/questions` · `/questions/reorder` · DELETE `/paper-questions/:id` (E13.2 — built) | `assess.assessment.update` |
| PUT | `/assessments/:id/targets` (batch targeting; allowed while published) (E13.2 — built) | `assess.assessment.update` |
| POST | `/assessment-sections/:id/fill` (blueprint draw, FR-ASM-5 — **built 2026-07-27.** n questions matching bank/tags/difficulty/type, drawn at random into the section as ordinary links. Applied once at authoring time, **not** re-drawn per candidate: a paper that does not exist until someone sits it has no total before the first sitting and no frozen paper to defend. Reports `available` and `shortfall`, so a bank with six when you asked for ten adds the six and says so) | `assess.assessment.update` |
| POST | `/assessments/:id/publish` · `/close` (E13.2 — built; publishing freezes the paper) · `/schedule` | `assess.assessment.publish` |
| GET | `/learn/assessments` (papers set for me, with why I can or cannot sit them) (E13.3 — built) | `assess.attempt.own` |
| POST | `/assessments/:id/attempts` (start; resumes an open one) (E13.3 — built) | `assess.attempt.create` |
| GET | `/attempts/:id` (resume: answers + server time + remaining) (E13.3 — built) | `assess.attempt.own` |
| PUT | `/attempts/:id/answers` (autosave; a patch per question) (E13.3 — built) | `assess.attempt.own` |
| POST | `/attempts/:id/submit` (E13.3 — built; the deadline submits on contact) | `assess.attempt.own` |
| POST | `/attempts/:id/events` (integrity telemetry) | `assess.attempt.own` |
| GET | `/attempts/:id/result` | `assess.attempt.own` \| `assess.attempt.view` |
| GET | `/assessments/:id/evaluation-queue` (E13.4 — built; anonymised) | `assess.attempt.evaluate` |
| GET | `/assessments/:id/attempts` · `/attempts/:id/review` (**built 2026-07-27** — the register: every sitting, **named**, including the finished ones, read-only. The deliberate opposite of the queue above, which anonymises marking (FR-ASM-9) and drops an attempt as soon as it is fully marked. This key was catalogued and granted to teachers and academic heads from Phase 1 with no route behind it) | `assess.attempt.view` |
| POST | `/attempts/:id/evaluate` (E13.4 — built; manual marks. AI-assisted scoring is a later slice) | `assess.attempt.evaluate` |
| GET | `/assessments/:id/item-analysis` (FR-ASM-11 — **built 2026-07-27.** Difficulty, discrimination (withheld below 10 sittings rather than reported as noise) and distractor analysis, computed from the **sittings**; distractors aggregate by option *text*, because ids differ per candidate) | `assess.result.view` |
| POST | `/assessments/:id/questions/:questionId/regrade` (FR-ASM-14 — **built 2026-07-27.** `RESYNC_KEY` re-marks from the corrected bank key and corrects the snapshot so script and key agree, skipping sittings whose options have since changed rather than guessing; `AWARD_FULL` for an unanswerable question. Reports how many **already-released** results changed) | `assess.result.regrade` |
| POST | `/assessments/:id/release-results` (E13.4 — built; releases only fully-marked attempts) | `assess.result.release` |
| GET | `/learn/attempts/:id/result` · `/learn/assessments/:id/result` (E13.4 — built) | `assess.result.view` |
| GET | `/assessments/:id/{analytics,leaderboard}` | `assess.assessment.analytics` |
| POST | `/coding/run` · `/coding/submit` (sandboxed) | `assess.coding.run` |

## 10. Assignments

`CRUD /assignments` (`assign.assignment.*`) · `POST /assignments/:id/submissions`
(`assign.submission.create`) · `GET /assignments/:id/submissions` (`assign.submission.view`) ·
`POST /submissions/:id/grade` (`assign.submission.grade` — takes `awarded` on an unrubric'd
assignment and `criteria[]` when there is a rubric; the two are mutually exclusive) ·
`POST /submissions/:id/plagiarism` (`assign.submission.plagiarism`) ·
**`PUT /assignments/:id/rubric`** (FR-ASG-4 — **built 2026-07-27.** The whole rubric in one write,
under `assign.assignment.update` rather than a key of its own: a rubric is part of the assignment's
definition, not a separate object. The criteria **own** `maxMarks`, so an assignment with a rubric is
out of their sum; a typed total is refused while one exists, a half-marked rubric is refused by name,
and the rubric cannot change once anything is graded, because replacing it deletes the marks that
justify the grade) ·
`POST /assignments/:id/extensions` (`assign.assignment.extend`) ·
`POST /assignments/:id/remind` (`assign.assignment.remind`) ·
`CRUD /peer-reviews` (`assign.peer.*`).

## 11. Live classes, attendance, gradebook, certificates

| Method | Path | Permission |
|---|---|---|
| CRUD | `/live-sessions` | `live.session.*` |
| GET | `/live-sessions/:id/join` → provider redirect | `live.session.join` |
| POST | `/live/sessions` with `repeat` (FR-LIV-2 — **built 2026-07-27.** A recurrence is **expanded into real rows** sharing a `seriesId`, not stored as a rule with virtual occurrences: attendance, join stamps and cancellation all need a row to attach to. Every occurrence keeps the first class’s time of day and length) | `live.session.create` |
| — | Conflict detection (FR-LIV-2 — **built 2026-07-27.** Checked against the **host’s** diary, the **room** label and the **batch**, over every occurrence before anything is written; a clash refuses the *whole* series, because a half-created term is worse than none. The 409 names the class, the time and which of the three is double-booked. `ignoreConflicts: true` overrides it and the override is in the audit entry. A room is a *label*, not a bookable resource — there is no room model, and a clash is an exact case-insensitive match) | — |
| POST | `/live/sessions/:id/cancel-series` (**built 2026-07-27.** Calls off this class and every one after it in the set; the weeks already held keep their register) | `live.session.update` |
| POST | `/webhooks/meeting/:provider` | PUBLIC (signature-verified) |
| GET | `/live-sessions/:id/attendance` · PATCH override | `live.attendance.{view,update}` |
| GET | `/live-sessions/:id/recordings` | `live.recording.view` |
| GET | `/courses/:courseId/attendance` (FR-ATT-1/2 the course register — **built 2026-07-27.** Classes across, learners down, drawn from the same `AttendanceRecord` rows the per-class sheet writes. A **cancelled class is left out** of everyone’s percentage — it never happened. A learner nobody has marked reports `percent: null`, not 0%) | `live.attendance.view` |
| PUT/DELETE | `/courses/:courseId/attendance/rule` (FR-ATT-2 minimum attendance — **built 2026-07-27.** Its own key because `blocksAssessment` has teeth: it is wired into `AttemptService.start`, so a learner **known** to be below the bar is refused when they try to sit. Unknown ≠ failing — a learner with nothing marked always sits, because an unkept register is the institute’s failure) | `live.attendance.manage` |
| PUT | `/live/sessions/:id/check-in-code` · POST `/live/sessions/:id/check-in` (FR-ATT-1 self check-in — **built 2026-07-27.** The “QR” of the requirement as a code shown in the room. Inside the class window only; more than five minutes in is recorded LATE by the clock, not by judgement. A teacher can still overwrite any of it) | `live.attendance.update` · `live.session.join` |
| GET/POST | `/live/regularizations` · `/live/sessions/:id/regularizations` · `/learn/regularizations` (FR-ATT-3 — **built 2026-07-27.** A learner’s claim that a mark is wrong, with a required reason. The request **never writes the register**) | `live.attendance.view` · `live.regularization.request` |
| POST | `/live/regularizations/:id/decide` (**built 2026-07-27.** Approving is what marks the learner, attributed to the **decider** — so a register that disagrees with the join log has a named person and a stated reason behind it. One open request per learner per class; a rejected one may be raised again) | `live.regularization.decide` |
| PUT | `/courses/:courseId/gradebook/scheme` (FR-GRD-1 weighted categories — **built 2026-07-27.** The whole scheme in one write under `grade.grade.update`, the same authority as changing a mark. Weights must add to 100 and a column may sit in only one category. Drop-lowest works by **proportion**, and a category nobody has been marked in yet is renormalised away rather than capping everyone — uncategorised columns are reported, not silently folded in) | `grade.grade.update` |
| GET/POST/PUT/DELETE | `/grade-scales` (FR-GRD-1 letter + GPA scales — **built 2026-07-27.** Institute-wide bands, so writing one is `grade.grade.manage` rather than the per-course key: editing a band restates every result on every course that reports against it. Three refusals, each a way somebody ends up without a defensible grade — the lowest band must start at 0%, no two bands may share a floor, and grade points are on every band or none. A scale a course still uses cannot be deleted) | `grade.grade.view` / `grade.grade.manage` |
| PUT | `/courses/:courseId/gradebook/scale` (**built 2026-07-27.** Which scale one course reports against; null falls back to the institute default. The letter comes from the percentage that **governs** the learner — the weighted one on a weighted course, never a fallback to the plain one. An unmarked learner gets no letter at all rather than the bottom band) | `grade.grade.update` |
| GET/PUT | `/gradebook/:courseId` (grid) · `/grades/:id` | `grade.grade.{view,update}` |
| POST | `/gradebook/:courseId/publish` | `grade.grade.publish` |
| GET | `/transcripts/:enrollmentId` (PDF) | `grade.transcript.view` |
| CRUD | `/certificate-templates` | `cert.template.*` |
| POST | `/certificates/issue` · `/certificates/bulk-issue` | `cert.certificate.issue` |
| POST | `/certificates/:id/revoke` | `cert.certificate.revoke` |
| GET | `/public/verify/:serial` | **PUBLIC** (rate-limited, no PII beyond name + course) |

## 12. Interview & placement

**Built 2026-07-27 (E22).** The shipped surface, and where it differs from the sketch below:

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/placement/jobs`, `/placement/jobs/:id` | `placement.job.view` | **One route, two audiences.** A learner is served OPEN posts and their own stage; the placement cell sees drafts and application counts. The trim is made in the service from resolved grants — a second "learner endpoint" would be a second place for it to be wrong. |
| POST/PUT/DELETE | `/placement/jobs(/:id)` | `placement.job.{create,update,delete}` | A new post is a DRAFT. |
| POST | `/placement/jobs/:id/status` | `placement.job.update` | Opening and closing a vacancy changes the post, not who may see it. |
| POST | `/placement/jobs/:id/apply` | `placement.application.apply` | **The candidate is the session, never the body.** Eligibility (course, minimum %) is checked here; an unmarked candidate is refused with "no marks recorded yet" rather than "you fell short" — two different facts. |
| GET | `/placement/applications` | `placement.application.own` | Own applications by default; widened to everyone's for a holder of `placement.application.view`. |
| POST | `/placement/applications/:id/stage` | `placement.application.update` | Writes a **high-water mark** alongside the stage, so a rejection after the final round still counts at INTERVIEWED. |
| GET | `/placement/funnel` | `placement.report.view` | Cumulative, from that mark. |
| CRUD | `/placement/drives` | `placement.drive.{view,manage}` | |
| GET | `/interviews(?mine=1)`, `/interviews/:id` | `interview.interview.view` | `mine` is the panellist's own diary. |
| POST/PUT/DELETE | `/interviews(/:id)` | `interview.interview.{schedule,update}` | Everyone named must be a member of this institute — checked by hand, because `user_tenant_memberships` is RLS-exempt. A candidate cannot sit on their own panel. |
| POST | `/interviews/:id/scorecard` | `interview.scorecard.submit` | **Your own card, always.** The route takes no panellist id, refuses anyone not on the panel, and replaces the lines wholesale when re-filed. The panel's scorecards and its aggregate are sent **only** to a holder of `interview.scorecard.view` — a panel that reads each other's verdicts before filing is a panel with one opinion. |

**Not built, with reasons** (see `apps/api/src/modules/placement/placement.module.ts`): the recruiter
portal (an outsider is not a member of any institute — an identity problem, not a placement one),
async video and AI mock interviews (need the upload path and a speech adapter; E26), and a separate
interview question bank (the scorecard's competencies already carry the guidance).

## 13. AI — `/ai`

| Method | Path | Permission |
|---|---|---|
| POST | `/ai/generate/course-outline` | `ai.generate.course` |
| POST | `/ai/generate/lesson-content` **(shipped E12.3: the lesson's written reading)** — later: summary, slides, glossary | `ai.generate.content` |
| POST | `/ai/generate/questions` (**built 2026-07-27, E12.4.** Each generated question is validated against **`createQuestionSchema`** — the very shape `POST /question-banks/:id/questions` accepts — and the ones that fail are **discarded and counted**, so a teacher is told "3 of 5 were usable" rather than silently handed three. ESSAY is never produced: the engine cannot mark one, and an unmarked item holds up a whole result. The requested marks and difficulty are imposed rather than trusted. Draft-only: adding one is `assess.question.create`) | `ai.generate.question` |
| POST | `/ai/generate/flashcards` · `/mindmap` · `/case-study` · `/coding-exercise` | `ai.generate.content` |
| POST | `/ai/transcribe` · `/ai/translate` · `/ai/tts` | `ai.media.process` |
| POST | `/ai/tutor/messages` (RAG over the learner's own enrolled content) | `ai.tutor.use` |
| POST | `/ai/assistant/messages` (staff assistant) | `ai.assistant.use` |
| POST | `/ai/evaluate` (rubric-based draft scoring) | `ai.evaluate.use` |
| GET | `/ai/jobs/:id` | `ai.job.view` |
| GET | `/ai/usage` (tokens, cost per tenant/user/feature) | `ai.usage.view` |

| GET | `/ai/status` — should AI be offered at all (provider present + budget left) | `@Authenticated()` |

All AI endpoints: 202 + job for anything > 5s, per-tenant budget enforced **before** the call,
output persisted as a draft with provenance, prompt/response logged with PII redaction.

**Generated output never writes itself.** A generation returns a draft; it becomes real data
only when the user applies it through the owning module's own endpoint with that module's own
permissions — for a course outline, `POST /courses/:id/structure/apply` (§5); for a lesson
reading, `PUT /lessons/:id/content` (`course.lesson.update`, §5). Neither generation route
writes anything, so a suggestion a learner can see is always one an authorised author saved.
`GET /ai/status` exists so a UI can hide the affordance entirely when a call would fail,
rather than offer a button that 503s.

**Generated lesson content is Markdown source**, bounded by exactly the limit
`PUT /lessons/:id/content` accepts — a suggestion the author would then be refused permission
to save is not a usable suggestion. It needs no sanitisation: the renderer parses source into
React elements and never emits markup (E9.7), so the worst a bad generation produces is an
ugly reading.

## 14. Notifications, search, reports

**Analytics and the report builder (E20 — built 2026-07-27).**

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/analytics/dashboard` | `analytics.dashboard.view` | Widgets each declare the permission governing the records behind them. A widget the caller does not hold is **absent from the payload**, not blanked — a greyed tile still tells you the number exists — and its query is never run. |
| GET | `/reports/entities` | `analytics.report.view` | The closed registry of reportable subjects, trimmed to the caller's grants. The builder's options *are* this list, so the UI cannot ask a question the server will refuse. |
| GET/POST/PUT/DELETE | `/reports(/:id)` | `analytics.report.{view,create,update,delete}` | A **shared report is a shared question**, never a shared answer. Sharing gives colleagues the question, not the pen: only the owner may edit or delete. A colleague's private report is a 404, not a 403. |
| POST | `/reports/:id/run` | `analytics.report.run` + the entity's own view key | A POST because it is recorded and must never be cached. |
| GET | `/reports/:id/export` | `analytics.report.export` + the entity's own view key | CSV. Headers are the column **keys** — the API holds no message catalogue for report labels, and inventing English ones would be a claim about localisation that is not true. |

**The rule this module exists to enforce:** `analytics.report.run` carries **no data rights of its
own**. It says a person may use the report tool; the entity's own key (`learn.enrollment.view`,
`crm.lead.view`, `finance.invoice.view`, …) says what the tool may show them. Both are checked on
every run, and the second is checked in the service rather than on the route — because the route
cannot know which entity a saved report names, and because a shared report is run by somebody
other than its author, whose grants are the ones that matter. Reportable subjects are a **closed
list** in `@akechi/contracts`; there is no path from user input to a table name, a column name or
a raw fragment. Grouped reports aggregate in the database, so a total never silently describes
only the rows that survived the row cap; every run is written to `report_runs`, so "who read what,
and when" is answerable.

**Scheduled reports** (`scheduleFrequency` + `scheduleRecipients` on the definition, guarded by
`analytics.report.schedule`) are composed by the worker into the **notification outbox** — so a
report inherits the retries, delivery log and operator retry button that every other email has.
The message carries the first 20 rows and says how many it left out; there is no attachment,
because the mail port carries text and the export jobs of E24 are the file pipeline that already
exists. Summing money across more than one currency is refused rather than printed.

`CRUD /notification-templates` (`notify.template.*`) · `POST /notification-templates/:id/test`
(`notify.template.test`) · `GET /notifications` (cursor) + `POST /notifications/:id/read` +
`POST /notifications/read-all` (authenticated) · `GET/PUT /notifications/preferences`
(authenticated) · `PUT /notifications/preferences/digest` (authenticated) ·
`CRUD /campaigns`, `/automation-rules` (`notify.campaign.*`).

**Live badge (E11.9, ADR 0012).** `GET /notifications/unread-count?waitFor=N` **long-polls**:
the request is held until the count is no longer `N` or ~25s pass, then answers with the
current count either way — so a timed-out wait is indistinguishable from a plain read and
the response shape never changes. Without `waitFor` it is the plain read it always was. The
route is `@NoTenantTransaction()` (ADR 0006 caps a request's transaction at 10s); each check
opens its own short transaction. Clients loop, and fall back to plain polling if a proxy
refuses to hold requests. The transport can become `LISTEN`/`NOTIFY` or SSE later without
the client changing.

**Email cadence (E11.8).** `IMMEDIATE` (default) · `DAILY` · `WEEKLY`, one setting per user,
returned inside `GET /notifications/preferences`. A digest is *when* the email channel fires,
not a channel of its own — muting a kind in the matrix mutes it everywhere, and the digest
only ever carries what would have been emailed anyway. On a digest cadence `notify()` writes
the in-app row and **no** outbox row; the worker later composes one email covering everything
since the last digest and writes a **single outbox row**, so digests inherit the retry,
backoff, delivery log and operator retry that single messages already have. `lastSentAt` is
stamped only when an email is actually written, so a quiet day never swallows the
notifications that arrive on it.

`GET /search?q=&types=&limit=` (`search.global.query`, **permission-trimmed**) ·
`GET /search/suggest` · `POST /search/reindex` (`search.index.manage`) ·
`CRUD /saved-views`, `/saved-searches`.

**Typeahead (E10.4).** `GET /search/suggest?q=&limit=` carries the **same** key and the same
permission trim as `GET /search`, because a suggestion is a *title* and a title is exactly what
the trim exists to withhold — a looser "just complete the word" lookup would let a learner
discover a draft course by typing three letters. It is implemented as the trimmed search
projected to distinct titles, so there is one access decision rather than two that must agree.
Its floor is one character (search needs two), which is the gap it exists to fill.

**People and batches (E10.5 — built 2026-07-27).** Search now returns four kinds, and each is
trimmed by its **own** permission rather than by the course trim: people on `identity.user.view`,
batches on `learn.batch.view`. A learner who may search their own courses must never be able to
enumerate the institute’s people by typing a common surname — so the query is not merely filtered
afterwards, it is never asked. Content ranks above the directory, so a common name cannot push
the course somebody wanted off the list. Two consequences in the shape: `courseId` and
`courseStatus` are **nullable**, because a person belongs to no course and sending an id there
would land the reader somewhere plausible and wrong; and people/batches are always read from the
database whichever driver is bound, because the external index is course-scoped and a stale hit
here would mean a suspended account still appearing in a directory.

**Saved searches (E10.5).** `GET/POST /saved-searches` · `PATCH/DELETE /saved-searches/:id`
(`search.saved.{view,create,update,delete}`, audited). A saved search stores a **query, never
results**: running a shared one re-applies the *reader's* trim, so sharing cannot leak content —
only the name and the query text, which is why `visibility` is per-search and defaults to
PRIVATE. Read your own plus anyone's SHARED; write only your own, with no moderator override.
A stranger's private search answers **404** (a 403 would confirm an id the caller was never
allowed to learn); their shared one answers **403**, since they can already see it. The stored
`query` is bounded by the live search schema, so a saved search is always one `GET /search` will
accept. `/saved-views` (per-entity list filters) is a P4 slice and does not exist yet.

**Index freshness (E10.3).** Under `SEARCH_DRIVER=meilisearch` the index is kept current by
the mutations themselves: every course/module/unit/lesson write that changes indexed text
resyncs its course after the response is sent. `POST /search/reindex` remains the repair tool
(after a restore, an outage, or a change to what is indexed), not the way the index normally
becomes correct. Two properties are deliberate and worth knowing before relying on them:

- **The course is the unit of invalidation** — a lesson's subtitle is its
  "Course · Module · Unit" trail, so renaming a module rewrites every lesson beneath it.
- **A failed sync never fails the write.** The index can lag or drift; the teacher's save
  cannot. Drift is repaired by the next edit to that course or by a reindex.

Under `SEARCH_DRIVER=postgres` (the default) none of this runs: that driver queries live rows
and there is no index to keep. Access decisions are never taken from the index in either
driver — the learner trim is resolved from live enrolment and publish state, so a stale
document cannot widen what anyone can see.

`CRUD /report-definitions` (`report.definition.*`) · `POST /reports/:id/run` → 202
(`report.report.run`) · `GET /report-runs/:id` · `CRUD /report-schedules` ·
`CRUD /dashboards`, `/dashboard-widgets` (`report.dashboard.*`) ·
`GET /analytics/{overview,learners,courses,revenue,teachers,attendance}` (`report.analytics.view`).

## 15. Finance, CRM, HR, CMS

**Finance** — `CRUD /fee-plans`, `/invoices`, `/payments` (`finance.*`) ·
`POST /invoices/:id/issue|void` · `POST /invoices/:id/payments|refund`.
Still unbuilt: `POST /payments/checkout` → gateway session, `POST /webhooks/payments/:provider`.

**Tax, coupons and scholarships (FR-FIN-2 — built 2026-07-27).**
`GET/POST/PATCH /finance/tax-rates` · `/finance/coupons` · `/finance/scholarships`
(read on `finance.invoice.create`/`view`, write on the new **`finance.pricing.manage`** — these
are institute-wide pricing rules, and editing one changes what every bill raised after it
charges) · `POST/DELETE /finance/invoices/:id/discounts[/:discountId]` (`finance.invoice.create`).
Four rules the arithmetic turns on:

- **discounts come off before tax** — that is what GST and VAT both say, and taxing the
  undiscounted amount overcharges the learner and overstates what the institute owes;
- an invoice-level discount is **spread across the lines in proportion**, in integers, with the
  rounding remainder given to the largest line — a split that loses a paisa is a ledger that
  does not balance, and one that all landed on the zero-rated line would quietly cut the tax;
- the rate name, its basis points and the discount amount are **frozen onto the rows**. A rate
  that changes in April must not restate an invoice raised in March;
- a discount is **refused once money has been taken** — moving the total then moves what was
  owed at the moment of payment, and the honest instrument for that is a credit note.

**Reports (FR-FIN-5 — built 2026-07-27).** `GET /finance/reports/collections`
(`finance.invoice.view`) — billed, collected, refunded, by payment method, by course, and tax
by rate for the window asked about; **outstanding and the ageing table are always as at today**,
because "who owes us money" is not a question about last month, and filtering it by invoice date
would hide exactly the oldest debts it exists to find. Drafts are excluded from billed: a bill
nobody sent is not revenue.

**CRM & admissions (E19, built)** — `GET/POST /crm/pipelines` · `PUT /crm/pipelines/:id`
(`crm.pipeline.view|manage`) · `GET /crm/pipelines/:id/summary` · `GET/POST /crm/leads` ·
`GET/PATCH/DELETE /crm/leads/:id` · `POST /crm/leads/:id/move|assign|activities|tasks` ·
`POST /crm/leads/merge` · `POST /crm/leads/import` (multipart) · `GET /crm/leads/export` (CSV) ·
`GET /crm/tasks` · `PATCH /crm/tasks/:id` · `GET/POST/PUT/DELETE /crm/assignment-rules[/:id]` ·
`GET/POST /crm/applications` · `POST /crm/applications/:id/decision|convert` ·
`POST /public/institutes/:slug/enquiries` (PUBLIC).

A pipeline is written **whole** — name plus the ordered stage list — so reordering is an ordinary
save rather than a position-swapping API that has to be correct under two people dragging at once;
a stage still holding leads cannot be removed. Moving a lead to a `LOST` stage requires a reason
and moving it anywhere else refuses one. Duplicate detection (FR-CRM-6) never blocks a write: the
same person enquiring twice is normal, so capture always succeeds and the merge is offered
afterwards, moving history onto the survivor and filling only its *empty* fields.

`convert` (FR-CRM-5) has three outcomes and says which: **ENROLLED** when the applicant is already
a member, **INVITED** when they are not (an invitation is emailed and nothing is enrolled, because
this product adds people by invitation only), and **ALREADY_ENROLLED** on a repeat press. It reuses
`InvitationService` and `EnrollmentService` rather than writing memberships itself, so the seat
quota and the duplicate-enrolment check are the ones the rest of the product already enforces.

The public capture route is the only unauthenticated write in the module. It names the tenant by
slug, forces `source=WEB`, cannot choose a stage/owner/pipeline (those fields are absent from the
schema, not validated away), notifies nobody, and answers `{received:true}` for an unknown or
suspended institute exactly as for a real one — a 404 there would enumerate institutes. Its rate
limit is an **in-process** fixed window per tenant+IP; docs' CAPTCHA and a shared limiter are E23
work, and the code says so rather than implying it is covered.

**HR** — `CRUD /employees`, `/leave-requests`, `/leave-balances`, `/payroll-runs`,
`/employee-documents` (`hr.*`) · `POST /leave-requests/:id/approve|reject`.

**CMS & the public site (E21 — built 2026-07-27).**

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET/PUT | `/cms/site` | `cms.site.{view,manage}` | Settings, including **the switch that puts the site online**. A site nobody has configured is offline and blank, and stores no row to say so. |
| CRUD | `/cms/pages(/:id)` | `cms.page.{view,create,update,delete}` | |
| POST | `/cms/pages/:id/publish` | `cms.page.publish` | Its own key: writing a page and deciding the world may read it are different acts, and here the second has no session in front of it. `publishedAt` is stamped **once**, on the first publication — a page taken down for a week has not been written twice. |
| CRUD + publish | `/cms/posts(/:id)(/publish)` | `cms.post.*` | Blog, news and events in one resource, separated by `kind`; an EVENT must carry a date, and nothing else may. |
| GET | `/public/institutes/:slug/site`, `/site/pages/:pageSlug`, `/site/posts(/:postSlug)`, `/site/sitemap` | **PUBLIC** | |

**Two switches, always.** Nothing is world-readable unless the institute has put its site online
*and* the item is published. An institute that does not exist, one that is suspended, and one whose
site is off all answer **404** — identical on purpose, so the URL cannot be used to enumerate
customers or spot a launch in preparation. The public path resolves the slug on the unbound client
(`tenants` is already RLS-exempt so a login can find a tenant before it has one) and then binds
`runDetachedInTenant` before reading anything, so this module needs no RLS exemption of its own.
A platform-level `public-site` feature flag (E23) can take every institute's site down at once.

Page and post bodies are Markdown **source**, rendered by the same safe-subset renderer lesson
content uses (E9.7). A CMS that stored HTML would be a stored-XSS hole with a textarea in front of
it, on the one surface with no session at all. The public projection is written as its own shape
rather than derived by deleting fields from the private one — the second approach leaks the next
field somebody adds. The nav is **derived** from published pages, so a menu can never point at a
page that was taken down. `sitemap.xml` is built from the same rule, so it can never advertise a
URL that 404s. **Not built:** a gallery (needs the upload path) and form builder (web-to-lead, E19,
already carries an enquiry form).

## 16. Platform ops

**Built 2026-07-27 (E23).**

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/platform/flags` | `platform.flag.view` | A flag is a **platform** fact — the code either has the branch or it does not — so the definition is global and only the answer is per-tenant. Two institutes can disagree about the answer and cannot disagree about the question. |
| PUT | `/platform/flags/:key` | `platform.flag.update` | `enabled: null` **clears** the override, which is not the same as setting it to today's default. An unknown key reads as **on**: flags here are switches to turn something *off*, so a missing row must not silently withdraw a shipped feature. |
| GET/POST/DELETE | `/platform/api-keys(/:id)` | `platform.apikey.{view,create,delete}` | Only a hash is stored; the plaintext exists once, in the create response, and the screen says so. **Scopes are checked against the creator's own grants** — a key that outlived its owner's authority is a privilege escalation with an audit trail pointing at the wrong person. Revocation keeps the row: "what did that key do" is the question an incident asks. |
| CRUD | `/platform/webhooks(/:id)` | `platform.webhook.{view,create,update,delete}` | The signing secret is shown once, like a key. Subscribing to an event this product never emits is **refused** — an integration waiting forever for a call that cannot come is the same class of lie as a fabricated dashboard. |
| GET | `/platform/webhook-deliveries` | `platform.webhook.view` | Cursor-paginated attempt log. |
| POST | `/platform/webhook-deliveries/:id/retry` | `platform.webhook.retry` | **Failed only.** Re-sending a delivered webhook duplicates the event on the receiver's side. |
| GET | `/platform/jobs` | `platform.job.view` | Counts of **real rows** in real tables (outbox, webhook deliveries, exports) with each queue's last success. No queue-depth gauge and no throughput graph: there is no queue server to ask and no metrics store to read. |
| GET | `/public/status` | **PUBLIC** | Probes what this process can actually reach and reports nothing else. The people who most need it are the ones who cannot sign in to ask. |

**Delivery.** `POST` with `akechi-event` and `akechi-signature: t=<unix>,v1=<hmac-sha256 of
"t.body">`. The timestamp is inside the signed material, so a captured delivery cannot be replayed
a week later with the signature still checking out. Rows are written by `WebhookPublisher` **inside
the producing transaction** — the same transactional outbox as notification email (E11.5), so a
webhook never announces something that rolled back, and a dead worker delays delivery rather than
losing it. Backoff 1m/5m/25m/~2h/~10h, then FAILED. Redirects are deliberately not followed: a 3xx
on a signed POST is how a delivery ends up at a host the institute never configured. An endpoint
switched off after a row was queued gets nothing, and the row says why.

**Not built, with reasons** (`apps/api/src/modules/platform/platform.module.ts`): **API-key
authentication** — keys can be minted, scoped, listed and revoked and their hashes stored
properly, but no request path accepts one yet; wiring a second authentication scheme into the
guard chain is its own work, and the screen says so rather than implying a way in that does not
exist. **A storage browser** — the storage port has no `list`, and one that worked only on local
disk would mislead exactly the operator it exists to help.

`GET /storage/objects`, `GET /storage/usage` (`platform.storage.*`) ·
`GET /audit-logs` (cursor, filters), `GET /audit-logs/:entityType/:id/history`, `GET /audit-logs/verify` (`audit.log.view`) ·
**`GET /audit-logs/export`** (`audit.log.export` — **built.** Filtered CSV, capped at 10,000 rows and it reports when it truncated. `before`/`after` are deliberately not columns: arbitrarily deep JSON flattened into a cell is unreadable to a spreadsheet and unverifiable to an auditor, so the row `hash` is included instead and an extract can be checked against the chain it came from) ·
**`GET` / `POST /audit-logs/:id/restore`** (`audit.log.restore` — **built 2026-07-27.** GET previews the field-level diff, POST applies it. The design problem this once named is answered by reading the entry’s **`after`**, not its `before`: the interceptor stores `before` as the *request body* — intent — while `after` is the handler’s own response and so a real projection of the record at that moment. “Restore” therefore means *pick the version you want back*. Four constraints keep it safe: a **registry** of restorable entity types and their authored-text fields (anything else is refused by name); the record’s **own update permission** required alongside the restore key; the entry’s hash **recomputed** before anything is written; and the restore **appended** to the chain as a new entry, never a rewrite. A soft-deleted record is brought back as part of it) ·
`GET /health`, `/health/ready`, `/metrics` (PUBLIC / internal only).

### Compliance — `/compliance` (built)

Three features, and **the order they apply in is the feature**: a legal hold beats retention, and it
beats erasure. Everything below obeys that, because a deletion job that could outrun a court order
would be worse than having no job at all.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET/POST | `/compliance/retention` | `audit.compliance.{view,manage}` | One policy per subject (`AUDIT_LOG`, `SESSION`, `NOTIFICATION`, `NOTIFICATION_DELIVERY` — a closed list of things this product can actually delete without breaking a foreign key; a policy claiming coverage the code cannot deliver is a compliance promise that fails at the worst moment). 1–3650 days, enforced by a CHECK constraint as well as by Zod. |
| DELETE | `/compliance/retention/:subject` | `audit.compliance.manage` | |
| POST | `/compliance/retention/apply` | `audit.compliance.manage` | Deletes rows past each window and reports the real count per subject, **including zero**. Refuses entirely while a tenant-wide hold is open — partially honouring such a hold is the same as not honouring it. Audit pruning takes the *oldest* rows, so what remains still verifies. Operator-run today, and `lastRunAt: null` keeps "configured" and "has actually run" visibly different states. |
| GET/POST | `/compliance/holds` | `audit.compliance.{view,manage}` | Whole-tenant or entity-scoped. The reason is mandatory: an unexplained hold cannot be safely released by the next person. |
| POST | `/compliance/holds/:id/release` | `audit.compliance.manage` | Stamps `releasedAt`; never deletes, because the fact a hold *existed* is itself evidence. |
| GET/POST | `/compliance/dsr` | `audit.compliance.{view,manage}` | GDPR access or erasure, raised by email against a member of this institute. A request about someone with no membership here is a 404 — the data is not here to give. |
| POST | `/compliance/dsr/:id/decide` | `audit.compliance.manage` | A note is required either way: approvals record the basis, rejections the grounds a regulator may later ask about. |
| GET | `/compliance/dsr/:id/export` | `audit.compliance.manage` | The subject-access document, assembled per request and **never stored** — a file of one person's data sitting on disk is a new liability created by the act of honouring a privacy request. Carries an `omitted` list naming what is deliberately absent and why, so whoever hands it over can answer "is this everything?". |
| POST | `/compliance/dsr/:id/erase` | `audit.compliance.manage` | Separate from the decision, because irreversible work must not happen as a side effect of approving something. Removes authored content, ends the membership, and anonymises the identity **only when no institute still holds a relationship** — one school must not be able to erase a person out of another. **Never rewrites `audit_logs`**: the hash chain would break, and those rows are the evidence the erasure was performed. Refuses under a hold, and records the refusal on the request so it is answerable later. |

---

## 17. Bulk, import, export — the uniform contract

**Built 2026-07-27 (E24).** What shipped is the shape below with one deliberate difference: there
is **no `<module>.<resource>.bulk` permission**. A bulk action is the authority of the actions it
performs — reassigning fifty enquiries is `crm.lead.assign`, fifty times — so a bulk key would be a
way to hold one of those rights without holding it. `POST /crm/leads/bulk` is guarded on
`crm.lead.view` at the route and on the *acting* key once the body names the action, and each row
goes through the **single-record method** rather than an `updateMany`: a mass move that skipped the
lost-reason rule and wrote no activity trail would be a different feature wearing the same name.
The result is a per-row report, like the CSV import's.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET/POST/PUT/DELETE | `/views(/:id)?entity=` | `data.view.{view,create,update,delete}` | A saved view holds a **query, never rows**, so sharing one discloses the question and not the answer. Own plus shared to read, own only to write; a colleague's private view is a 404. One default per person per screen. |
| GET/POST | `/exports` | `data.export.{view,create}` **+ the exported entity's own view key** | An export becomes a **row**, not a download: the request transaction is capped at ten seconds (ADR 0006), and an institute's enrolment history does not fit in it. The worker produces the file through the storage port using the **same report runner** — one definition of what "enrolments" means, so an export can never reach a row a report would have excluded. |
| GET | `/exports/:id/download` | `data.export.view` | Streams through the API rather than handing out a signed URL: the check that this file is this caller's, and unexpired, happens on **every fetch**. A signed URL, once issued, is a bearer token for whoever ends up with it. |

Files expire a day after they are produced and the worker deletes them — a spreadsheet of personal
data in object storage should stop existing on its own rather than when somebody remembers. An
expired job reports EXPIRED on read as well as being swept, so a page open at the moment of expiry
never offers a download that would 400.

The uniform contract the rest of this section describes remains the target for the modules that
have not adopted it yet:

```
POST   /<resource>/bulk        { ids: [], action: "delete"|"assign"|"update", payload: {} }   → 202 job
POST   /<resource>/import      multipart or { uploadId, mapping, dryRun }                     → 202 job
GET    /<resource>/export      ?format=csv|xlsx&filters=…                                     → 202 job → signed URL
GET    /<resource>/:id/history                                                                → audit diffs
```
Permissions: `<module>.<resource>.{bulk,import,export}` and `audit.log.view`.
Import always supports `dryRun=true` returning a per-row validation report before any write.

---

## 18. Webhooks (outbound)

Events: `course.published`, `enrollment.created|completed`, `attempt.submitted|evaluated`,
`assignment.submitted|graded`, `payment.succeeded|failed`, `invoice.issued|overdue`,
`certificate.issued|revoked`, `user.invited|activated`, `lead.created|converted`,
`live_session.started|ended`, `media.ready|failed`.

Delivery: `POST` with headers `X-Akechi-Event`, `X-Akechi-Delivery`, `X-Akechi-Timestamp`,
`X-Akechi-Signature: sha256=<hmac(secret, timestamp + "." + body)>`. Retries at
1m/5m/30m/2h/6h/24h; a 4xx (except 429) stops retrying. Full delivery log with manual replay.
Consumers must treat delivery as at-least-once and dedupe on `X-Akechi-Delivery`.

## 19. Public API for tenants

API keys are tenant-scoped with an explicit permission subset and optional IP allowlist.
Rate limits by plan (e.g. 1k/60k/600k requests per day). The same OpenAPI document powers the
Developer Platform page, so a tenant's integration team reads exactly what we enforce.

## 20. Documentation & contract testing

OpenAPI is **generated from code** (Zod schemas + Nest decorators) — never hand-written, so it
cannot drift. CI fails if: any route lacks `@RequirePermission`/`@Public()`; any route lacks an
OpenAPI operation id and example; the generated spec differs from the committed snapshot without
an accompanying changelog entry. A Spectral lint rule set enforces naming, pagination and error
shape across all endpoints.

---

## 21. Phase 5 endpoints, as built (E25–E28)

### HR (E25) — `/v1/hr/*`

| Route | Key |
|---|---|
| `GET /hr/staff` · `GET /hr/staff/:id` | `hr.staff.view` |
| `GET /hr/staff/me` | `hr.staff.own` |
| `POST /hr/staff` · `PUT /hr/staff/:id` · `DELETE /hr/staff/:id` | `hr.staff.{create,update,delete}` |
| `GET /hr/leave-types` · `POST`/`PUT`/`DELETE /hr/leave-types/:id` | `hr.leavetype.{view,manage}` |
| `PUT /hr/balances` | `hr.balance.manage` |
| `GET /hr/leave` (own + anything awaiting the reader) | `hr.leave.own` |
| `GET /hr/leave/pending` | `hr.leave.view` |
| `POST /hr/leave` | `hr.leave.request` |
| `POST /hr/leave/:id/decide` | `hr.leave.approve` |
| `POST /hr/leave/:id/cancel` | `hr.leave.own` |
| `GET`/`POST /hr/register` · `GET /hr/register/mine` | `hr.attendance.{view,mark,own}` |
| `GET`/`POST /hr/holidays` · `DELETE /hr/holidays/:id` | `hr.holiday.{view,manage}` |
| `GET`/`PUT /hr/settings` | `hr.settings.{view,manage}` |

`halfDays` is **computed** from the institute's working week and holiday list and is never read
from the request body. Paid leave is bounded by the entitlement (pending requests counted against
it); unpaid leave is not, because there is nothing to run out of.

### Learner insight (E26)

| Route | Key |
|---|---|
| `GET /risk` | `analytics.risk.view` |
| `POST /risk/:id/interventions` | `analytics.risk.intervene` |
| `GET /learn/path` | `learn.path.own` |
| `GET`/`POST /practice/interviews` · `GET /practice/interviews/:id` · `POST /practice/interviews/:id/answers` | `ai.interview.practice` |

Risk rows are produced by a **daily worker pass**, not on request: scoring one institute reads
progress, attendance and attempts across every live enrolment, which is exactly the work the
ten-second request transaction exists to keep out of a request (ADR 0006).

### Custom fields and approval chains (E27)

| Route | Key |
|---|---|
| `GET /platform/custom-fields?entity=` | `platform.fields.view` |
| `POST /platform/custom-fields` · `PATCH /platform/custom-fields/:id` | `platform.fields.manage` |
| `GET /workflow/rules` | `workflow.rule.view` |
| `POST`/`PUT`/`DELETE /workflow/rules/:id` | `workflow.rule.manage` |

Values are **not** their own endpoint — they arrive and leave in the entity's own payload as
`customFields`, validated in the service against the tenant's definitions (docs/14 §6). There is
deliberately no generic "decide" route: a decision is made on the record it is about, under that
record's own key.

### Integrity, marketplace and evidence (E28)

| Route | Key |
|---|---|
| `POST /attempts/:id/events` | `assess.attempt.own` (the candidate's own sitting) |
| `GET /attempts/:id/integrity` | `assess.attempt.integrity` |
| `GET /marketplace/listings` | `marketplace.listing.view` |
| `POST /marketplace/listings` · `DELETE /marketplace/listings/:id` | `marketplace.listing.publish` |
| `GET /marketplace/imports` · `POST /marketplace/listings/:id/import` | `marketplace.listing.import` |
| `GET /compliance/evidence` | `audit.compliance.view` |

An import returns a **job row**, not a course: the copy reads the publisher's course and writes the
importer's, and a request is bound to one tenant for its whole transaction. The worker performs it
on the owner connection, which is the one place in this product where a tenant boundary is crossed
on purpose.
