/**
 * THE PERMISSION CATALOG — the schema of authorization.
 *
 * A permission that is not in this file does not exist. CI fails if any
 * `@RequirePermission(...)` in the codebase references a key that is absent here
 * (`pnpm authz:catalog-check`), and warns on catalogued keys nobody uses.
 *
 * Keys are `module.resource.action`. Descriptions are user-facing: they render in
 * the admin role editor, so write them for a school administrator, not an engineer.
 *
 * This file covers Epic 0–1 (the trust layer) plus the course/content keys needed
 * by the first vertical slice. Modules are added as their epics land — see
 * docs/06-RBAC.md §4 for the full target matrix.
 */

export interface PermissionDefinition {
  key: string;
  module: string;
  resource: string;
  action: string;
  description: string;
  /** System permissions cannot be deleted and are seeded into every tenant. */
  isSystem: boolean;
  /** Marks permissions that expose personal data — used for access reviews. */
  sensitive?: boolean;
}

function def(key: string, description: string, opts: { sensitive?: boolean } = {}): PermissionDefinition {
  const [module, resource, action] = key.split('.');
  if (!module || !resource || !action) {
    throw new Error(`Catalog entry "${key}" is not in module.resource.action form`);
  }
  return { key, module, resource, action, description, isSystem: true, sensitive: opts.sensitive };
}

export const PERMISSIONS: PermissionDefinition[] = [
  // ---- identity ----
  def('identity.user.view', 'See user accounts and their profile details', { sensitive: true }),
  def('identity.user.create', 'Create user accounts directly'),
  def('identity.user.update', 'Edit user accounts'),
  def('identity.user.delete', 'Deactivate or delete user accounts'),
  def('identity.user.import', 'Bulk import users from CSV or Excel'),
  def('identity.user.export', 'Export user lists', { sensitive: true }),
  def('identity.user.impersonate', 'Sign in as another user for support', { sensitive: true }),
  def('identity.invitation.view', 'See pending invitations'),
  def('identity.invitation.create', 'Invite people to this institute'),
  def('identity.invitation.delete', 'Revoke an invitation'),
  def('identity.session.view', 'See active sessions for a user', { sensitive: true }),
  def('identity.session.delete', 'Sign another user out of their devices'),
  def('identity.sso.manage', 'Configure single sign-on for this institute'),
  // A guardian link is what scopes a parent to their own children (FR-IDN-13, NFR-CMP-2), so
  // creating one is an administrative act — never a self-service claim on someone's records.
  def('identity.guardian.view', 'See who is recorded as a learner’s parent or guardian', { sensitive: true }),
  def('identity.guardian.manage', 'Link or unlink a parent or guardian from a learner'),

  // ---- tenant ----
  def('tenant.tenant.view', 'See institute settings'),
  def('tenant.tenant.create', 'Create a new institute on the platform'),
  def('tenant.tenant.update', 'Change institute details'),
  def('tenant.tenant.manage', 'Suspend, resume or archive an institute'),
  def('tenant.branding.view', 'See branding settings'),
  def('tenant.branding.update', 'Change logo, colours and email branding'),
  def('tenant.domain.manage', 'Add and verify custom domains'),
  def('tenant.settings.view', 'See locale, timezone, currency and academic year'),
  def('tenant.settings.update', 'Change locale, timezone, currency and academic year'),
  def('tenant.usage.view', 'See seat, storage and AI usage against the plan'),
  def('tenant.branch.view', 'See branches'),
  def('tenant.branch.create', 'Create a branch'),
  def('tenant.branch.update', 'Edit a branch'),
  def('tenant.branch.delete', 'Remove a branch'),

  // ---- authz ----
  def('authz.permission.view', 'See the permission catalog'),
  def('authz.role.view', 'See roles and what they grant'),
  def('authz.role.create', 'Create or clone a role'),
  def('authz.role.update', 'Change what a role can do'),
  def('authz.role.delete', 'Delete a role'),
  def('authz.assignment.view', 'See who holds which roles'),
  def('authz.assignment.create', 'Assign a role to a user'),
  def('authz.assignment.delete', 'Remove a role from a user'),
  def('authz.override.view', 'See per-user permission overrides'),
  def('authz.override.create', 'Grant or deny a permission for one user'),
  def('authz.override.delete', 'Remove a per-user override'),
  def('authz.review.view', 'Review effective permissions for any user'),
  def('authz.delegation.create', 'Delegate permissions while someone is away'),
  def('authz.request.approve', 'Approve or reject access requests'),

  // ---- audit ----
  def('audit.log.view', 'See the audit trail', { sensitive: true }),
  def('audit.log.export', 'Export audit records', { sensitive: true }),
  def('audit.log.restore', 'Restore a record from an audit diff'),
  def('audit.compliance.view', 'See retention policies and data requests'),
  def('audit.compliance.manage', 'Manage retention, legal holds and erasure requests'),

  // ---- course (first feature slice) ----
  def('course.catalog.view', 'Browse the published course catalog'),
  def('course.category.view', 'See course categories'),
  def('course.category.create', 'Create a course category'),
  def('course.category.update', 'Edit or reorder course categories'),
  def('course.category.delete', 'Remove a course category'),
  def('course.course.view', 'See courses, including drafts'),
  def('course.course.create', 'Create a course'),
  def('course.course.update', 'Edit course content and settings'),
  def('course.course.delete', 'Delete a course'),
  def('course.course.submit', 'Submit a course for academic review'),
  def('course.course.approve', 'Approve or reject a course under review'),
  def('course.course.publish', 'Publish or unpublish a course'),
  def('course.course.archive', 'Archive a course'),
  def('course.module.create', 'Add modules to a course'),
  def('course.module.update', 'Edit or reorder modules'),
  def('course.module.delete', 'Remove modules'),
  def('course.unit.create', 'Add units'),
  def('course.unit.update', 'Edit or reorder units'),
  def('course.unit.delete', 'Remove units'),
  def('course.lesson.create', 'Add lessons'),
  def('course.lesson.update', 'Edit lessons, release and completion rules'),
  def('course.lesson.delete', 'Remove lessons'),

  // ---- content ----
  def('content.media.view', 'See uploaded media and its processing status'),
  def('content.media.upload', 'Upload video, audio and documents'),
  def('content.media.update', 'Replace media or retry processing'),
  def('content.media.delete', 'Delete media'),
  def('content.media.play', 'Play protected media'),
  def('content.caption.update', 'Edit captions and transcripts'),
  def('content.chapter.update', 'Edit video chapters'),

  // ---- learn ----
  def('learn.enrollment.view', 'See who is enrolled in a course'),
  def('learn.enrollment.create', 'Enrol a learner in a course'),
  def('learn.enrollment.delete', 'Remove a learner from a course'),
  def('learn.enrollment.self', 'Join a course yourself using an invite code'),
  def('learn.invite.view', 'See a course’s invite codes'),
  def('learn.invite.create', 'Create an invite code for self-enrolment'),
  def('learn.invite.delete', 'Revoke an invite code'),
  def('learn.batch.view', 'See a course’s batches (sections) and their members'),
  def('learn.batch.create', 'Create a batch (section) in a course'),
  def('learn.batch.update', 'Rename, archive or resize a batch'),
  def('learn.batch.delete', 'Delete a batch'),
  def('learn.batch.assign', 'Add or remove learners from a batch'),
  def('learn.course.access', 'Open an enrolled course'),
  def('learn.lesson.access', 'Open a lesson'),
  def('learn.progress.write', 'Record own learning progress'),
  def('learn.progress.view', 'See learner progress', { sensitive: true }),
  def('learn.note.view', 'Read own notes'),
  def('learn.note.create', 'Take personal notes'),
  def('learn.note.update', 'Edit own notes'),
  def('learn.note.delete', 'Delete own notes'),
  def('learn.qa.view', 'Read the questions and answers on a lesson'),
  def('learn.qa.ask', 'Ask a question on a lesson'),
  def('learn.qa.answer', 'Answer a question on a lesson'),
  def('learn.qa.moderate', 'Resolve or remove any question or answer'),

  // ---- assess (E13) ----
  // Question *banks* have no separate keys on purpose. A bank is a folder of questions and has
  // no life without them: giving it its own resource would mean an administrator could grant
  // "manage banks" and "author questions" apart, which describes no real job. docs/06-RBAC.md §4
  // lists `assess.question` as the resource; this follows it.
  def('assess.question.view', 'See question banks and their questions, including the answer key'),
  def('assess.question.create', 'Create question banks and questions'),
  def('assess.question.update', 'Edit question banks and questions'),
  def('assess.question.delete', 'Delete question banks and questions'),
  // Sections, the questions on a paper and its batch targeting are all `assess.assessment.*`:
  // they are parts of one document, and nobody's job is "may add a section but not a question".
  // `publish` is separate because it is the governance act — it freezes the paper and makes it
  // real to candidates — and it also covers closing, which is the same authority in reverse.
  def('assess.assessment.view', 'See assessments (papers) and how they are built'),
  def('assess.assessment.create', 'Create an assessment'),
  def('assess.assessment.update', 'Edit an assessment, its sections, questions and targeting'),
  def('assess.assessment.delete', 'Delete an assessment'),
  def('assess.assessment.publish', 'Publish or close an assessment'),
  // The learner side. `own` is deliberately not scoped by the key — every route under it resolves
  // the attempt by the authenticated user, because "own" is a row-level fact a permission string
  // cannot carry (the same argument the enrolment gate makes in learn).
  def('assess.attempt.create', 'Start an attempt at an assessment set for you'),
  def('assess.attempt.own', 'See and work on your own attempts'),
  def('assess.attempt.view', 'See learners’ attempts at an assessment', { sensitive: true }),
  def('assess.attempt.evaluate', 'Mark the answers a machine cannot mark'),
  def('assess.result.view', 'See assessment results'),
  def('assess.result.release', 'Release results to learners'),
  // Separate from `release` on purpose. Releasing decides *when* a candidate sees their mark;
  // regrading decides *what the mark is*, for everyone at once and after they may already have
  // been told something else. That is the only act in the module that can make an institute's
  // record disagree with what it published, so it is granted on its own.
  def('assess.result.regrade', 'Re-mark a question across every sitting of a paper'),

  // ---- assign (E14) ----
  def('assign.assignment.view', 'See assignments, including drafts'),
  def('assign.assignment.create', 'Create an assignment'),
  def('assign.assignment.update', 'Edit an assignment'),
  def('assign.assignment.delete', 'Delete an assignment'),
  def('assign.assignment.publish', 'Publish or close an assignment'),
  def('assign.submission.create', 'Hand in your own work'),
  def('assign.submission.view', 'See submissions', { sensitive: true }),
  def('assign.submission.grade', 'Mark a submission and return it'),

  // ---- live (E15) ----
  def('live.session.view', 'See scheduled live classes'),
  def('live.session.create', 'Schedule a live class'),
  def('live.session.update', 'Reschedule or cancel a live class'),
  def('live.session.delete', 'Delete a live class'),
  def('live.session.join', 'Join a live class you are enrolled for'),
  def('live.attendance.view', 'See who attended a class', { sensitive: true }),
  def('live.attendance.update', 'Mark attendance'),
  // Separate from `update` because the rule can bar a learner from sitting an exam — a heavier
  // act than marking a register, and not one a class teacher takes on their own.
  def('live.attendance.manage', 'Set a course’s minimum-attendance rule'),
  def('live.regularization.request', 'Ask for a class’s attendance mark to be corrected'),
  def('live.regularization.decide', 'Approve or reject an attendance correction'),

  // ---- grade (E16) ----
  // No `release` key: assessment results are released by `assess.result.release` and assignment
  // marks are visible once marked. A third gate would let an institute publish a result and hide
  // it again in the same product (see gradebook.schema.ts).
  def('grade.grade.view', 'See the gradebook for a course', { sensitive: true }),
  def('grade.grade.update', 'Override a mark in the gradebook'),
  // Separate from `update` because a scale is institute-wide: editing one band restates every
  // result on every course that reports against it, which is a wider act than changing one mark.
  def('grade.grade.manage', 'Define the institute’s letter and GPA scales'),
  def('grade.grade.own', 'See your own grades'),

  // ---- cert (E17) ----
  // Verification has no key: it is the one public route in the product, because a certificate
  // exists so that someone outside the institute can check it.
  def('cert.template.view', 'See certificate templates'),
  def('cert.template.manage', 'Create and edit certificate templates'),
  def('cert.certificate.view', 'See issued certificates', { sensitive: true }),
  def('cert.certificate.issue', 'Issue a certificate to a learner who has completed a course'),
  def('cert.certificate.revoke', 'Revoke an issued certificate'),
  def('cert.certificate.own', 'See your own certificates'),

  // ---- finance (E18) ----
  def('finance.feeplan.view', 'See fee plans'),
  def('finance.feeplan.manage', 'Create and edit fee plans'),
  def('finance.invoice.view', 'See invoices', { sensitive: true }),
  def('finance.invoice.create', 'Raise an invoice'),
  def('finance.invoice.issue', 'Issue an invoice to a learner'),
  def('finance.invoice.void', 'Void an invoice'),
  def('finance.invoice.refund', 'Refund an invoice as a credit note'),
  def('finance.invoice.own', 'See your own invoices'),
  def('finance.payment.record', 'Record a payment against an invoice'),
  // Tax rates, coupons and scholarships are institute-wide pricing rules: editing one changes what
  // every bill raised after it charges. Separate from `invoice.create`, which puts an existing
  // rule on one invoice — the clerk raising bills is not the person who decides the fee policy.
  def('finance.pricing.manage', 'Set tax rates, coupons and scholarships'),

  // ---- crm & admissions (E19) ----
  // The pipeline is configuration — renaming a stage restates every board in the institute — so it
  // is `manage`, held by the admissions head rather than by every counsellor working the leads.
  def('crm.pipeline.view', 'See admission pipelines and their stages'),
  def('crm.pipeline.manage', 'Create and edit pipelines and their stages'),
  def('crm.lead.view', 'See enquiries and the admissions board', { sensitive: true }),
  def('crm.lead.create', 'Add an enquiry'),
  def('crm.lead.update', 'Edit an enquiry and move it across the board'),
  def('crm.lead.delete', 'Delete an enquiry'),
  // Separate from `update` because reassignment decides whose numbers an enquiry lands in, which
  // is a manager's act rather than the counsellor's own. `rules` is the same authority, set once
  // instead of one lead at a time.
  def('crm.lead.assign', 'Assign an enquiry to a counsellor, and set the assignment rules'),
  def('crm.lead.import', 'Import enquiries from CSV'),
  def('crm.lead.export', 'Export enquiries', { sensitive: true }),
  // A merge is irreversible in practice — two call histories become one — so it is not folded
  // into `update`.
  def('crm.lead.merge', 'Merge duplicate enquiries'),
  def('crm.activity.view', 'See an enquiry’s call and note history', { sensitive: true }),
  def('crm.activity.create', 'Log a call, note or meeting on an enquiry'),
  def('crm.task.view', 'See follow-up tasks'),
  def('crm.task.create', 'Schedule a follow-up'),
  def('crm.task.update', 'Reschedule, reassign or complete a follow-up'),
  def('crm.application.view', 'See applications', { sensitive: true }),
  def('crm.application.create', 'Take an application from an enquiry'),
  def('crm.application.update', 'Edit an application'),
  // The decision and the conversion are separate keys because they are separate acts: accepting an
  // applicant is an admissions judgement, and turning that acceptance into an account, an
  // invitation and a place on a course is what actually spends a seat.
  def('crm.application.decide', 'Accept, reject or withdraw an application'),
  def('crm.application.convert', 'Turn an accepted application into an invitation and an enrolment'),

  // ---- search ----
  def('search.global.query', 'Search across courses and lessons'),
  def('search.index.manage', 'Rebuild the search index for this institute'),
  def('search.saved.view', 'See your saved searches and any shared with you'),
  def('search.saved.create', 'Save a search to re-run later'),
  def('search.saved.update', 'Rename, re-target or share one of your saved searches'),
  def('search.saved.delete', 'Delete one of your saved searches'),

  // ---- ai ----
  def('ai.generate.course', 'Generate a draft course outline with AI'),
  def('ai.generate.content', 'Generate draft written content for a lesson with AI'),
  // Separate again: a candidate is marked against these, so an institute may want teachers
  // sketching outlines without letting a model draft the questions on an exam.
  def('ai.generate.question', 'Generate draft assessment questions with AI'),
  def('ai.usage.view', 'See this institute’s AI usage and budget', { sensitive: true }),

  // ---- notification ----
  def('notification.delivery.view', 'See the email delivery log for this institute', { sensitive: true }),
  def('notification.delivery.retry', 'Re-queue a failed email delivery'),

  // ---- analytics and reports (E20) ----
  // Running a report needs `analytics.report.run` *and* the reported entity's own view key —
  // `learn.enrollment.view` for enrolments, `crm.lead.view` for enquiries, and so on. The second
  // check is what stops the report builder becoming a way around every other decision in this
  // file, and it is made against resolved grants in the service, because a shared report is run
  // by someone other than the person who wrote it.
  def('analytics.dashboard.view', 'See the analytics dashboard'),
  def('analytics.report.view', 'See saved reports'),
  def('analytics.report.create', 'Build a report'),
  def('analytics.report.update', 'Edit a report'),
  def('analytics.report.delete', 'Delete a report'),
  def('analytics.report.run', 'Run a report and read its rows'),
  def('analytics.report.export', 'Download a report as a file', { sensitive: true }),
  def('analytics.report.schedule', 'Have a report emailed on a schedule', { sensitive: true }),

  // ---- public site (E21) ----
  def('cms.site.view', 'See the public website’s settings'),
  def('cms.site.manage', 'Change the public website’s settings, and put it online or offline'),
  def('cms.page.view', 'See website pages, including drafts'),
  def('cms.page.create', 'Add a website page'),
  def('cms.page.update', 'Edit a website page'),
  def('cms.page.delete', 'Delete a website page'),
  // Publishing is its own key everywhere in this product: writing a page and deciding the world
  // may read it are different acts, and on the public site the second one has no session in
  // front of it at all.
  def('cms.page.publish', 'Publish or unpublish a website page'),
  def('cms.post.view', 'See posts, news and events, including drafts'),
  def('cms.post.create', 'Write a post, news item or event'),
  def('cms.post.update', 'Edit a post, news item or event'),
  def('cms.post.delete', 'Delete a post, news item or event'),
  def('cms.post.publish', 'Publish or unpublish a post, news item or event'),

  // ---- placement (E22) ----
  def('placement.job.view', 'See job openings'),
  def('placement.job.create', 'Post a job opening'),
  def('placement.job.update', 'Edit a job opening, and open or close it'),
  def('placement.job.delete', 'Delete a job opening'),
  def('placement.drive.view', 'See placement drives'),
  def('placement.drive.manage', 'Create and edit placement drives'),
  def('placement.application.view', 'See who has applied for a job', { sensitive: true }),
  // A learner's own side. Like every other "own" key in this catalog, the row is resolved from
  // the session — the key says "may apply", the account says whose application it is.
  def('placement.application.own', 'See your own job applications'),
  def('placement.application.apply', 'Apply for a job opening'),
  def('placement.application.update', 'Move an application through the placement funnel'),
  def('placement.report.view', 'See the placement funnel report'),

  // ---- interviews (E22) ----
  def('interview.interview.view', 'See scheduled interviews', { sensitive: true }),
  def('interview.interview.schedule', 'Schedule an interview and name its panel'),
  def('interview.interview.update', 'Reschedule, complete or cancel an interview'),
  // Reading other panellists' verdicts is separate from writing your own: a panel that can see
  // each other's scores before submitting is a panel with one opinion.
  def('interview.scorecard.view', 'See interview scorecards and the panel’s aggregate', { sensitive: true }),
  def('interview.scorecard.submit', 'Submit your own scorecard for an interview you are on'),

  // ---- platform ----
  def('platform.flag.view', 'See feature flags'),
  def('platform.flag.update', 'Turn features on or off'),
  def('platform.job.view', 'See background jobs'),
  def('platform.job.update', 'Retry or cancel background jobs'),
  def('platform.apikey.view', 'See API keys'),
  def('platform.apikey.create', 'Create an API key'),
  def('platform.apikey.delete', 'Revoke an API key'),
  def('platform.webhook.view', 'See webhook endpoints and their delivery history'),
  def('platform.webhook.create', 'Add a webhook endpoint'),
  def('platform.webhook.update', 'Edit a webhook endpoint'),
  def('platform.webhook.delete', 'Delete a webhook endpoint'),
  def('platform.webhook.retry', 'Re-send a failed webhook delivery'),

  // ---- saved views and exports (E24) ----
  def('data.view.view', 'See saved views on list screens'),
  def('data.view.create', 'Save the current filters as a view'),
  def('data.view.update', 'Rename, re-target or share one of your saved views'),
  def('data.view.delete', 'Delete one of your saved views'),
  // An export is a file of records that outlives the request. It needs this key *and* the
  // exported entity's own view key, on the report builder's argument.
  def('data.export.create', 'Export a list to a file', { sensitive: true }),
  def('data.export.view', 'See and download your exports', { sensitive: true }),

  // ---- HR (E25) ----
  def('hr.staff.view', 'See staff records for the whole institute', { sensitive: true }),
  // Everybody's own record, which is not a privilege — it is how a colleague checks their own
  // designation and reporting line without asking HR.
  def('hr.staff.own', 'See your own staff record'),
  def('hr.staff.create', 'Add a staff record for someone who already has an account'),
  def('hr.staff.update', 'Edit a staff record, including exits'),
  def('hr.staff.delete', 'Remove a staff record'),
  def('hr.leavetype.view', 'See the kinds of leave this institute grants'),
  def('hr.leavetype.manage', 'Add, edit or retire a kind of leave'),
  // The split that matters: `own` is your balance and your history; `view` is everybody's, which
  // is personal information about the whole staff at once.
  def('hr.leave.own', 'See your own leave, your balance, and anything waiting on your decision'),
  def('hr.leave.request', 'Apply for leave'),
  def('hr.leave.view', 'See leave across the institute', { sensitive: true }),
  // Holding this alone means the people who report to you. Held with `hr.leave.view` it means
  // anyone's. It never means your own — the service refuses self-approval outright.
  def('hr.leave.approve', 'Approve or decline a leave request'),
  def('hr.balance.manage', 'Set how much leave a colleague is entitled to'),
  def('hr.attendance.view', 'See the staff register', { sensitive: true }),
  def('hr.attendance.own', 'See your own attendance'),
  def('hr.attendance.mark', 'Mark the staff register'),
  def('hr.holiday.view', 'See the holiday calendar'),
  def('hr.holiday.manage', 'Add or remove a holiday'),
  def('hr.settings.view', 'See the institute’s working week'),
  def('hr.settings.manage', 'Change the institute’s working week'),

  // ---- learner insight (E26) ----
  // Dropout risk lives under `analytics` rather than `ai` on purpose: it is arithmetic over this
  // institute's own records, not a generation, and filing it under AI would suggest a model is
  // making a judgement about a named person when nothing of the sort is happening.
  def('analytics.risk.view', 'See which learners may be falling behind, and why', { sensitive: true }),
  // Acting on a score is a person contacting a person. It is logged, audited, and separate from
  // reading, because "who may look" and "who may reach out" are different jobs in most institutes.
  def('analytics.risk.intervene', 'Record that you have followed something up with a learner'),
  def('learn.path.own', 'See what you should study next, and where you are weak'),
  // Practice is private. There is deliberately no key anywhere in this catalog for reading
  // somebody else's rehearsal — that would make it an assessment.
  def('ai.interview.practice', 'Practise an interview with the AI coach'),

  // ---- custom fields and approval chains (E27) ----
  // Two keys, not one (docs/14 §6): every *editor* of a course or an enquiry needs to know what
  // fields exist, because the form has to render them. Defining one is an administrator's job.
  // Collapsing them would make "a teacher may fill in the field" and "a teacher may invent
  // fields" the same statement.
  def('platform.fields.view', 'See what extra fields this institute has added'),
  def('platform.fields.manage', 'Add, edit or archive an extra field'),
  // A chain says who decides and in what order. It never says who may decide *at all* — that is
  // still the subject's own key, checked on its own route — so this grants no authority over
  // leave, only over how leave is routed.
  def('workflow.rule.view', 'See the approval chains this institute has configured'),
  def('workflow.rule.manage', 'Configure an approval chain'),

  // ---- integrity signals and the marketplace (E28) ----
  // Reading a sitting's integrity signals is the marker's key, not the candidate's: a candidate
  // who could see the tally would know exactly how much the browser noticed. Reporting them needs
  // no key of its own — it happens under `assess.attempt.own`, on the candidate's own sitting.
  def('assess.attempt.integrity', 'See what a candidate’s browser reported during a sitting', {
    sensitive: true,
  }),
  def('marketplace.listing.view', 'Browse courses other institutes have shared'),
  // Two keys, because they are opposite risks: publishing sends this institute's work outside its
  // own walls, and importing decides what its learners will be taught.
  def('marketplace.listing.publish', 'Offer one of this institute’s courses to others'),
  def('marketplace.listing.import', 'Take a copy of a course another institute has shared'),
];

export const PERMISSION_KEYS: string[] = PERMISSIONS.map((p) => p.key);

const BY_KEY = new Map(PERMISSIONS.map((p) => [p.key, p]));

export function isKnownPermission(key: string): boolean {
  return BY_KEY.has(key);
}

export function getPermission(key: string): PermissionDefinition | undefined {
  return BY_KEY.get(key);
}

/** Grouped for the role editor UI. */
export function permissionsByModule(): Record<string, PermissionDefinition[]> {
  return PERMISSIONS.reduce<Record<string, PermissionDefinition[]>>((acc, p) => {
    (acc[p.module] ??= []).push(p);
    return acc;
  }, {});
}

/**
 * System role templates. Tenants clone these; nothing in the code branches on a
 * role name (docs/06-RBAC.md §2). Grants may use wildcards.
 */
export interface RoleTemplate {
  key: string;
  name: string;
  description: string;
  defaultScope: 'GLOBAL' | 'ORG' | 'TENANT' | 'BRANCH' | 'DEPARTMENT' | 'COURSE' | 'BATCH' | 'RECORD';
  grants: string[];
}

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    key: 'super-admin',
    name: 'Super Admin',
    description: 'Platform operator. Every action is audited.',
    defaultScope: 'GLOBAL',
    grants: ['*'],
  },
  {
    key: 'institute-admin',
    name: 'Institute Admin',
    description: 'Runs one institute end to end.',
    defaultScope: 'TENANT',
    grants: [
      'identity.*',
      'tenant.branding.*',
      'tenant.settings.*',
      'tenant.branch.*',
      'tenant.tenant.view',
      'tenant.usage.view',
      'authz.*',
      'audit.log.view',
      'audit.log.export',
      // Putting a record back from the trail. Deliberately *not* granted to the teacher or the
      // academic head who can edit the same records day to day: this reaches across modules from
      // one screen, so it belongs with the person who already holds the whole institute. It is
      // never sufficient on its own — a restore also needs the edited record's own update key.
      'audit.log.restore',
      // Retention, legal holds and data-subject requests (E4). An institute is its own data
      // controller — it is the party a subject-access or erasure request is actually made to —
      // so its admin holds this rather than the platform operator. `tenant.tenant.manage`
      // stays out: suspending the institute is the operator's call, not the institute's.
      'audit.compliance.view',
      'audit.compliance.manage',
      'course.*',
      'content.*',
      'learn.enrollment.*',
      'learn.batch.*',
      'learn.invite.*',
      'learn.progress.view',
      'learn.qa.view',
      'learn.qa.moderate',
      'assess.question.*',
      'assess.assessment.*',
      'assess.attempt.view',
      'assess.attempt.evaluate',
      'assess.result.*',
      'assign.assignment.*',
      'assign.submission.view',
      'assign.submission.grade',
      // Not `live.session.*`: `join` is the learner's door, and staff hold the meeting link
      // itself, so granting it here would say something untrue about who attends.
      'live.session.view',
      'live.session.create',
      'live.session.update',
      'live.session.delete',
      'live.attendance.*',
      'live.regularization.decide',
      'grade.grade.view',
      'grade.grade.update',
      // Not granted to teachers or academic heads: a grade scale is the institute's statement of
      // what an A means, and it applies to courses they do not teach.
      'grade.grade.manage',
      'cert.template.*',
      'cert.certificate.*',
      // Money: everything except owning an invoice, which is a learner's side of it.
      'finance.feeplan.*',
      'finance.invoice.view',
      'finance.invoice.create',
      'finance.invoice.issue',
      'finance.invoice.void',
      'finance.invoice.refund',
      'finance.payment.record',
      'finance.pricing.manage',
      // Admissions: everything, including the two acts that spend a seat. The institute admin is
      // the fallback holder of every module — the counsellor role below is the day job.
      'crm.*',
      'search.global.query',
      'search.saved.*',
      'search.index.manage',
      'notification.delivery.view',
      'notification.delivery.retry',
      'ai.generate.course',
      'ai.generate.content',
      'ai.generate.question',
      'ai.usage.view',
      // Analytics, the public website, placements and interviews: the institute admin is the
      // fallback holder of every module, and the specialised roles below are the day jobs.
      'analytics.*',
      'cms.*',
      'placement.job.*',
      'placement.drive.*',
      'placement.application.view',
      'placement.application.update',
      'placement.report.view',
      'interview.*',
      'data.view.*',
      'data.export.*',
      'platform.flag.view',
      // The institute's own integration surface: keys its systems authenticate with, and the
      // endpoints its events are posted to. `platform.flag.update` stays out — a flag is a
      // platform fact and turning one on for one institute is the operator's call.
      'platform.apikey.*',
      'platform.webhook.*',
      'platform.job.view',
      // Extending the records and routing the decisions (E27) — both administrator work.
      'platform.fields.*',
      'workflow.rule.*',
      // The marketplace, both directions (E28), and the signals a marker reads.
      'marketplace.listing.*',
      'assess.attempt.integrity',
      // HR (E25). The whole module, because in a small institute the administrator *is* the HR
      // department. The `hr-manager` role below is the same job separated out once there is one.
      'hr.*',
    ],
  },
  {
    key: 'academic-head',
    name: 'Academic Head',
    description: 'Owns curriculum quality and course approvals.',
    defaultScope: 'DEPARTMENT',
    grants: [
      'course.course.view',
      'course.course.approve',
      'course.course.publish',
      'course.course.archive',
      'course.category.view',
      'course.module.update',
      'course.unit.update',
      'course.lesson.update',
      'content.media.view',
      'learn.enrollment.view',
      'learn.batch.view',
      'learn.progress.view',
      'learn.qa.view',
      'learn.qa.moderate',
      'identity.user.view',
      // Pastoral care means knowing who to call about a learner; linking them stays with the
      // administrator who can verify the relationship.
      'identity.guardian.view',
      'audit.log.view',
      // Curriculum quality includes what is examined, so the academic head reads papers and
      // their answer keys — but authors none, exactly as with courses (docs/06-RBAC.md §5).
      'assess.question.view',
      'assess.assessment.view',
      'assess.attempt.view',
      'assess.result.view',
      'assign.assignment.view',
      'assign.submission.view',
      'live.session.view',
      'live.attendance.view',
      'grade.grade.view',
      'cert.certificate.view',
      'search.global.query',
      'search.saved.*',
      // Curriculum quality is largely a question about numbers — who finished, who did not, how
      // a cohort sat a paper — so the academic head builds and runs reports. Every one of them is
      // still bounded by the entity keys above: no enquiries, no money.
      'analytics.dashboard.view',
      'analytics.report.view',
      'analytics.report.create',
      'analytics.report.update',
      'analytics.report.delete',
      'analytics.report.run',
      'analytics.report.export',
      'analytics.report.schedule',
      // Retention is an academic-quality question before it is a pastoral one: a cohort falling
      // away is usually a course problem, and this is the head's view of it.
      'analytics.risk.view',
      'analytics.risk.intervene',
      // Curriculum quality includes what other institutes are teaching, and what a browser saw
      // during a sitting on a paper the head is responsible for (E28).
      'marketplace.listing.view',
      'assess.attempt.integrity',
      'data.view.*',
      'platform.fields.view',
      'data.export.*',
      // HR, from the manager's side. The academic head decides leave for the teachers who report
      // to them — `hr.leave.approve` without `hr.leave.view` means exactly that, their own
      // reports and nobody else's — and holds no staff-record or entitlement key at all.
      'hr.staff.own',
      'hr.leave.own',
      'hr.leave.request',
      'hr.leave.approve',
      'hr.leavetype.view',
      'hr.attendance.own',
      'hr.holiday.view',
    ],
  },
  {
    key: 'teacher',
    name: 'Teacher',
    description: 'Teaches and authors within their own courses and batches.',
    defaultScope: 'COURSE',
    grants: [
      'course.course.view',
      'course.course.create',
      'course.course.update',
      'course.course.submit',
      'course.category.view',
      'course.module.*',
      'course.unit.*',
      'course.lesson.*',
      'content.*',
      'learn.enrollment.*',
      'learn.batch.*',
      'learn.invite.*',
      'learn.progress.view',
      'learn.qa.view',
      'learn.qa.answer',
      'learn.qa.moderate',
      'identity.user.view',
      // Authoring what is examined is part of teaching (docs/06-RBAC.md §5). E13.1 shipped the
      // bank without this, which left the whole assessment module reachable only by an institute
      // admin. `assess.assessment.delete` stays out: a teacher may build and publish a paper, but
      // removing one their colleagues' learners have sat is the administrator's call.
      'assess.question.*',
      'assess.assessment.view',
      'assess.assessment.create',
      'assess.assessment.update',
      'assess.assessment.publish',
      'assess.attempt.view',
      'assess.attempt.evaluate',
      // A marker weighs the signals a browser reported; nothing acts on them automatically (E28).
      'assess.attempt.integrity',
      'marketplace.listing.view',
      'assess.result.view',
      'assess.result.release',
      // Not `assess.result.regrade`: a teacher marks and releases their own papers, but re-marking
      // an item for every candidate after some of them have been told their score is an act the
      // institute takes, not one a marker takes alone. Item *analytics* come with `result.view`.
      // Setting and marking work, running the class, and keeping the gradebook are all one job
      // (docs/06-RBAC.md §5). Deleting an assignment or a class stays with the administrator.
      'assign.assignment.view',
      'assign.assignment.create',
      'assign.assignment.update',
      'assign.assignment.publish',
      'assign.submission.view',
      'assign.submission.grade',
      'live.session.view',
      'live.session.create',
      'live.session.update',
      'live.attendance.view',
      'live.attendance.update',
      // Not `live.attendance.manage`: a teacher marks the register, but a rule that bars a
      // learner from an exam is the institute's decision, not the class teacher's.
      'live.regularization.decide',
      'grade.grade.view',
      'grade.grade.update',
      // Issues certificates for their own learners and reads the wording — but holds no finance
      // key at all, which docs/06-RBAC.md §5 states explicitly.
      'cert.template.view',
      'cert.certificate.view',
      'cert.certificate.issue',
      'search.global.query',
      'search.saved.*',
      'ai.generate.course',
      'ai.generate.content',
      'ai.generate.question',
      // Sitting on an interview panel is normal teaching work. The key says a teacher may submit
      // a scorecard; the service refuses one for an interview they are not a panellist on, so the
      // grant cannot be used to score a stranger's candidate. `interview.scorecard.view` is
      // withheld: a panellist reads the panel's verdicts after their own is in, and a teacher who
      // could read them beforehand is a panel of one.
      'interview.interview.view',
      'interview.scorecard.submit',
      // Reports over what they already teach. `analytics.report.run` carries no data rights of
      // its own — each entity is gated on the key the teacher does or does not hold.
      'analytics.dashboard.view',
      'analytics.report.view',
      'analytics.report.create',
      'analytics.report.update',
      'analytics.report.delete',
      'analytics.report.run',
      'analytics.report.export',
      // The teacher is who the risk screen is *for* (docs/13 §3): the signals are about learners
      // they teach, and the recommended step is a conversation only they can have. Both keys,
      // because a teacher who may see that somebody is slipping and may not record having called
      // them produces a list nobody can tell has been acted on.
      'analytics.risk.view',
      'analytics.risk.intervene',
      'data.view.*',
      'platform.fields.view',
      // HR, from the colleague's side: a teacher is staff. Their own record, their own leave and
      // their own attendance — and the holiday calendar, which is the one HR fact everybody needs
      // in order to plan anything.
      'hr.staff.own',
      'hr.leave.own',
      'hr.leave.request',
      'hr.leavetype.view',
      'hr.attendance.own',
      'hr.holiday.view',
    ],
  },
  {
    key: 'student',
    name: 'Student',
    description: 'Learns. Scoped to their own records only.',
    defaultScope: 'RECORD',
    grants: [
      'course.catalog.view',
      'learn.course.access',
      'learn.lesson.access',
      'learn.enrollment.self',
      'learn.progress.write',
      'learn.note.view',
      'learn.note.create',
      'learn.note.update',
      'learn.note.delete',
      'learn.qa.view',
      'learn.qa.ask',
      'learn.qa.answer',
      'assess.attempt.create',
      'assess.attempt.own',
      // Their own result, once it is released; their own work, handed in and marked; the classes
      // they are expected at; and their own line of the gradebook. Every one of these routes
      // resolves the row from the session — "own" is a row, not a key.
      'assess.result.view',
      'assign.assignment.view',
      'assign.submission.create',
      'assign.submission.view',
      // Not `live.session.view`: that is the institute's whole schedule, and a learner holding it
      // could read every course's classes. `join` is their door, and /learn/live is gated on it.
      'live.session.join',
      // Their own attendance dispute. Deciding it is a staff key they do not hold.
      'live.regularization.request',
      'grade.grade.own',
      'cert.certificate.own',
      'finance.invoice.own',
      'content.media.play',
      'search.global.query',
      'search.saved.*',
      // Placements, from the candidate's side only. `placement.job.view` lists the openings —
      // and the service shows a learner only those that are OPEN and that they are eligible for,
      // because a list of roles you cannot apply for is not an opportunity, it is a rejection
      // delivered in advance.
      'placement.job.view',
      'placement.application.own',
      'placement.application.apply',
      // E26, both of them the learner's own and neither of them a judgement anybody else reads.
      // `analytics.risk.view` is pointedly absent: being told a system expects you to drop out is
      // the kind of feedback that produces the outcome it predicts.
      'learn.path.own',
      'ai.interview.practice',
    ],
  },
  {
    key: 'parent',
    name: 'Parent',
    description: 'Read-only visibility of their own children’s courses and marks.',
    defaultScope: 'RECORD',
    // One key, and it is enough: `/family` resolves the children from this account's guardian
    // links before it reads anything, so the key grants "may read progress" and the link decides
    // whose. Paying fees is not here — an invoice is raised to the learner, and a parent-payer
    // needs a billing relationship the finance model does not have yet.
    grants: ['learn.progress.view'],
  },
  {
    key: 'counsellor',
    name: 'Admissions Counsellor',
    description: 'Works enquiries and applications through to enrolment.',
    defaultScope: 'TENANT',
    // The persona E19 exists for. Without it every CRM key would live only on the institute admin,
    // which is the shape the 2026-07-27 sweep found wrong elsewhere: a module whose only holder is
    // the person who holds everything is a module nobody can actually be given.
    //
    // Three things are deliberately withheld. `crm.pipeline.manage` reshapes the board for the
    // whole institute. `crm.lead.assign` decides whose numbers an enquiry lands in. And `decide` /
    // `convert` accept an applicant and spend a seat on them — the admissions head's signature,
    // not the counsellor's. What is left is the day job: take an enquiry, work it, apply.
    grants: [
      'crm.pipeline.view',
      'crm.lead.view',
      'crm.lead.create',
      'crm.lead.update',
      'crm.lead.merge',
      'crm.lead.import',
      'crm.lead.export',
      'crm.activity.view',
      'crm.activity.create',
      'crm.task.view',
      'crm.task.create',
      'crm.task.update',
      'crm.application.view',
      'crm.application.create',
      'crm.application.update',
      // A counsellor has to see what they are selling, and who is already on it.
      'course.catalog.view',
      'course.course.view',
      'learn.enrollment.view',
      'search.global.query',
      'search.saved.*',
      'analytics.dashboard.view',
      'analytics.report.view',
      'analytics.report.run',
      'data.view.*',
      'platform.fields.view',
      'hr.staff.own',
      'hr.leave.own',
      'hr.leave.request',
      'hr.leavetype.view',
      'hr.attendance.own',
      'hr.holiday.view',
    ],
  },
  {
    key: 'placement-officer',
    name: 'Placement Officer',
    description: 'Runs the placement cell: openings, drives, candidates and interview panels.',
    defaultScope: 'TENANT',
    // The persona E22 exists for, on the counsellor's argument: a module whose only holder is the
    // person who holds everything is a module nobody can actually be given.
    //
    // What is withheld is instructive. `interview.scorecard.submit` is not here — the officer
    // arranges the panel and reads its verdicts, but a scorecard is a panellist's own opinion of
    // a candidate they interviewed, and an officer who could file one could quietly break a tie.
    // No `identity.*` beyond reading people: shortlisting is not a licence to edit accounts.
    grants: [
      'placement.job.*',
      'placement.drive.*',
      'placement.application.view',
      'placement.application.update',
      'placement.report.view',
      'interview.interview.view',
      'interview.interview.schedule',
      'interview.interview.update',
      'interview.scorecard.view',
      // The candidates are learners: who they are, what they are enrolled on, and how they did.
      'identity.user.view',
      'course.course.view',
      'learn.enrollment.view',
      'grade.grade.view',
      'analytics.dashboard.view',
      'analytics.report.view',
      'analytics.report.run',
      'data.view.*',
      'platform.fields.view',
      'data.export.create',
      'data.export.view',
      'search.global.query',
      'search.saved.*',
      'hr.staff.own',
      'hr.leave.own',
      'hr.leave.request',
      'hr.leavetype.view',
      'hr.attendance.own',
      'hr.holiday.view',
    ],
  },
  {
    key: 'hr-manager',
    name: 'HR Manager',
    description: 'Keeps staff records, the leave policy and the register.',
    defaultScope: 'TENANT',
    // The persona E25 exists for. Two things are deliberately absent.
    //
    // `identity.user.*` beyond reading: HR adds a *staff record* for somebody who already has an
    // account, and accounts are created by invitation. An HR manager who could mint accounts
    // could put a person on the payroll nobody ever emailed.
    //
    // `hr.settings.manage` is here but `tenant.settings.*` is not: the working week is an HR
    // fact, and the institute's other settings are not HR's to change.
    grants: [
      'hr.staff.*',
      'hr.leavetype.*',
      'hr.leave.own',
      'hr.leave.request',
      // Both, which together mean "anyone's leave" — the HR manager is the second chain leave
      // travels up when a reporting line does not answer it.
      'hr.leave.view',
      'hr.leave.approve',
      'hr.balance.manage',
      'hr.attendance.*',
      'hr.holiday.*',
      'hr.settings.*',
      // Reading people is how a staff record gets attached to the right account.
      'identity.user.view',
      'analytics.dashboard.view',
      'analytics.report.view',
      'analytics.report.run',
      'data.view.*',
      'platform.fields.view',
      'data.export.create',
      'data.export.view',
      'search.global.query',
      'search.saved.*',
    ],
  },

  /*
   * The two roles below close a least-privilege gap rather than opening a new surface.
   *
   * Every key they hold already exists and is already enforced. What did not exist was any way to
   * grant a subset of them: `finance.*` and the authoring half of `course.*` were reachable only
   * through `institute-admin`, which also carries `identity.*` and `authz.*`. So the only way to
   * let somebody raise an invoice was to let them mint roles — and the only way to let somebody
   * write a lesson was to let them read every learner's record.
   *
   * There is deliberately no `support-agent` and no `moderator` template. A support role would
   * need a ticketing module, and this product has none; inventing a role for a surface that does
   * not exist would put keys in the catalog that no route answers, which is the inverse of the
   * problem the 2026-07-26 audit spent its time removing. Q&A moderation is one key
   * (`learn.qa.moderate`) that already sits with the people who teach the course.
   */
  {
    key: 'finance-officer',
    name: 'Finance Officer',
    description: 'Raises and settles invoices, and sets fee plans and pricing.',
    defaultScope: 'TENANT',
    // `finance.invoice.void` and `.refund` are included: an officer who can issue an invoice but
    // cannot reverse one has to ask an administrator to fix their own typo, which is how
    // corrections end up being made by editing the database.
    //
    // `identity.user.view` and nothing more. Naming the learner an invoice belongs to needs the
    // directory; it does not need the ability to change anyone's account.
    grants: [
      'finance.feeplan.*',
      'finance.invoice.view',
      'finance.invoice.create',
      'finance.invoice.issue',
      'finance.invoice.void',
      'finance.invoice.refund',
      'finance.invoice.own',
      'finance.payment.record',
      'finance.pricing.manage',
      // Reading enrolments is what ties an invoice to what was actually bought.
      'learn.enrollment.view',
      'course.catalog.view',
      'course.course.view',
      'identity.user.view',
      'analytics.dashboard.view',
      'analytics.report.view',
      'analytics.report.run',
      'data.view.*',
      'data.export.create',
      'data.export.view',
      'search.global.query',
      'search.saved.*',
    ],
  },
  {
    key: 'content-author',
    name: 'Content Author',
    description: 'Writes and structures courses, and submits them for approval.',
    defaultScope: 'TENANT',
    // The author/reviewer split the catalog already implied and no role expressed:
    // `course.course.submit` is here, `course.course.approve` and `.publish` are not. An author
    // hands work on; somebody else decides it goes live. Granting both to the same person makes
    // the submit step ceremony.
    //
    // No `learn.*` beyond the catalog view, and no `assess.attempt.*`: writing the material does
    // not require seeing who is studying it or what they scored.
    grants: [
      'course.course.view',
      'course.course.create',
      'course.course.update',
      'course.course.submit',
      'course.catalog.view',
      'course.category.view',
      'course.module.*',
      'course.unit.*',
      'course.lesson.*',
      'course.version.*',
      'content.*',
      // Question banks are course material too, and an author drafting a quiz alongside a lesson
      // should not have to hand that half to somebody else.
      'assess.question.*',
      'assess.assessment.view',
      'assess.assessment.create',
      'assess.assessment.update',
      'search.global.query',
      'search.saved.*',
    ],
  },
];
