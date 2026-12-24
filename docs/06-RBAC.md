# 06 — Roles, Permissions & Access Control

Akechi Lms · v1.0 · 2026-07-22
**This is the most important document in the repository.** Authorization built late is
authorization rebuilt. Epic 1 delivers everything here before any feature module ships.

---

## 1. Model

### 1.1 Permission key convention — `module.resource.action`
Lowercase, dot-separated, exactly three parts. Examples:
`course.course.publish` · `assess.attempt.evaluate` · `finance.invoice.refund`.

Wildcards are expanded at check time, most-specific first:
`course.course.publish` ← granted by `course.course.*`, `course.*`, or `*`.

**There is only one dialect.** Frontend, backend, database and documentation use the same
strings. A permission that is not in `packages/authz/catalog.ts` does not exist — the catalog is
the schema, and CI fails on any `@RequirePermission` key that is not in it.

### 1.2 The three enforcement levels
| Level | Mechanism | Purpose |
|---|---|---|
| **API** | `@RequirePermission('…')` + `PermissionsGuard` | The only real security boundary |
| **Route** | Next.js middleware against `config/navigation.ts` | Prevents a dead-end 403 page |
| **Control** | `<Can permission="…">` / `useCan()` | Hides buttons the user cannot use |

Levels 2 and 3 are **UX**. Removing them exposes nothing; removing level 1 exposes everything.

### 1.3 Scopes
A role assignment carries a scope, so "Teacher" means *these* courses, not all courses.

`GLOBAL` (platform) → `ORG` → `TENANT` → `BRANCH` → `DEPARTMENT` → `COURSE` → `BATCH` → `RECORD`

Resolution is **nearest-scope-wins**. A user can hold the same role at several scopes.
Row filtering derives from scope: a `BRANCH`-scoped `student.view` yields
`WHERE tenant_id = ? AND branch_id IN (?)`, applied in the repository via a scope predicate
builder — never hand-written per query.

### 1.4 Resolution order (implemented in `packages/authz`)
```
1. Feature flag / license check      → feature off  ⇒ 404 (hide, don't forbid)
2. Explicit user DENY override       → 403
3. Explicit user ALLOW override      → allow
4. Role grants at the nearest scope  → allow
5. Active delegation within window   → allow
6. Ownership rule (@RequireOwnershipOr) → allow if actor owns the record
7. Default                            → 403
```
Overrides and delegations carry `expiresAt` and a `reason`; every grant, revoke, delegation
and (sampled) denial is written to the audit log.

### 1.5 Session & revocation
Effective grants are resolved once and cached in Redis under `perms:<user>:<tenant>:<pv>` for
60 s. `pv` (permission version) is a JWT claim. Any role/permission/override change bumps `pv`
for the affected users; a request bearing a stale `pv` triggers a silent token re-issue.
**Revocation takes effect in ≤ 60 seconds without forcing a re-login.**

---

## 2. Role matrix

25 system role templates. Every one is clonable and editable per tenant; none is hardcoded.
Scope column shows the default assignment scope.

| Role | Default scope | Purpose | Notable grants | Explicitly denied |
|---|---|---|---|---|
| **Super Admin** | GLOBAL | Platform operator | `*` | — (all actions audited; finance writes require step-up) |
| **Support Executive** (platform) | GLOBAL | Tenant support | read-everything, `identity.user.impersonate` | all writes except tickets |
| **Organization Owner** | ORG | Multi-tenant owner | all tenant modules incl. finance, reports | platform settings |
| **Institute Admin** | TENANT | Runs one institute | everything in the tenant except platform | `tenant.tenant.create` |
| **Principal** | TENANT | Academic + operational head | academics, staff, reports, approvals | finance writes, role editing |
| **Vice Principal** | BRANCH | Branch head | branch academics + attendance + approvals | tenant settings, finance |
| **Academic Head** | DEPARTMENT | Curriculum quality | course approve/publish, curriculum reports, teacher analytics | finance, HR, users |
| **Teacher** | COURSE/BATCH | Teaches | own courses CRUD, content, assessments, grading, attendance, live classes, student progress (own batches) | other teachers' courses, finance, roles |
| **Assistant Teacher** | BATCH | Supports a teacher | content view, grading assist, attendance mark, reply to Q&A | publish, delete, grade release |
| **Course Creator** | TENANT | Builds courses | full authoring + media + submit for review | publish/approve, learner data |
| **Content Writer** | COURSE | Writes lessons | lesson create/update, media upload | publish, assessments, learner data |
| **Video Creator** | COURSE | Produces media | media upload/manage, captions, chapters | course structure, publish |
| **Exam Manager** | TENANT | Owns assessments | assessments CRUD, schedule, publish results, regrade, analytics | course content, finance |
| **Question Paper Creator** | TENANT | Authors questions | question bank CRUD, blueprints | publish assessments, view attempts |
| **Interviewer** | RECORD | Runs interviews | assigned interviews + scorecards | candidate PII beyond the panel, other panels |
| **Student** | RECORD | Learns | own enrollments, learn, attempt, submit, own fees/certificates | any other learner's data |
| **Parent** | RECORD | Guardian | read-only child progress/attendance/grades/fees + pay | everything else; write of any kind except payment |
| **Guest User** | TENANT | Preview | public catalog, preview lessons, CMS | enrollment-gated content |
| **Counsellor** | BRANCH | Admissions | leads, activities, follow-ups, applications, convert | finance writes, academics |
| **HR** | TENANT | People ops | employees, leave, attendance, documents, payroll records | learner academic data |
| **Placement Officer** | TENANT | Placements | job posts, drives, applications, student skill profiles, interview scheduling | grades editing, finance |
| **Recruiter** (external) | RECORD | Hiring partner | shortlisted candidate profiles for their drive only, scorecards they own | everything else; access expires with the drive |
| **Finance Manager** | TENANT | Money | fee plans, invoices, payments, refunds, coupons, finance reports | academics, user roles |
| **Receptionist** | BRANCH | Front desk | enquiry create, attendance mark, visitor log, basic student lookup | grades, finance, PII beyond contact |
| **Marketing** | TENANT | Growth | CMS, campaigns, forms, lead sources, marketing analytics | learner PII, finance |
| **Sales** | BRANCH | Conversion | leads pipeline, quotes/discounts within limits, conversion reports | invoice void/refund, academics |

**Rules:** ① Nothing in the code reads a role *name*. ② Every role is a bundle of catalog keys.
③ System templates are read-only; tenants clone and edit. ④ A tenant must always retain at
least one user with `authz.role.update` (last-admin protection).

---

## 3. Permission catalog structure

~420 keys across 23 modules. Standard action vocabulary, applied consistently:

`view` · `create` · `update` · `delete` · `publish` · `approve` · `submit` · `assign` ·
`export` · `import` · `bulk` · `manage` (settings/config) · `analytics` · plus
module-specific verbs (`enroll.enrollment.transfer`, `assess.assessment.regrade`,
`cert.certificate.revoke`, `identity.user.impersonate`).

`manage` never implies the others — it covers configuration only. There is no implicit
hierarchy except wildcards.

---

## 4. Module × action matrix

● = key exists and is enforced · — = not applicable

| Module (`module.resource`) | view | create | update | delete | publish | approve | assign | export | import | bulk | analytics | manage | Special |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| `identity.user` | ● | ● | ● | ● | — | — | ● | ● | ● | ● | — | ● | `impersonate`, `deactivate`, `reset-mfa` |
| `identity.invitation` | ● | ● | — | ● | — | — | — | — | ● | ● | — | — | `resend` |
| `identity.sso` | ● | ● | ● | ● | — | — | — | — | — | — | — | ● | `test` |
| `tenant.tenant` | ● | ● | ● | — | — | — | — | ● | — | — | ● | ● | `suspend`,`resume`,`archive` |
| `tenant.branding` | ● | — | ● | — | — | — | — | — | — | — | — | ● | `preview` |
| `tenant.domain` | ● | ● | — | ● | — | — | — | — | — | — | — | ● | `verify` |
| `tenant.branch` / `.department` / `.org-unit` | ● | ● | ● | ● | — | — | — | ● | ● | — | — | ● | |
| `authz.role` | ● | ● | ● | ● | — | — | — | ● | — | — | — | ● | `clone`,`preview-diff` |
| `authz.assignment` | ● | ● | — | ● | — | — | ● | ● | — | ● | — | — | `effective` |
| `authz.override` / `.delegation` / `.request` | ● | ● | ● | ● | — | ● | — | — | — | — | — | ● | `expire` |
| `course.course` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | `clone`,`submit`,`archive`,`version` |
| `course.module` / `.unit` / `.lesson` | ● | ● | ● | ● | ● | — | — | — | ● | ● | — | — | `reorder` |
| `course.program` / `.category` / `.template` | ● | ● | ● | ● | ● | — | — | ● | ● | — | — | ● | |
| `content.media` | ● | ● | ● | ● | — | — | — | — | ● | ● | ● | ● | `upload`,`play`,`retry`,`download` |
| `content.caption` / `.chapter` / `.transcript` | ● | ● | ● | ● | — | — | — | ● | ● | — | — | — | `autogenerate` |
| `content.attachment` | ● | ● | — | ● | — | — | — | — | — | ● | — | — | `download` |
| `enroll.enrollment` | ● | ● | ● | ● | — | ● | ● | ● | ● | ● | ● | ● | `self`,`transfer`,`suspend` |
| `enroll.batch` | ● | ● | ● | ● | — | — | ● | ● | ● | ● | ● | ● | `timetable` |
| `learn.course` / `.lesson` | ● | — | — | — | — | — | — | — | — | — | — | — | `access` |
| `learn.progress` | ● | — | ● | — | — | — | — | ● | — | — | ● | — | `write`,`reset` |
| `learn.note` / `.bookmark` / `.goal` | ● | ● | ● | ● | — | — | — | ● | — | — | — | — | |
| `learn.qna` | ● | ● | ● | ● | — | ● | — | — | — | ● | — | ● | `moderate`,`accept` |
| `assess.question` | ● | ● | ● | ● | — | ● | — | ● | ● | ● | ● | ● | `review` |
| `assess.assessment` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | `schedule`,`regrade`,`generate` |
| `assess.attempt` | ● | ● | ● | ● | — | — | — | ● | — | — | ● | ● | `own`,`evaluate`,`void`,`invigilate` |
| `assess.result` | ● | — | ● | — | ● | — | — | ● | — | ● | ● | — | `release`, **`regrade`** (**built 2026-07-27** as its own key, admin only: releasing decides *when* a candidate sees a mark, regrading decides *what the mark is* — for everyone at once, after some of them have been told something else. A teacher who may release their own papers is deliberately not given it) |
| `assess.coding` | ● | ● | ● | ● | — | — | — | — | ● | — | ● | ● | `run` |
| `assign.assignment` | ● | ● | ● | ● | ● | — | ● | ● | ● | ● | ● | ● | `extend`,`remind` |
| `assign.submission` | ● | ● | ● | ● | — | — | ● | ● | — | ● | ● | — | `grade`,`plagiarism`,`return` |
| `assign.rubric` | ● | ● | ● | ● | — | — | — | ● | ● | — | — | ● | `clone` |
| `live.session` | ● | ● | ● | ● | ● | — | ● | ● | — | ● | ● | ● | `join`,`host`,`record` |
| `live.attendance` | ● | ● | ● | — | — | ● | — | ● | ● | ● | ● | ● | `override`, **`manage`** (**built 2026-07-27** as its own key, admin only: marking a register and setting a rule that **bars a learner from sitting an exam** are different authorities, and the second is not a class teacher’s) |
| `live.recording` | ● | — | ● | ● | ● | — | — | — | — | — | ● | ● | `download` |
| `attend.register` / `.record` | ● | ● | ● | ● | ● | ● | — | ● | ● | ● | ● | ● | `qr-checkin` |
| `attend.regularization` | ● | ● | ● | — | — | ● | — | ● | — | ● | — | ● | **built 2026-07-27** as `live.regularization.{request,decide}` — the learner asks, staff decide. Approving is what writes the register, attributed to the **decider**, so a corrected mark always has a named person and a stated reason behind it |
| `grade.scheme` / `.item` | ● | ● | ● | ● | — | — | — | ● | ● | — | — | ● | |
| `grade.grade` | ● | ● | ● | ● | ● | ● | — | ● | ● | ● | ● | ● | `override`,`curve`, **`manage`** (**built 2026-07-27**, admin only: a letter/GPA scale is the institute’s statement of what an A means and applies to courses a teacher does not teach. Editing one band restates every result on every course that reports against it) |
| `grade.transcript` | ● | ● | — | — | ● | ● | — | ● | — | ● | — | ● | |
| `cert.template` | ● | ● | ● | ● | ● | — | — | ● | ● | — | — | ● | `preview` |
| `cert.certificate` | ● | ● | — | ● | — | ● | — | ● | — | ● | ● | ● | `issue`,`revoke`,`verify` |
| `interview.interview` / `.round` / `.panel` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | `schedule` |
| `interview.scorecard` | ● | ● | ● | ● | ● | ● | — | ● | — | ● | ● | ● | `submit` |
| `interview.ai` | ● | — | — | — | — | — | — | — | — | — | ● | ● | `use` |
| `placement.job` / `.application` / `.drive` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | `shortlist`,`offer` |
| `ai.generate` | ● | ● | — | — | — | ● | — | — | — | ● | ● | ● | `course`,`content`, **`question`** (**built 2026-07-27** as its own key — a candidate is *marked* against these, so an institute may want teachers sketching outlines without a model drafting exam questions. None of the three writes anything: adding a generated question is `assess.question.create`) |
| `ai.tutor` / `.assistant` / `.evaluate` | ● | — | — | — | — | — | — | — | — | — | ● | ● | `use` |
| `ai.usage` | ● | — | — | — | — | — | — | ● | — | — | ● | ● | `budget` |
| `search.global` | ● | — | — | — | — | — | — | — | — | — | ● | ● | `query`,`reindex`. **2026-07-27:** results now include people and batches, each trimmed by its **own** key (`identity.user.view`, `learn.batch.view`) rather than by `search.global.query` — which only says "may use search at all". A learner holding it can no longer enumerate the institute’s people by typing a surname, because the directory query is never asked for them |
| `notify.template` | ● | ● | ● | ● | ● | ● | — | ● | ● | — | — | ● | `test` |
| `notify.campaign` / `.rule` | ● | ● | ● | ● | ● | ● | — | ● | — | ● | ● | ● | `send` |
| `report.definition` / `.dashboard` | ● | ● | ● | ● | ● | — | ● | ● | ● | — | ● | ● | `run`,`schedule`,`share` |
| `report.analytics` | ● | — | — | — | — | — | — | ● | — | — | ● | ● | |
| `finance.fee-plan` / `.invoice` / `.payment` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | `issue`,`void`,`pay`,`refund` |
| `finance.coupon` / `.scholarship` / `.tax` | ● | ● | ● | ● | ● | ● | — | ● | ● | ● | ● | ● | **built 2026-07-27** behind one key, **`finance.pricing.manage`** (admin only): these are institute-wide pricing rules, and editing one changes what every bill raised after it charges. Reading them rides on the invoice keys, because the clerk raising a bill has to see what they may charge and what they may take off — but they are not the person who decides the fee policy |
| `crm.lead` / `.pipeline` / `.activity` / `.task` / `.application` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | **built 2026-07-27**, 20 keys. Four splits are the design, not bookkeeping. `crm.lead.assign` is separate from `update` because reassigning decides *whose numbers* an enquiry lands in — a manager's act, not the counsellor's; it also covers the assignment rules, which are the same authority set once instead of one lead at a time. `crm.lead.merge` is separate because a merge is irreversible in practice: two call histories become one. `crm.application.decide` and `.convert` are separate from each other because accepting an applicant is an admissions judgement and turning that acceptance into an account, an invitation and a place on a course is what actually spends a seat. `crm.pipeline.manage` is separate from every lead key because renaming a stage restates every board in the institute |
| `hr.employee` / `.leave` / `.payroll` / `.document` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | |
| `cms.page` / `.post` / `.menu` / `.form` | ● | ● | ● | ● | ● | ● | — | ● | ● | ● | ● | ● | `seo` |
| `platform.flag` / `.apikey` / `.webhook` / `.job` / `.storage` | ● | ● | ● | ● | ● | — | — | ● | — | ● | ● | ● | `override`,`rotate`,`retry`,`replay` |
| `audit.log` | ● | — | — | — | — | — | — | ● | — | — | ● | ● | `restore` (**enforced 2026-07-27**, institute-admin only. Never sufficient alone: a restore also needs the edited record’s **own** update permission, so holding this cannot reach round the side of a module you may not edit) |
| `audit.compliance` | ● | ● | ● | ● | ● | ● | — | ● | — | — | ● | ● | `erase`,`hold` |

---

## 5. Selected role → permission bundles

**Student**
```
learn.*.access, learn.progress.write, learn.note.*, learn.bookmark.*, learn.favorite.*,
learn.goal.*, learn.qna.view, learn.qna.create,
course.catalog.view, enroll.enrollment.self,
assess.attempt.create, assess.attempt.own, assess.result.view,
assign.submission.create, assign.submission.view,
live.session.view, live.session.join,
cert.certificate.view, cert.certificate.verify,
finance.invoice.view, finance.payment.create,
interview.ai.use, ai.tutor.use, search.global.query
```
All keys are additionally row-scoped to `RECORD` = self by the scope predicate builder.

**Teacher** (scope: COURSE/BATCH)
```
course.course.{view,create,update,submit}, course.{module,unit,lesson}.*,
content.media.{view,upload,update,play}, content.{caption,chapter,transcript}.*,
assess.question.*, assess.assessment.{view,create,update,publish,schedule},
assess.attempt.{view,evaluate,analytics}, assess.result.{view,release},
assign.assignment.*, assign.submission.{view,grade,return}, assign.rubric.*,
live.session.*, live.attendance.{view,update,override}, attend.record.*,
grade.grade.{view,update,publish}, grade.item.*,
learn.progress.{view,analytics}, learn.qna.{view,create,moderate,accept},
ai.generate.*, ai.assistant.use, ai.evaluate.use,
notify.campaign.send (own batches), report.analytics.view (own scope)
```
Denied: `course.course.{approve,publish,delete}`, all `finance.*`, all `authz.*`,
`identity.user.*` beyond viewing their own students.

**Parent** (scope: RECORD = linked children)
```
learn.progress.view, grade.grade.view, grade.transcript.view,
attend.record.view, live.session.view,
assign.submission.view, assess.result.view,
finance.invoice.view, finance.payment.create,
cert.certificate.view, notify.* (own preferences only)
```
Every one of these is filtered by the guardian link. No write permission exists other than
payment and their own notification preferences.

> **Built as of 2026-07-27:** the `parent` template grants **`learn.progress.view` only**, and the
> guardian link is now real — `GuardianLink`, created by staff under `identity.guardian.manage`, is
> what scopes the role. `/family` and `/family/[childId]` resolve the children from the signed-in
> guardian's own links before reading anything, and a learner who is not theirs answers **404**
> (a 403 would confirm the child). A parent sees each child's course progress and their gradebook
> line, which is the E16 read model unchanged — so "released results only" is inherited rather than
> re-implemented, and a parent cannot see a result before the learner.
>
> The rest of the block above is still the **target**, not the state. Fees are not there because an
> invoice is raised to the learner and a parent-*payer* needs a billing relationship the finance
> model does not have; attendance, transcripts and the US-PAR-1 weekly digest are unbuilt. Until
> 2026-07-27 the single granted key was enforced by **no route at all**, so the whole persona could
> sign in and reach nothing — the reason this note exists is that a role matrix describing an
> intention reads exactly like one describing a system.

**Admissions Counsellor** (built 2026-07-27, scope: TENANT)
```
crm.pipeline.view, crm.lead.{view,create,update,merge,import,export},
crm.activity.{view,create}, crm.task.{view,create,update},
crm.application.{view,create,update},
course.catalog.view, course.course.view, learn.enrollment.view,
search.global.query, search.saved.*
```
Denied, each for a stated reason: `crm.pipeline.manage` reshapes the board for the whole institute;
`crm.lead.assign` decides whose numbers an enquiry lands in; `crm.application.decide` and `.convert`
accept an applicant and spend a seat on them. All four belong to the admissions head, which in this
build means the institute admin (who holds `crm.*`).

The template exists at all because a module whose only holder is the person who holds everything is
a module nobody can actually be *given* — the shape the 2026-07-27 completeness sweep found wrong
elsewhere. `crm.lead.export` is separate from `view` for the reason every export key is: a file of
names, numbers and email addresses leaving the system is a different act from paging through them
on screen.

**Finance Manager**
```
finance.*  (full)
enroll.enrollment.view, identity.user.view (billing contact fields only)
report.analytics.view, report.definition.*, audit.log.view (finance entities)
```
Denied: everything academic, `authz.*`, `identity.user.update`.

**Recruiter** (external, scope: RECORD = a drive's shortlist, with `expiresAt`)
```
placement.application.view (shortlisted only), placement.job.view,
interview.interview.view, interview.scorecard.{create,submit,view own}
```
Access is granted as a time-boxed `user_permission_override` tied to the drive; it expires
automatically and every profile view is audited.

---

## 6. UI surface binding rules

1. Every sidebar item, tab, dashboard widget, table column group, context-menu entry, bulk
   action, and export/print/share/clone/restore/archive/publish button resolves its permission
   from a **config registry** — `config/navigation.ts`, `config/widgets.ts`,
   `config/actions.ts`. Never from an inline string in a component.
2. A widget the user cannot see collapses the dashboard grid; it never renders a 403 card.
3. A disabled *feature* (flag/plan) is hidden entirely; a disabled *permission* on a visible
   feature renders the control disabled with a tooltip explaining who to ask.
4. AI controls require `ai.*.use` **and** the read permission for whatever data the AI would
   see. The tutor cannot summarize a course the learner is not enrolled in.
5. Bulk actions filter the selection to permitted rows and state plainly how many were skipped.

---

## 7. Implementation — `packages/authz`

```ts
@Controller('courses')
export class CoursesController {
  @Post(':id/publish')
  @RequirePermission('course.course.publish')
  @Scope('COURSE', 'id')                       // narrows to this record's scope
  publish(@Param('id') id: string, @CurrentUser() user: AuthUser) { … }

  @Get(':id')
  @RequireAnyPermission(['course.course.view', 'learn.course.access'])
  findOne(…) { … }

  @Patch(':id')
  @RequireOwnershipOr('course.course.update', { field: 'createdBy' })
  update(…) { … }

  @Get('public/catalog')
  @Public()                                     // explicit, reviewed, rate-limited
  catalog(…) { … }
}
```

Package exports: `PermissionsGuard` · `@RequirePermission` · `@RequireAnyPermission` ·
`@RequireOwnershipOr` · `@Scope` · `@Public` · `catalog.ts` (the single source of keys) ·
`matcher.ts` (wildcard matching, shared verbatim with the frontend) ·
`scopePredicate()` (builds the row filter) · `useCan()` / `<Can>` for React.

**CI gates:**
- `authz:route-coverage` — enumerates every registered route and fails on any without a decorator.
- `authz:catalog-check` — fails on any key used in code that is absent from the catalog, and reports orphaned keys.
- `authz:negative-tests` — for each module, a test asserting 403 without the grant and 404 across tenants.
- The frontend and backend import **the same** `matcher.ts`. A dialect split is structurally impossible.

---

## 8. Audit of access

Written to `audit_logs`: every role create/update/delete · every assignment grant/revoke ·
every override and delegation (with reason and expiry) · every access request decision ·
every impersonation start/stop · every permission **denial** (sampled at 10%, 100% for
`finance.*`, `identity.*`, `audit.*`) · every recruiter/external profile view (100%).

Admin surfaces built on this: **Access Review** ("who has what, and why") · **Effective
Permissions Explorer** ("why can this user do X" with source attribution) · **Expiring Access**
(overrides and delegations lapsing in 7 days) · **Denial Heatmap** (over-restricted roles show
up as repeated denials on the same key, which is how you find a badly designed role).

---

## 9. Phase 4 keys as built (2026-07-27, E20–E24)

The catalog is at **241 keys, 232 enforced on routes**. What Phase 4 added, and the three rules
worth stating because each one is a decision somebody could reasonably have made differently:

**A tool key is not a data key.** `analytics.report.run` and `data.export.create` say a person may
*use* the report builder and the export pipeline. What those tools may show them is decided by the
entity's **own** view key — `learn.enrollment.view`, `crm.lead.view`, `finance.invoice.view`,
`assess.attempt.view`, `live.attendance.view`, `crm.application.view`. Both are checked on every
run, and the second is checked in the service rather than on the route: the route cannot know
which entity a saved report names, and a *shared* report is run by somebody other than its author,
whose grants are the ones that matter. This is what stops a report builder becoming a way around
every other decision in this file.

**A bulk action is the authority of the actions it performs.** There is deliberately no
`crm.lead.bulk`. Reassigning fifty enquiries needs `crm.lead.assign`; deleting them needs
`crm.lead.delete`. The route is guarded on `crm.lead.view` and then checks the acting key once the
body names the action — a bulk key would be a way to hold one of those rights without holding it.
(Same argument as `POST /courses/:id/structure/apply` in E12.2.)

**Reading a panel and filing your own card are different rights.** `interview.scorecard.submit`
gets a panellist their own scorecard back and nothing else — not their colleagues', and not the
aggregate, which is the panel's verdict read through one number. `interview.scorecard.view` is
what shows the whole panel. A panel whose members can read each other before filing is a panel
with one opinion, and that is a property of the product rather than of anybody's discipline.

| Module (`module.resource`) | Keys |
|---|---|
| `analytics.dashboard` | `view` |
| `analytics.report` | `view` · `create` · `update` · `delete` · `run` · `export` · `schedule` |
| `cms.site` | `view` · `manage` (the switch that puts the whole site online) |
| `cms.page` / `cms.post` | `view` · `create` · `update` · `delete` · **`publish`** |
| `placement.job` | `view` · `create` · `update` · `delete` |
| `placement.drive` | `view` · `manage` |
| `placement.application` | `view` · **`own`** · **`apply`** · `update` |
| `placement.report` | `view` |
| `interview.interview` | `view` · `schedule` · `update` |
| `interview.scorecard` | `view` · `submit` |
| `platform.webhook` | `view` · `create` · `update` · `delete` · `retry` |
| `data.view` | `view` · `create` · `update` · `delete` |
| `data.export` | `create` · `view` |

**New role template: `placement-officer`.** The persona E22 exists for, on the counsellor's
argument from E19 — a module whose only holder is the person who holds everything is a module
nobody can actually be given. It runs openings, drives, candidates and panels, and reads the
institute's people, courses and marks. What it is **not** given is `interview.scorecard.submit`: an
officer who could file a scorecard could quietly break a tie on a candidate they arranged the
panel for.

Elsewhere: the **institute admin** gains `analytics.*`, `cms.*`, the placement and interview keys,
`data.*`, `platform.apikey.*`, `platform.webhook.*` and `platform.job.view` — but not
`platform.flag.update`, because a flag is a platform fact and turning one on for one institute is
the operator's call. The **teacher** gains `interview.interview.view` and
`interview.scorecard.submit` (sitting on a panel is normal teaching work; the service refuses a
card for an interview they are not on) plus the report keys — each still bounded by the entity
keys they do and do not hold. The **student** gains `placement.job.view`,
`placement.application.own` and `placement.application.apply`; the service shows them only OPEN
roles, because a list of vacancies you cannot apply for is a rejection delivered in advance.

---

## 10. Phase 5 keys, as built (E25–E28)

Thirty-one keys, bringing the catalog to **272 (263 enforced on routes)**. One new role template,
`hr-manager`. The splits worth knowing:

**HR (18 keys).** `hr.staff.own` is everybody's own record; `hr.staff.view` is the institute's,
and is sensitive. The same shape on leave: `hr.leave.own` is your balance, your history and
anything waiting on *you*; `hr.leave.view` is everybody's leave, which is personal information
about the whole staff at once. `hr.leave.approve` **alone** means the people who report to you —
held together with `hr.leave.view` it means anyone's. It never means your own, whatever the holder
has: self-approval is refused in the service, at every step of every chain.

**Learner insight (4 keys).** Dropout risk is filed under `analytics.*` rather than `ai.*`
deliberately: it is arithmetic over the institute's own records, and filing it under AI would
suggest a model is judging a named person. `analytics.risk.view` is staff-only and sensitive;
`analytics.risk.intervene` is separate because "who may look" and "who may reach out" are
different jobs in most institutes. `learn.path.own` and `ai.interview.practice` are the learner's
own — and there is deliberately **no key anywhere** that reads another person's practice, which is
what makes it a rehearsal rather than an assessment.

**Configuration (4 keys).** `platform.fields.view` and `platform.fields.manage` are two keys
because every *editor* of a course or an enquiry needs to know what fields exist — the form has to
render them — while defining one is an administrator's job; one key would make "a teacher may fill
in the field" and "a teacher may invent fields" the same statement (docs/14 §6). `workflow.rule.*`
configures an approval chain and grants no authority over what the chain decides: a chain
**narrows** the set of people a decision may come from and can never widen it, because every step
still resolves to somebody the catalog already allows.

**Integrity and the marketplace (4 keys).** `assess.attempt.integrity` is the *marker's* key, not
the candidate's — a candidate who could read the tally would know exactly how much the browser
noticed. Reporting the signals needs no key of its own: it happens under `assess.attempt.own`, on
the candidate's own sitting. `marketplace.listing.publish` and `marketplace.listing.import` are
separate because they are opposite risks: publishing sends this institute's work outside its own
walls, and importing decides what its learners will be taught.
