import { z } from 'zod';
import { assessmentTypeSchema } from './assessment.schema';
import { questionTypeSchema } from './question.schema';

/**
 * Attempts (E13.3) — a learner sitting a published paper.
 *
 * Three properties shape every type in this file:
 *
 * 1. **The answer key never appears here.** An attempt question carries the stem, the options and
 *    what it is worth; `isCorrect`, `numericAnswer` and `acceptedAnswers` stay on the server. The
 *    E13.1/E13.2 shapes all carry the key because their routes are staff-only — this one is the
 *    learner's, so it is a different shape rather than the same shape with a warning attached.
 * 2. **The clock is the server's.** A response carries `serverTime` and `remainingSeconds`, never
 *    a deadline for the browser to count down against on trust. The client renders the number it
 *    was given and re-asks; the server is what decides an attempt is over.
 * 3. **The attempt snapshots the paper.** Its questions are addressed by their *attempt* ids, not
 *    the bank's, because the same question can be asked twice on different papers and because a
 *    later bank edit must not reach a sitting already under way.
 */

export const attemptStatusSchema = z.enum([
  'IN_PROGRESS',
  /** Submitted — by the candidate, or by the deadline on their behalf (see `autoSubmitted`). */
  'SUBMITTED',
]);
export type AttemptStatus = z.infer<typeof attemptStatusSchema>;

/** Why a paper cannot be started right now. `null` in `blockedReason` means it can. */
export const attemptBlockSchema = z.enum(['NOT_OPEN_YET', 'CLOSED', 'NO_ATTEMPTS_LEFT', 'NOT_TARGETED']);
export type AttemptBlock = z.infer<typeof attemptBlockSchema>;

// ---- what a learner sees before starting ----

export const learnerAssessmentSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  instructions: z.string().nullable(),
  courseId: z.string().uuid(),
  courseTitle: z.string().nullable(),
  type: assessmentTypeSchema,
  questionCount: z.number().int(),
  totalMarks: z.number(),
  timeLimitMinutes: z.number().int().nullable(),
  /** Null means unlimited. */
  attemptsAllowed: z.number().int().nullable(),
  attemptsUsed: z.number().int(),
  passPercent: z.number().int().nullable(),
  negativeMarking: z.boolean(),
  opensAt: z.string().datetime().nullable(),
  closesAt: z.string().datetime().nullable(),
  /** The attempt to resume, if one is still open. */
  openAttemptId: z.string().uuid().nullable(),
  canStart: z.boolean(),
  blockedReason: attemptBlockSchema.nullable(),
  /**
   * Whether starting needs the invigilator's code (FR-ASM-7). The code itself is never here —
   * only the fact that one is wanted, so the page can ask for it instead of failing on submit.
   */
  requiresAccessCode: z.boolean(),
});

export const learnerAssessmentListSchema = z.object({
  items: z.array(learnerAssessmentSchema),
});

// ---- the sitting ----

export const attemptOptionSchema = z.object({
  id: z.string().uuid(),
  text: z.string(),
  position: z.number().int(),
});

export const attemptQuestionSchema = z.object({
  /** The attempt's own id for this question — what answers and the palette address. */
  id: z.string().uuid(),
  position: z.number().int(),
  sectionTitle: z.string(),
  /** Which section this belongs to. Shuffling happens within a section, so grouping survives it. */
  sectionPosition: z.number().int(),
  /**
   * True once this question's section has run out of time (FR-ASM-6). The server refuses saves
   * for it either way — this is so the paper can grey it out rather than let someone type into a
   * box whose contents will be rejected.
   */
  sectionExpired: z.boolean(),
  type: questionTypeSchema,
  stem: z.string(),
  marks: z.number(),
  /** Deducted if wrong, and only when the paper has negative marking on. Shown, never hidden. */
  negativeMarks: z.number(),
  /**
   * What the candidate may see. Never the key: for ORDERING and MATCH these are shuffled and the
   * stored position — which *is* the correct sequence — is replaced by a display index, and for
   * FILL_BLANK the list is empty, because that type's options are the accepted answers.
   */
  options: z.array(attemptOptionSchema),
  /** MATCH only: the left-hand items, in the order to answer them. Without ids, deliberately. */
  prompts: z.array(z.object({ index: z.number().int(), text: z.string() })),
  /** FILL_BLANK only: how many gaps the stem has. */
  blankCount: z.number().int(),
  // ---- the candidate's own working ----
  selectedOptionIds: z.array(z.string().uuid()),
  textAnswer: z.string().nullable(),
  numericAnswer: z.number().nullable(),
  /** FILL_BLANK only: what they typed, in gap order. */
  blankResponses: z.array(z.string()),
  markedForReview: z.boolean(),
  answered: z.boolean(),
});

/** A section of the paper as the candidate sees it mid-sitting, with its own remaining time. */
export const attemptSectionSchema = z.object({
  position: z.number().int(),
  title: z.string(),
  /** Null when the section is untimed — it then runs until the paper's own deadline. */
  deadlineAt: z.string().datetime().nullable(),
  remainingSeconds: z.number().int().nullable(),
  expired: z.boolean(),
  questionCount: z.number().int(),
});

export const attemptSchema = z.object({
  id: z.string().uuid(),
  assessmentId: z.string().uuid(),
  title: z.string(),
  instructions: z.string().nullable(),
  attemptNo: z.number().int(),
  status: attemptStatusSchema,
  autoSubmitted: z.boolean(),
  navigationLocked: z.boolean(),
  totalMarks: z.number(),
  startedAt: z.string().datetime(),
  /** Null on an untimed paper that also has no closing time — nothing to count down to. */
  deadlineAt: z.string().datetime().nullable(),
  submittedAt: z.string().datetime().nullable(),
  /** The server's own clock, so the client can render a countdown without trusting its own. */
  serverTime: z.string().datetime(),
  /** Null when there is no deadline. Never negative: zero means the sitting is over. */
  remainingSeconds: z.number().int().nullable(),
  /** One entry per section on the paper, in paper order, with its own clock (FR-ASM-6). */
  sections: z.array(attemptSectionSchema),
  questions: z.array(attemptQuestionSchema),
});

// ---- writes ----

/**
 * Starting a sitting. The body exists for the access code (FR-ASM-7) and is optional throughout:
 * a paper with no code takes no body at all.
 */
export const startAttemptSchema = z.object({
  accessCode: z.string().max(64).optional(),
});

/**
 * One question's working. Every field is optional because a save is a *patch* of what changed:
 * the palette's "mark for review" is a save with no answer in it, and clearing an answer is
 * `selectedOptionIds: []` or `textAnswer: null` — distinguishable from "not mentioned".
 */
export const saveAnswerSchema = z.object({
  questionId: z.string().uuid(),
  /**
   * A set for MCQ/MSQ/TRUE_FALSE. For ORDERING and MATCH the **order is the answer**, so this
   * array is sent and stored in the candidate's own sequence rather than normalised.
   */
  selectedOptionIds: z.array(z.string().uuid()).max(20).optional(),
  textAnswer: z.string().max(20_000).nullish(),
  numericAnswer: z.number().nullish(),
  /** FILL_BLANK: one typed answer per gap, in gap order. An untouched gap is an empty string. */
  blankResponses: z.array(z.string().max(500)).max(10).optional(),
  markedForReview: z.boolean().optional(),
});

export const saveAnswersSchema = z.object({
  answers: z.array(saveAnswerSchema).min(1).max(200),
});

export const attemptResultSchema = z.object({
  attemptId: z.string().uuid(),
  status: attemptStatusSchema,
  autoSubmitted: z.boolean(),
  submittedAt: z.string().datetime().nullable(),
  answeredCount: z.number().int(),
  questionCount: z.number().int(),
});

export type LearnerAssessment = z.infer<typeof learnerAssessmentSchema>;
export type LearnerAssessmentList = z.infer<typeof learnerAssessmentListSchema>;
export type Attempt = z.infer<typeof attemptSchema>;
export type AttemptSectionView = z.infer<typeof attemptSectionSchema>;
export type AttemptQuestionView = z.infer<typeof attemptQuestionSchema>;
export type StartAttemptDto = z.infer<typeof startAttemptSchema>;
export type SaveAnswerDto = z.infer<typeof saveAnswerSchema>;
export type SaveAnswersDto = z.infer<typeof saveAnswersSchema>;
export type AttemptResult = z.infer<typeof attemptResultSchema>;

/**
 * Seconds left, from the server's own clock. Shared so the API and the countdown agree on the
 * arithmetic — including that it never goes below zero, which is what makes "0" mean "over"
 * rather than "the browser is a minute fast".
 */
export function remainingSeconds(deadline: Date | null, now: Date): number | null {
  if (!deadline) return null;
  return Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / 1000));
}

/**
 * When a sitting must end: the paper's time limit from the moment it started, and never past the
 * assessment's own closing time. A paper that closes in ten minutes does not grant a sixty-minute
 * sitting — the earlier of the two wins, which is the rule a candidate would expect and the one
 * an invigilator would enforce.
 */
export function attemptDeadline(
  startedAt: Date,
  timeLimitMinutes: number | null,
  closesAt: Date | null,
): Date | null {
  const byLimit = timeLimitMinutes == null ? null : new Date(startedAt.getTime() + timeLimitMinutes * 60_000);
  if (byLimit && closesAt) return byLimit < closesAt ? byLimit : closesAt;
  return byLimit ?? closesAt;
}

/** Has this question been answered? Marking for review alone is not an answer. */
export function isAnswered(question: {
  selectedOptionIds: string[];
  textAnswer: string | null;
  numericAnswer: number | null;
  blankResponses?: string[];
}): boolean {
  return (
    question.selectedOptionIds.length > 0 ||
    (question.textAnswer !== null && question.textAnswer.trim().length > 0) ||
    question.numericAnswer !== null ||
    (question.blankResponses ?? []).some((value) => value.trim().length > 0)
  );
}
