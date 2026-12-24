import { z } from 'zod';
import { toCsv } from '../common/csv';
import { attachmentSchema } from '../common/attachment.schema';

/**
 * CRM & admissions contracts (E19) — leads, pipelines, activities, follow-ups, applications.
 *
 * Three shape decisions run through the whole file and are worth stating once.
 *
 * **A lead is not a user.** Most enquiries never become one, they arrive with half a form from a
 * landing page, and minting an account per enquiry would let an unverified email occupy a seat.
 * So a lead carries its own name/email/phone, and the moment it *does* become a person is an
 * explicit, audited conversion (FR-CRM-5) — never a side effect of editing a record.
 *
 * **Stage names are the institute's; stage meaning is ours.** Nothing branches on a stage label.
 * `LeadStageKind` (OPEN/WON/LOST) is the closed fact every count, funnel and follow-up inbox reads,
 * which is what lets an institute call its first column "Enquiry" or "Walk-in" without breaking a
 * conversion rate.
 *
 * **Duplicate detection suggests; it never refuses.** The same person really does enquire twice —
 * once by phone and once from a form — and an institute that loses the second enquiry because the
 * system "already had them" has lost a customer. So matching is loose, deliberately, and its only
 * output is a *suggestion to merge* (FR-CRM-6).
 */

// ---------------------------------------------------------------- vocabulary

export const leadStageKindSchema = z.enum(['OPEN', 'WON', 'LOST']);
export type LeadStageKind = z.infer<typeof leadStageKindSchema>;

export const leadSourceSchema = z.enum([
  'WEB',
  'PHONE',
  'WALK_IN',
  'REFERRAL',
  'IMPORT',
  'API',
  'SOCIAL',
  'EVENT',
  'OTHER',
]);
export type LeadSource = z.infer<typeof leadSourceSchema>;

export const leadActivityKindSchema = z.enum([
  'NOTE',
  'CALL',
  'EMAIL',
  'MEETING',
  'WHATSAPP',
  'SMS',
  'STAGE_CHANGE',
  'ASSIGNED',
]);
export type LeadActivityKind = z.infer<typeof leadActivityKindSchema>;

/**
 * The kinds a person may log by hand. `STAGE_CHANGE` and `ASSIGNED` are missing on purpose: the
 * system writes those, and a timeline anyone can forge entries into is not a history.
 */
export const LOGGABLE_ACTIVITY_KINDS = ['NOTE', 'CALL', 'EMAIL', 'MEETING', 'WHATSAPP', 'SMS'] as const;

export const applicationStatusSchema = z.enum([
  'SUBMITTED',
  'UNDER_REVIEW',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'INVITED',
  'ENROLLED',
]);
export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

export const MAX_PIPELINE_STAGES = 20;
export const MAX_MERGE_DUPLICATES = 10;

// ---------------------------------------------------------------- normalisation & matching

/**
 * The comparison form of an email: trimmed and lower-cased. Nothing cleverer — stripping dots or
 * `+tags` is a Gmail-specific rule, and applying it to every provider would fold two genuinely
 * different addresses into one.
 */
export function normalizeEmail(email: string | null | undefined): string | null {
  const value = (email ?? '').trim().toLowerCase();
  return value === '' ? null : value;
}

/**
 * The comparison form of a phone number: digits only, and — when there are more than ten — the
 * last ten.
 *
 * That truncation is what makes `+91 98765 43210`, `098765 43210` and `9876543210` the same
 * person, which is exactly how the same enquiry arrives twice. It is lossy, so it is a *match key*
 * stored beside the number as typed, never a replacement for it. Under ten digits it is left
 * alone: a short extension is not a mobile number and pretending otherwise would collide.
 */
export function normalizePhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits === '') return null;
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export interface DuplicateCandidate {
  id: string;
  emailNormalized: string | null;
  phoneNormalized: string | null;
}

/**
 * Which of `candidates` look like the same person as `subject`.
 *
 * An email match or a phone match is enough. Requiring both would miss the common case — a web
 * form gives an email, a phone enquiry gives a number — which is the very pair a counsellor most
 * needs merged.
 */
export function duplicatesOf(
  subject: { id?: string; emailNormalized: string | null; phoneNormalized: string | null },
  candidates: readonly DuplicateCandidate[],
): DuplicateCandidate[] {
  return candidates.filter((candidate) => {
    if (subject.id && candidate.id === subject.id) return false;
    const byEmail = subject.emailNormalized !== null && candidate.emailNormalized === subject.emailNormalized;
    const byPhone = subject.phoneNormalized !== null && candidate.phoneNormalized === subject.phoneNormalized;
    return byEmail || byPhone;
  });
}

// ---------------------------------------------------------------- assignment rules (FR-CRM-2)

export interface AssignmentRuleShape {
  id: string;
  priority: number;
  courseId: string | null;
  branchId: string | null;
  source: LeadSource | null;
  assigneeIds: string[];
  isActive: boolean;
  cursor: number;
}

export interface AssignmentChoice {
  ruleId: string;
  assigneeId: string;
  /** The cursor to store back on the rule, so the next lead goes to the next person. */
  nextCursor: number;
}

/**
 * Who gets this lead, given the institute's rules.
 *
 * First match wins, in `priority` order, and a null field on a rule means "any" — so a rule with
 * no course, no branch and no source is the catch-all, and putting it last is the institute's job
 * rather than a special case here.
 *
 * Round-robin is a cursor on the rule rather than "whoever has fewest leads": a count-based
 * strategy sounds fairer and is unpredictable in exactly the situation it matters — two enquiries
 * a second apart, both reading the same counts, both landing on the same counsellor.
 *
 * Returns null when nothing matches. An unassigned lead is a real and useful state (it sits in the
 * unclaimed queue); silently handing it to an arbitrary person would be worse.
 */
export function pickAssignee(
  rules: readonly AssignmentRuleShape[],
  lead: { courseId?: string | null; branchId?: string | null; source?: LeadSource | null },
): AssignmentChoice | null {
  const ordered = [...rules]
    .filter((rule) => rule.isActive && rule.assigneeIds.length > 0)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  for (const rule of ordered) {
    if (rule.courseId !== null && rule.courseId !== (lead.courseId ?? null)) continue;
    if (rule.branchId !== null && rule.branchId !== (lead.branchId ?? null)) continue;
    if (rule.source !== null && rule.source !== (lead.source ?? null)) continue;

    const index =
      ((rule.cursor % rule.assigneeIds.length) + rule.assigneeIds.length) % rule.assigneeIds.length;
    const assigneeId = rule.assigneeIds[index];
    if (!assigneeId) continue;
    return { ruleId: rule.id, assigneeId, nextCursor: rule.cursor + 1 };
  }
  return null;
}

// ---------------------------------------------------------------- follow-up state (FR-CRM-4)

export const followUpStateSchema = z.enum(['DONE', 'OVERDUE', 'DUE_TODAY', 'UPCOMING']);
export type FollowUpState = z.infer<typeof followUpStateSchema>;

/**
 * Where a follow-up stands. `DUE_TODAY` is separate from `UPCOMING` because a call due at 5pm is
 * work for this morning, and an inbox that shows it under "later" is an inbox nobody trusts.
 *
 * Compared in the caller's day, not by a 24-hour window: "today" is a calendar fact.
 */
export function followUpState(
  task: { dueAt: Date | string; completedAt: Date | string | null },
  now: Date,
): FollowUpState {
  if (task.completedAt) return 'DONE';
  const due = task.dueAt instanceof Date ? task.dueAt : new Date(task.dueAt);
  if (due.getTime() < now.getTime()) {
    return sameDay(due, now) ? 'DUE_TODAY' : 'OVERDUE';
  }
  return sameDay(due, now) ? 'DUE_TODAY' : 'UPCOMING';
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// ---------------------------------------------------------------- pipelines

export const pipelineStageSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: leadStageKindSchema,
  position: z.number().int(),
  probability: z.number().int().min(0).max(100).nullable(),
  /** Open leads sitting in this stage right now. */
  leadCount: z.number().int().nonnegative(),
});
export type PipelineStage = z.infer<typeof pipelineStageSchema>;

export const pipelineSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  isDefault: z.boolean(),
  stages: z.array(pipelineStageSchema),
});
export type Pipeline = z.infer<typeof pipelineSchema>;

export const pipelineListSchema = z.object({ items: z.array(pipelineSchema) });
export type PipelineList = z.infer<typeof pipelineListSchema>;

export const writeStageSchema = z.object({
  /** Present when editing an existing stage; absent for a new one. */
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Give the stage a name').max(60),
  kind: leadStageKindSchema.default('OPEN'),
  probability: z.number().int().min(0).max(100).nullish(),
});
export type WriteStageDto = z.infer<typeof writeStageSchema>;

/**
 * A pipeline is written whole — name plus the ordered list of stages — rather than stage by stage.
 * Order is the array's, so reordering is a normal save instead of a position-swapping API that has
 * to be correct under two people dragging at once. The refinements below are the rules a board
 * cannot work without.
 */
export const writePipelineSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the pipeline a name').max(80),
    isDefault: z.boolean().default(false),
    stages: z.array(writeStageSchema).min(1).max(MAX_PIPELINE_STAGES),
  })
  .superRefine((value, ctx) => {
    const names = value.stages.map((stage) => stage.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) {
      ctx.addIssue({ code: 'custom', path: ['stages'], message: 'Two stages have the same name' });
    }
    if (!value.stages.some((stage) => stage.kind === 'OPEN')) {
      ctx.addIssue({
        code: 'custom',
        path: ['stages'],
        message: 'A pipeline needs at least one open stage for new leads to land in',
      });
    }
  });
export type WritePipelineDto = z.infer<typeof writePipelineSchema>;

// ---------------------------------------------------------------- leads

const leadWritable = {
  name: z.string().trim().min(2, 'Give the lead a name of at least 2 characters').max(120),
  email: z.string().trim().email('That is not a valid email address').max(200).nullish(),
  phone: z.string().trim().max(40).nullish(),
  source: leadSourceSchema.default('OTHER'),
  sourceDetail: z.string().trim().max(200).nullish(),
  courseId: z.string().uuid().nullish(),
  branchId: z.string().uuid().nullish(),
  ownerId: z.string().uuid().nullish(),
  nextFollowUpAt: z.string().datetime().nullish(),
  notes: z.string().max(5_000).nullish(),
};

/** UTM parameters, captured verbatim from whatever brought the enquiry in (FR-CRM-1). */
export const utmSchema = z.object({
  utmSource: z.string().trim().max(120).nullish(),
  utmMedium: z.string().trim().max(120).nullish(),
  utmCampaign: z.string().trim().max(120).nullish(),
  utmTerm: z.string().trim().max(120).nullish(),
  utmContent: z.string().trim().max(120).nullish(),
});
export type Utm = z.infer<typeof utmSchema>;

export const createLeadSchema = z
  .object({
    ...leadWritable,
    ...utmSchema.shape,
    /** Defaults to the institute's default pipeline's first open stage. */
    pipelineId: z.string().uuid().optional(),
    stageId: z.string().uuid().optional(),
    /** The institute's own extra fields (E27) — board, stream, whatever their funnel tracks. */
    customFields: z.record(z.unknown()).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.email && !value.phone) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'A lead needs an email address or a phone number — otherwise nobody can follow it up',
      });
    }
  });
export type CreateLeadDto = z.infer<typeof createLeadSchema>;

export const updateLeadSchema = z.object({
  name: leadWritable.name.optional(),
  email: leadWritable.email,
  phone: leadWritable.phone,
  source: leadSourceSchema.optional(),
  sourceDetail: leadWritable.sourceDetail,
  courseId: leadWritable.courseId,
  branchId: leadWritable.branchId,
  nextFollowUpAt: leadWritable.nextFollowUpAt,
  notes: leadWritable.notes,
  customFields: z.record(z.unknown()).optional(),
});
export type UpdateLeadDto = z.infer<typeof updateLeadSchema>;

/** Moving a lead across the board. The reason is required for a LOST stage and refused elsewhere. */
export const moveLeadSchema = z.object({
  stageId: z.string().uuid(),
  lostReason: z.string().trim().max(500).nullish(),
});
export type MoveLeadDto = z.infer<typeof moveLeadSchema>;

export const assignLeadSchema = z.object({
  /** Null hands the lead back to the unclaimed queue. */
  ownerId: z.string().uuid().nullable(),
});
export type AssignLeadDto = z.infer<typeof assignLeadSchema>;

export const leadSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  source: leadSourceSchema,
  sourceDetail: z.string().nullable(),
  utmSource: z.string().nullable(),
  utmMedium: z.string().nullable(),
  utmCampaign: z.string().nullable(),
  utmTerm: z.string().nullable(),
  utmContent: z.string().nullable(),
  courseId: z.string().uuid().nullable(),
  courseTitle: z.string().nullable(),
  branchId: z.string().uuid().nullable(),
  branchName: z.string().nullable(),
  ownerId: z.string().uuid().nullable(),
  ownerName: z.string().nullable(),
  pipelineId: z.string().uuid(),
  stageId: z.string().uuid(),
  stageName: z.string(),
  stageKind: leadStageKindSchema,
  nextFollowUpAt: z.string().datetime().nullable(),
  closedAt: z.string().datetime().nullable(),
  lostReason: z.string().nullable(),
  notes: z.string().nullable(),
  customFields: z.record(z.unknown()),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  /** How many open follow-ups are past their due date. Drives the board's warning dot. */
  overdueTasks: z.number().int().nonnegative(),
  /** Leads that look like the same person (FR-CRM-6). Empty is the normal case. */
  duplicateCount: z.number().int().nonnegative(),
});
export type Lead = z.infer<typeof leadSchema>;

export const listLeadsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  stageId: z.string().uuid().optional(),
  pipelineId: z.string().uuid().optional(),
  ownerId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  source: leadSourceSchema.optional(),
  kind: leadStageKindSchema.optional(),
  /** Only leads whose follow-up is due on or before now. The counsellor's morning list. */
  overdue: z.coerce.boolean().optional(),
  /** Only leads nobody owns. */
  unassigned: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListLeadsQuery = z.infer<typeof listLeadsQuerySchema>;

export const leadListSchema = z.object({
  items: z.array(leadSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type LeadList = z.infer<typeof leadListSchema>;

export const leadActivitySchema = z.object({
  id: z.string().uuid(),
  kind: leadActivityKindSchema,
  body: z.string().nullable(),
  fromStageName: z.string().nullable(),
  toStageName: z.string().nullable(),
  durationMinutes: z.number().int().nullable(),
  occurredAt: z.string().datetime(),
  actorName: z.string().nullable(),
});
export type LeadActivity = z.infer<typeof leadActivitySchema>;

export const logActivitySchema = z.object({
  kind: z.enum(LOGGABLE_ACTIVITY_KINDS),
  body: z.string().trim().max(5_000).nullish(),
  durationMinutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60)
    .nullish(),
  /** Defaults to now. Backdating a call you made yesterday is ordinary and allowed. */
  occurredAt: z.string().datetime().optional(),
});
export type LogActivityDto = z.infer<typeof logActivitySchema>;

export const followUpTaskSchema = z.object({
  id: z.string().uuid(),
  leadId: z.string().uuid(),
  leadName: z.string(),
  title: z.string(),
  dueAt: z.string().datetime(),
  assignedTo: z.string().uuid().nullable(),
  assigneeName: z.string().nullable(),
  completedAt: z.string().datetime().nullable(),
  state: followUpStateSchema,
});
export type FollowUpTask = z.infer<typeof followUpTaskSchema>;

export const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Say what needs doing').max(200),
  dueAt: z.string().datetime(),
  assignedTo: z.string().uuid().nullish(),
});
export type CreateTaskDto = z.infer<typeof createTaskSchema>;

export const listTasksQuerySchema = z.object({
  assignedTo: z.string().uuid().optional(),
  leadId: z.string().uuid().optional(),
  /** Default false: an inbox is what is left to do. */
  includeCompleted: z.coerce.boolean().default(false),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

export const taskListSchema = z.object({
  items: z.array(followUpTaskSchema),
  total: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
  dueToday: z.number().int().nonnegative(),
});
export type TaskList = z.infer<typeof taskListSchema>;

/** A lead, its whole timeline, its open work and the applications it produced. */
export const leadDetailSchema = z.object({
  lead: leadSchema,
  activities: z.array(leadActivitySchema),
  tasks: z.array(followUpTaskSchema),
  applications: z.array(
    z.object({
      id: z.string().uuid(),
      reference: z.string(),
      courseTitle: z.string(),
      status: applicationStatusSchema,
      submittedAt: z.string().datetime(),
    }),
  ),
  duplicates: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      createdAt: z.string().datetime(),
    }),
  ),
});
export type LeadDetail = z.infer<typeof leadDetailSchema>;

export const mergeLeadsSchema = z.object({
  /** The lead that survives. */
  primaryId: z.string().uuid(),
  duplicateIds: z.array(z.string().uuid()).min(1).max(MAX_MERGE_DUPLICATES),
});
export type MergeLeadsDto = z.infer<typeof mergeLeadsSchema>;

// ---------------------------------------------------------------- assignment rules

export const assignmentRuleSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  priority: z.number().int(),
  courseId: z.string().uuid().nullable(),
  courseTitle: z.string().nullable(),
  branchId: z.string().uuid().nullable(),
  source: leadSourceSchema.nullable(),
  assigneeIds: z.array(z.string().uuid()),
  assigneeNames: z.array(z.string()),
  isActive: z.boolean(),
});
export type AssignmentRule = z.infer<typeof assignmentRuleSchema>;

export const assignmentRuleListSchema = z.object({ items: z.array(assignmentRuleSchema) });
export type AssignmentRuleList = z.infer<typeof assignmentRuleListSchema>;

export const writeAssignmentRuleSchema = z.object({
  name: z.string().trim().min(1, 'Give the rule a name').max(80),
  priority: z.number().int().min(0).max(999).default(0),
  courseId: z.string().uuid().nullish(),
  branchId: z.string().uuid().nullish(),
  source: leadSourceSchema.nullish(),
  assigneeIds: z.array(z.string().uuid()).min(1, 'A rule needs at least one person to assign to').max(50),
  isActive: z.boolean().default(true),
});
export type WriteAssignmentRuleDto = z.infer<typeof writeAssignmentRuleSchema>;

// ---------------------------------------------------------------- applications (FR-CRM-5)

export const applicationSchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  leadId: z.string().uuid().nullable(),
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  applicantName: z.string(),
  applicantEmail: z.string(),
  applicantPhone: z.string().nullable(),
  status: applicationStatusSchema,
  decisionNote: z.string().nullable(),
  decidedAt: z.string().datetime().nullable(),
  submittedAt: z.string().datetime(),
  enrollmentId: z.string().uuid().nullable(),
  /**
   * Whether the applicant already has an account in this institute. What the convert button does
   * next depends entirely on this, so the answer is given rather than guessed at in the UI.
   */
  hasAccount: z.boolean(),
  /**
   * Supporting documents — transcripts, ID, photographs (FR-CRM-6).
   *
   * On the application rather than on the lead: a lead is an enquiry that may never become
   * anything, and the documents are what the institute decides on. Present on the list response
   * too, so a counsellor can see at a glance which files are still outstanding.
   */
  documents: z.array(attachmentSchema),
});
export type Application = z.infer<typeof applicationSchema>;

export const createApplicationSchema = z.object({
  /** Optional: a walk-in may be taken as an application without ever having been a lead. */
  leadId: z.string().uuid().nullish(),
  courseId: z.string().uuid(),
  applicantName: z.string().trim().min(2).max(120).optional(),
  applicantEmail: z.string().trim().email().max(200).optional(),
  applicantPhone: z.string().trim().max(40).nullish(),
});
export type CreateApplicationDto = z.infer<typeof createApplicationSchema>;

export const decideApplicationSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'ACCEPTED', 'REJECTED', 'WITHDRAWN']),
  note: z.string().trim().max(2_000).nullish(),
});
export type DecideApplicationDto = z.infer<typeof decideApplicationSchema>;

/** What a conversion attempt actually did — the two halves are genuinely different outcomes. */
export const conversionResultSchema = z.object({
  application: applicationSchema,
  outcome: z.enum(['ENROLLED', 'INVITED', 'ALREADY_ENROLLED']),
  /** Present when the outcome is ENROLLED or ALREADY_ENROLLED. */
  enrollmentId: z.string().uuid().nullable(),
  message: z.string(),
});
export type ConversionResult = z.infer<typeof conversionResultSchema>;

export const listApplicationsQuerySchema = z.object({
  status: applicationStatusSchema.optional(),
  courseId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListApplicationsQuery = z.infer<typeof listApplicationsQuerySchema>;

export const applicationListSchema = z.object({
  items: z.array(applicationSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type ApplicationList = z.infer<typeof applicationListSchema>;

// ---------------------------------------------------------------- public capture (FR-CRM-1)

/**
 * What a landing page may post, unauthenticated.
 *
 * Deliberately the smallest surface that captures an enquiry: no owner, no stage, no pipeline, no
 * arbitrary source. Everything an authenticated counsellor may set and a stranger may not is
 * simply absent from the schema rather than validated away, because a field that is accepted and
 * then overridden is a field somebody will one day forget to override.
 */
export const publicLeadSchema = z
  .object({
    name: z.string().trim().min(2, 'Please give your name').max(120),
    email: z.string().trim().email('That is not a valid email address').max(200).nullish(),
    phone: z.string().trim().max(40).nullish(),
    courseId: z.string().uuid().nullish(),
    message: z.string().trim().max(2_000).nullish(),
    ...utmSchema.shape,
  })
  .superRefine((value, ctx) => {
    if (!value.email && !value.phone) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Please leave an email address or a phone number',
      });
    }
  });
export type PublicLeadDto = z.infer<typeof publicLeadSchema>;

/**
 * What the public endpoint answers with: an acknowledgement and nothing else.
 *
 * No lead id, no "we already have you on file". Either would turn an open form into an oracle
 * that tells a stranger whether a given email or phone number is known to the institute.
 */
export const publicLeadResultSchema = z.object({ received: z.literal(true) });
export type PublicLeadResult = z.infer<typeof publicLeadResultSchema>;

// ---------------------------------------------------------------- import & export

export interface LeadExportRow {
  name: string;
  email: string;
  phone: string;
  source: string;
  stage: string;
  owner: string;
  course: string;
  createdAt: string;
}

export function leadsToCsv(rows: LeadExportRow[]): string {
  return toCsv(
    ['Name', 'Email', 'Phone', 'Source', 'Stage', 'Owner', 'Course', 'Created'],
    rows.map((r) => [r.name, r.email, r.phone, r.source, r.stage, r.owner, r.course, r.createdAt]),
  );
}

export interface LeadImportRow {
  line: number;
  name: string;
  email: string | null;
  phone: string | null;
  sourceDetail: string | null;
}

/**
 * Parse a lead import file: `name,email,phone[,source]`, header optional.
 *
 * Pure, so the row rules are testable without a database, and forgiving about presentation for the
 * same reason the user importer is: a spreadsheet export has blank lines, stray quotes and its own
 * column order, and rejecting a 400-row file over any of them helps nobody.
 *
 * Unlike the user importer, a duplicate *within the file* is not an error. Two rows for the same
 * person is what a marketing list looks like, and the whole duplicate-merge path exists to handle
 * it — refusing the row would throw away the second enquiry's campaign attribution.
 */
export function parseLeadImportCsv(csv: string): {
  rows: LeadImportRow[];
  errors: { line: number; reason: string }[];
} {
  const rows: LeadImportRow[] = [];
  const errors: { line: number; reason: string }[] = [];

  const lines = csv.split(/\r?\n/);
  let nameIndex = 0;
  let emailIndex = 1;
  let phoneIndex = 2;
  let sourceIndex = -1;
  let start = 0;

  const first = (lines[0] ?? '').toLowerCase();
  if (first.includes('name') || first.includes('email') || first.includes('phone')) {
    const cells = first.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const at = (needle: string, fallback: number) => {
      const found = cells.findIndex((c) => c.includes(needle));
      return found === -1 ? fallback : found;
    };
    nameIndex = at('name', 0);
    emailIndex = at('email', 1);
    phoneIndex = at('phone', 2);
    sourceIndex = cells.findIndex((c) => c.includes('source'));
    start = 1;
  }

  for (let i = start; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const line = i + 1;
    if (!raw.trim()) continue;

    const cells = raw.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const name = cells[nameIndex] ?? '';
    const email = (cells[emailIndex] ?? '').toLowerCase();
    const phone = cells[phoneIndex] ?? '';
    const sourceDetail = sourceIndex === -1 ? '' : (cells[sourceIndex] ?? '');

    if (!name) {
      errors.push({ line, reason: 'No name in this row' });
      continue;
    }
    if (!email && !phone) {
      errors.push({ line, reason: 'No email address or phone number in this row' });
      continue;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push({ line, reason: 'That is not a valid email address' });
      continue;
    }

    rows.push({
      line,
      name,
      email: email || null,
      phone: phone || null,
      sourceDetail: sourceDetail || null,
    });
  }

  return { rows, errors };
}

export const leadImportResultSchema = z.object({
  created: z.number().int().nonnegative(),
  /** Rows that were created but look like somebody already on file — merge candidates, not errors. */
  possibleDuplicates: z.number().int().nonnegative(),
  errors: z.array(z.object({ line: z.number().int(), reason: z.string() })),
});
export type LeadImportResult = z.infer<typeof leadImportResultSchema>;

// ---------------------------------------------------------------- pipeline summary

export const pipelineSummarySchema = z.object({
  pipelineId: z.string().uuid(),
  stages: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      kind: leadStageKindSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  open: z.number().int().nonnegative(),
  won: z.number().int().nonnegative(),
  lost: z.number().int().nonnegative(),
  /**
   * Won ÷ closed, as a whole percent — **not** won ÷ everything. A pipeline full of leads nobody
   * has worked yet would otherwise report a conversion rate that falls every time marketing does
   * its job. Null when nothing has closed, because a rate over zero decisions is not 0%.
   */
  conversionPercent: z.number().int().min(0).max(100).nullable(),
});
export type PipelineSummary = z.infer<typeof pipelineSummarySchema>;

export function conversionPercent(won: number, lost: number): number | null {
  const closed = won + lost;
  if (closed === 0) return null;
  return Math.round((won / closed) * 100);
}
