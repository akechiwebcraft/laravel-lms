import { z } from 'zod';
import { questionDifficultySchema, questionTypeSchema } from './question.schema';

/**
 * Assessments — papers built over the E13.1 question bank.
 *
 * An assessment is the *paper plus its rules*: sections holding questions picked from banks, the
 * FR-ASM-6 rules (time limit, attempts, scoring policy, negative marking, passing score, shuffle,
 * navigation lock), the FR-ASM-7 availability window, and which batches it is set for.
 *
 * **Publishing freezes the paper.** Once PUBLISHED, sections, questions and rules are refused —
 * an attempt is scored against the paper it was sat on, and a paper that can change underneath a
 * candidate cannot be defended. The two things that stay editable are the ones that do not change
 * what was asked: the closing time (extending a deadline is an ordinary act) and the batches it is
 * set for (adding a cohort takes nothing away from the one already sitting it).
 *
 * Marks use the bank's unit — integer hundredths on the wire's way in and out via
 * `marksToHundredths`/`hundredthsToMarks` from `./question.schema`.
 */

export const assessmentTypeSchema = z.enum([
  'PRACTICE', // ungraded, usually unlimited attempts
  'GRADED', // counts
  'MOCK', // full-length rehearsal
  'MIDTERM',
  'FINAL',
  'SURVEY', // no right answers; collected, not scored
]);
export type AssessmentType = z.infer<typeof assessmentTypeSchema>;

/**
 * DRAFT → PUBLISHED → CLOSED. There is no route back to DRAFT: reopening a paper people have
 * already sat is a different act from editing an unpublished one, and duplicating it into a new
 * draft is the honest way to change it (the E6.5 course-duplication argument).
 */
export const assessmentStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'CLOSED']);
export type AssessmentStatus = z.infer<typeof assessmentStatusSchema>;

/** Which of several attempts counts. With `attemptsAllowed: 1` all three agree. */
export const scoringPolicySchema = z.enum(['BEST', 'LAST', 'AVERAGE']);
export type ScoringPolicy = z.infer<typeof scoringPolicySchema>;

export const MAX_SECTIONS = 20;
export const MAX_ATTEMPTS = 100;
/** 24 hours. Longer than any sitting this engine is meant to run. */
export const MAX_TIME_LIMIT_MINUTES = 1_440;

const timeLimit = z.number().int().min(1).max(MAX_TIME_LIMIT_MINUTES);

/** Editable fields shared by create and update. */
const assessmentWritableShape = {
  title: z.string().min(3, 'Give the assessment a title of at least 3 characters').max(160),
  description: z.string().max(5_000).nullish(),
  type: assessmentTypeSchema.default('GRADED'),
  instructions: z.string().max(5_000).nullish(),

  // ---- FR-ASM-6 rules ----
  /** Null means untimed. */
  timeLimitMinutes: timeLimit.nullish(),
  /** Null means unlimited attempts. */
  attemptsAllowed: z.number().int().min(1).max(MAX_ATTEMPTS).nullish(),
  scoringPolicy: scoringPolicySchema.default('BEST'),
  /** When off, the questions' own `negativeMarks` are ignored at scoring time. */
  negativeMarking: z.boolean().default(false),
  /** Percentage of the paper's total marks needed to pass. Null means the paper has no pass mark. */
  passPercent: z.number().int().min(0).max(100).nullish(),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  /** No going back to a previous question once answered. */
  navigationLocked: z.boolean().default(false),

  // ---- FR-ASM-7 availability ----
  /** Null means available as soon as it is published. */
  opensAt: z.string().datetime().nullish(),
  /** Null means it stays open until someone closes it. */
  closesAt: z.string().datetime().nullish(),
  /**
   * A code the candidate must supply to *start* (FR-ASM-7) — what an invigilator reads out at the
   * top of the hour so a paper set for a room cannot be sat from a bedroom. Null means none.
   *
   * Deliberately not a password: it is one shared secret for one sitting, so it is stored and
   * shown in the clear to staff (who have to say it aloud) and never sent to a learner, who is
   * only told that one is needed.
   */
  accessCode: z.string().min(4).max(64).nullish(),
};

/** A window that ends before it starts is never satisfiable, so it is refused rather than stored. */
function checkWindow(
  value: { opensAt?: string | null; closesAt?: string | null },
  ctx: z.RefinementCtx,
): void {
  if (value.opensAt && value.closesAt && Date.parse(value.closesAt) <= Date.parse(value.opensAt)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['closesAt'],
      message: 'The closing time must be after the opening time',
    });
  }
}

export const createAssessmentSchema = z
  .object({ courseId: z.string().uuid(), ...assessmentWritableShape })
  .superRefine(checkWindow);

export const updateAssessmentSchema = z
  .object({
    title: assessmentWritableShape.title,
    description: assessmentWritableShape.description,
    type: assessmentTypeSchema,
    instructions: assessmentWritableShape.instructions,
    timeLimitMinutes: timeLimit.nullish(),
    attemptsAllowed: z.number().int().min(1).max(MAX_ATTEMPTS).nullish(),
    scoringPolicy: scoringPolicySchema,
    negativeMarking: z.boolean(),
    passPercent: z.number().int().min(0).max(100).nullish(),
    shuffleQuestions: z.boolean(),
    shuffleOptions: z.boolean(),
    navigationLocked: z.boolean(),
    opensAt: z.string().datetime().nullish(),
    closesAt: z.string().datetime().nullish(),
    accessCode: assessmentWritableShape.accessCode,
  })
  .partial()
  .superRefine(checkWindow);

/**
 * Fields a PUBLISHED paper still accepts. Named here rather than in the service so the form and
 * the API agree about what a published paper lets you touch (see the file header).
 *
 * `accessCode` belongs with `closesAt`: neither changes what was asked. A paper is often published
 * days ahead and the code decided on the morning — and a code that could not be rotated after a
 * leak would be worth less than no code at all.
 */
export const PUBLISHED_EDITABLE_FIELDS = ['closesAt', 'accessCode'] as const;

export const listAssessmentsQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  status: assessmentStatusSchema.optional(),
  type: assessmentTypeSchema.optional(),
  q: z.string().max(160).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// ---- sections ----

export const createSectionSchema = z.object({
  title: z.string().min(1).max(160),
  instructions: z.string().max(5_000).nullish(),
  /** Per-section timing (FR-ASM-6). Refused server-side if the sections would outlast the paper. */
  timeLimitMinutes: timeLimit.nullish(),
});

export const updateSectionSchema = createSectionSchema.partial();

// ---- questions on a paper ----

export const addPaperQuestionSchema = z.object({
  questionId: z.string().uuid(),
  /**
   * What this question is worth *on this paper*. Null keeps the bank's own marks — the common
   * case, and the reason this is an override rather than a copy: correcting a question's marks in
   * the bank should correct every draft paper that did not deliberately say otherwise.
   */
  marksOverride: z.number().min(0).max(1_000).nullish(),
});

export const reorderPaperQuestionsSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1),
});

// ---- blueprint fill (FR-ASM-5) ----

/** One draw's ceiling. A section of more than this is a paper, not a section. */
export const MAX_BLUEPRINT_DRAW = 50;

/**
 * "Give me n questions from topic T at difficulty D" — the blueprint half of FR-ASM-5, beside
 * the manual pick that E13.2 already shipped.
 *
 * **A blueprint fills a section once, at authoring time; it is not re-drawn per candidate.** That
 * is a deliberate reading of the requirement. Re-drawing per attempt would mean the paper does
 * not exist until someone sits it — no total marks before the first candidate, no frozen paper to
 * defend at publish, and item analytics comparing questions nobody was asked side by side. What
 * this does instead is put the drawn questions on the paper as ordinary links, where the author
 * can see exactly what was picked and swap any of them. Per-attempt variation is what
 * `shuffleQuestions`/`shuffleOptions` are for.
 */
export const fillSectionSchema = z.object({
  /** Draw from one bank, or leave null to draw from every bank in the institute. */
  bankId: z.string().uuid().nullish(),
  /** Questions carrying **all** of these tags. Empty means "any". */
  tags: z.array(z.string().min(1).max(60)).max(10).default([]),
  difficulty: questionDifficultySchema.nullish(),
  type: questionTypeSchema.nullish(),
  count: z.number().int().min(1).max(MAX_BLUEPRINT_DRAW),
  /** What each drawn question is worth on this paper. Null keeps the bank's own marks. */
  marksOverride: z.number().min(0).max(1_000).nullish(),
});

// ---- targeting ----

/** Replaces the whole set: targeting is a state, not a log of additions. */
export const setTargetsSchema = z.object({
  batchIds: z.array(z.string().uuid()).max(200),
});

// ---- responses ----

export const paperQuestionSchema = z.object({
  /** The link's id — what reorder and remove address, not the question's. */
  id: z.string().uuid(),
  questionId: z.string().uuid(),
  position: z.number().int(),
  /** The effective value: the override if there is one, else the bank's. */
  marks: z.number(),
  marksOverride: z.number().nullable(),
  type: z.string(),
  stem: z.string(),
  difficulty: z.string(),
  bankId: z.string().uuid(),
});

/**
 * What a blueprint draw actually did. `available` and `shortfall` are the point: asking for ten
 * when the bank holds six adds the six and **says so**, rather than failing (losing the six) or
 * quietly returning a shorter section the author only notices at publish.
 */
export const fillSectionResultSchema = z.object({
  requested: z.number().int(),
  added: z.number().int(),
  /** Matching questions not already on this paper. */
  available: z.number().int(),
  shortfall: z.number().int(),
  questions: z.array(paperQuestionSchema),
});

export const assessmentSectionSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  instructions: z.string().nullable(),
  timeLimitMinutes: z.number().int().nullable(),
  position: z.number().int(),
  questions: z.array(paperQuestionSchema),
  /** Sum of the section's effective marks. */
  totalMarks: z.number(),
});

/**
 * When each section of a sitting closes (FR-ASM-6 per-section timing).
 *
 * Section limits are **cumulative from the start of the attempt**: a candidate gets section one's
 * minutes, then section two's, in the order the paper lists them. That is how a multi-section
 * paper is actually invigilated ("pens down on Section A"), and it is the only reading that needs
 * no extra state — a per-section clock that starts when the candidate *enters* a section would
 * have to record entry times, and would let someone bank time by never opening a section.
 *
 * An untimed section does not close, and does not delay the ones after it: it can be worked on
 * for as long as the paper's own deadline allows.
 */
export function sectionDeadlines(
  startedAt: Date,
  sections: readonly { position: number; timeLimitMinutes: number | null }[],
): Map<number, Date | null> {
  const ordered = [...sections].sort((a, b) => a.position - b.position);
  const deadlines = new Map<number, Date | null>();
  let elapsed = 0;
  for (const section of ordered) {
    if (section.timeLimitMinutes == null) {
      deadlines.set(section.position, null);
      continue;
    }
    elapsed += section.timeLimitMinutes;
    deadlines.set(section.position, new Date(startedAt.getTime() + elapsed * 60_000));
  }
  return deadlines;
}

export const assessmentSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  courseTitle: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  instructions: z.string().nullable(),
  type: assessmentTypeSchema,
  status: assessmentStatusSchema,
  timeLimitMinutes: z.number().int().nullable(),
  attemptsAllowed: z.number().int().nullable(),
  scoringPolicy: scoringPolicySchema,
  negativeMarking: z.boolean(),
  passPercent: z.number().int().nullable(),
  shuffleQuestions: z.boolean(),
  shuffleOptions: z.boolean(),
  navigationLocked: z.boolean(),
  opensAt: z.string().datetime().nullable(),
  closesAt: z.string().datetime().nullable(),
  /** Staff-facing only — this shape never reaches a learner (see `learnerAssessmentSchema`). */
  accessCode: z.string().nullable(),
  publishedAt: z.string().datetime().nullable(),
  questionCount: z.number().int(),
  totalMarks: z.number(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

/** The full paper — sections, questions and the batches it is set for. Staff-facing. */
export const assessmentDetailSchema = assessmentSchema.extend({
  sections: z.array(assessmentSectionSchema),
  targetBatchIds: z.array(z.string().uuid()),
});

export const assessmentListSchema = z.object({
  items: z.array(assessmentSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export type Assessment = z.infer<typeof assessmentSchema>;
export type AssessmentDetail = z.infer<typeof assessmentDetailSchema>;
export type AssessmentSection = z.infer<typeof assessmentSectionSchema>;
export type PaperQuestion = z.infer<typeof paperQuestionSchema>;
export type AssessmentList = z.infer<typeof assessmentListSchema>;
export type CreateAssessmentDto = z.infer<typeof createAssessmentSchema>;
export type UpdateAssessmentDto = z.infer<typeof updateAssessmentSchema>;
export type ListAssessmentsQuery = z.infer<typeof listAssessmentsQuerySchema>;
export type CreateSectionDto = z.infer<typeof createSectionSchema>;
export type UpdateSectionDto = z.infer<typeof updateSectionSchema>;
export type AddPaperQuestionDto = z.infer<typeof addPaperQuestionSchema>;
export type FillSectionDto = z.infer<typeof fillSectionSchema>;
export type FillSectionResult = z.infer<typeof fillSectionResultSchema>;
export type SetTargetsDto = z.infer<typeof setTargetsSchema>;

/**
 * What a paper must satisfy before it can be published. Shared so the editor can state the reason
 * the button is disabled in the same words the API would have refused with.
 */
export function publishBlockers(paper: {
  status: AssessmentStatus;
  sections: { questions: unknown[] }[];
}): string[] {
  const blockers: string[] = [];
  if (paper.status !== 'DRAFT') blockers.push('Only a draft assessment can be published');
  if (paper.sections.length === 0) blockers.push('Add at least one section');
  else if (paper.sections.every((section) => section.questions.length === 0)) {
    blockers.push('Add at least one question');
  }
  return blockers;
}
