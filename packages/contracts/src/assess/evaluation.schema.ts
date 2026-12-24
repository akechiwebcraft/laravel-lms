import { z } from 'zod';
import { attemptStatusSchema } from './attempt.schema';
import { scoringPolicySchema } from './assessment.schema';
import { questionTypeSchema, AUTO_GRADED_TYPES, type QuestionType } from './question.schema';

/**
 * Evaluation and results (E13.4).
 *
 * Scoring happens over the **attempt's own snapshot** — the key was copied at start, so a bank
 * edit after the sitting cannot change what a candidate scored. Everything here is in marks on
 * the wire and integer hundredths in store, exactly as the rest of the module.
 *
 * Two states a result can be in, and the difference matters to a candidate:
 * `PENDING_REVIEW` — the objective part is scored, an essay is waiting for a person.
 * `EVALUATED` — every question has a mark. Only then can a total be trusted, and only then is
 * there anything worth releasing.
 */

export const evaluationStatusSchema = z.enum(['PENDING_REVIEW', 'EVALUATED']);
export type EvaluationStatus = z.infer<typeof evaluationStatusSchema>;

/** How one question was marked. `AUTO` means a machine decided; `MANUAL` means a person did. */
export const markSourceSchema = z.enum(['AUTO', 'MANUAL']);
export type MarkSource = z.infer<typeof markSourceSchema>;

export const questionResultSchema = z.object({
  id: z.string().uuid(),
  position: z.number().int(),
  sectionTitle: z.string(),
  type: questionTypeSchema,
  stem: z.string(),
  marks: z.number(),
  /** What was awarded. Negative when negative marking bit. Null while an essay waits for a human. */
  awarded: z.number().nullable(),
  source: markSourceSchema.nullable(),
  /** A marker's note to the candidate. */
  feedback: z.string().nullable(),
  answered: z.boolean(),
});

export const attemptResultDetailSchema = z.object({
  attemptId: z.string().uuid(),
  assessmentId: z.string().uuid(),
  assessmentTitle: z.string(),
  attemptNo: z.number().int(),
  status: attemptStatusSchema,
  evaluation: evaluationStatusSchema,
  submittedAt: z.string().datetime().nullable(),
  /** Sum of awarded marks, floored at zero — a paper cannot be worth less than nothing. */
  score: z.number().nullable(),
  totalMarks: z.number(),
  percent: z.number().nullable(),
  passPercent: z.number().int().nullable(),
  passed: z.boolean().nullable(),
  /** Whether the learner may see this yet. A result is released, never leaked. */
  released: z.boolean(),
  questions: z.array(questionResultSchema),
});

/** One learner's standing on a paper across every attempt, under the paper's scoring policy. */
export const assessmentResultSchema = z.object({
  assessmentId: z.string().uuid(),
  assessmentTitle: z.string(),
  scoringPolicy: scoringPolicySchema,
  attempts: z.array(
    z.object({
      attemptId: z.string().uuid(),
      attemptNo: z.number().int(),
      submittedAt: z.string().datetime().nullable(),
      evaluation: evaluationStatusSchema,
      score: z.number().nullable(),
      percent: z.number().nullable(),
      released: z.boolean(),
    }),
  ),
  /** The counted score under the policy — null while any counted attempt is still unmarked. */
  finalScore: z.number().nullable(),
  finalPercent: z.number().nullable(),
  passed: z.boolean().nullable(),
});

// ---- the marker's side ----

export const evaluationQueueItemSchema = z.object({
  attemptId: z.string().uuid(),
  attemptNo: z.number().int(),
  submittedAt: z.string().datetime().nullable(),
  /** Deliberately not the candidate's name: marking is anonymised (FR-ASM-9). */
  candidateRef: z.string(),
  pendingQuestions: z.number().int(),
  totalMarks: z.number(),
});

export const evaluationQueueSchema = z.object({
  assessmentId: z.string().uuid(),
  assessmentTitle: z.string(),
  items: z.array(evaluationQueueItemSchema),
});

// ---- the register: who sat this paper ----

/**
 * One sitting, **named** — the deliberate opposite of the queue above.
 *
 * These are different jobs and so different keys. Marking is anonymised because knowing whose
 * script it is changes what a marker awards (FR-ASM-9), and the queue drops an attempt the moment
 * it is fully marked. But "did Ravi sit it, and what did he put for question three?" is a real
 * question a teacher, a head of year or a parent-evening conversation needs answered, and until
 * now `assess.attempt.view` was catalogued, granted to teachers and academic heads, and enforced
 * by nothing at all.
 *
 * The register is therefore *not* the queue with names added: it lists every sitting including
 * the finished ones, and it is read-only. Awarding a mark stays behind `assess.attempt.evaluate`.
 */
export const attemptRegisterItemSchema = z.object({
  attemptId: z.string().uuid(),
  attemptNo: z.number().int(),
  userId: z.string().uuid(),
  learnerName: z.string(),
  learnerEmail: z.string(),
  status: attemptStatusSchema,
  evaluation: evaluationStatusSchema,
  startedAt: z.string().datetime(),
  submittedAt: z.string().datetime().nullable(),
  /** Whether the clock ran out on them, rather than their choosing to hand in. */
  autoSubmitted: z.boolean(),
  score: z.number().nullable(),
  totalMarks: z.number(),
  percent: z.number().nullable(),
  released: z.boolean(),
});

export const attemptRegisterSchema = z.object({
  assessmentId: z.string().uuid(),
  assessmentTitle: z.string(),
  items: z.array(attemptRegisterItemSchema),
});

/** The named detail of one sitting: the register's row, plus the answers. */
export const attemptReviewSchema = attemptResultDetailSchema.extend({
  userId: z.string().uuid(),
  learnerName: z.string(),
  learnerEmail: z.string(),
  autoSubmitted: z.boolean(),
});

export type AttemptRegister = z.infer<typeof attemptRegisterSchema>;
export type AttemptRegisterItem = z.infer<typeof attemptRegisterItemSchema>;
export type AttemptReview = z.infer<typeof attemptReviewSchema>;

export const gradeAnswerSchema = z.object({
  questionId: z.string().uuid(),
  awarded: z.number().min(-1_000).max(1_000),
  feedback: z.string().max(5_000).nullish(),
});

export const gradeAttemptSchema = z.object({
  marks: z.array(gradeAnswerSchema).min(1).max(200),
});

// ---- item analytics (FR-ASM-11) ----

/**
 * Why an item is worth a second look. Flags are **computed, never stored**: they follow from the
 * numbers beside them, and a stored flag would go stale the moment one more candidate sits the
 * paper. Each is a statement a question-setter can act on, not a score.
 */
export const itemFlagSchema = z.enum([
  /** Almost nobody got it right — a mis-keyed question looks exactly like this. */
  'TOO_HARD',
  /** Almost everybody did. Fine in a mastery test, wasted space in a ranking one. */
  'TOO_EASY',
  /** The candidates who did well overall did *worse* on this item than the ones who did badly. */
  'NEGATIVE_DISCRIMINATION',
  /** A distractor nobody chose is not a distractor. */
  'DEAD_DISTRACTOR',
  /** More candidates chose one wrong option than chose the key. */
  'POPULAR_DISTRACTOR',
]);

export const itemOptionStatsSchema = z.object({
  text: z.string(),
  isCorrect: z.boolean(),
  chosen: z.number().int(),
  /** Of the candidates who answered this item at all. */
  chosenPercent: z.number(),
});

export const itemAnalysisSchema = z.object({
  questionId: z.string().uuid(),
  stem: z.string(),
  sectionTitle: z.string(),
  type: questionTypeSchema,
  marks: z.number(),
  /** Sittings that were asked this item. */
  responses: z.number().int(),
  /** Of those, how many actually answered it. */
  attempted: z.number().int(),
  /**
   * Difficulty index (the classical p-value): mean proportion of the item's marks earned.
   * **Higher means easier** — the name is a term of art, not a mistake.
   */
  difficultyIndex: z.number().nullable(),
  /**
   * Discrimination: the top group's mean proportion minus the bottom group's, by total score.
   * Positive is good (strong candidates do better on it); near zero says the item separates
   * nobody; negative says something is wrong with it. Null when there are too few sittings for
   * the two groups to mean anything.
   */
  discriminationIndex: z.number().nullable(),
  averageMarks: z.number(),
  options: z.array(itemOptionStatsSchema),
  flags: z.array(itemFlagSchema),
});

export const itemAnalysisReportSchema = z.object({
  assessmentId: z.string().uuid(),
  assessmentTitle: z.string(),
  /** Submitted sittings the numbers are computed over. */
  attemptsCounted: z.number().int(),
  /** Below this, discrimination is not reported at all rather than reported meaninglessly. */
  discriminationMinimum: z.number().int(),
  items: z.array(itemAnalysisSchema),
});

// ---- regrade (FR-ASM-14) ----

/**
 * How to put a bad item right across every sitting.
 *
 * `RESYNC_KEY` re-marks the item from the **corrected bank question** — the "we published the
 * wrong answer" case, and the one FR-ASM-14 names. It only works where the options still match by
 * text: a key correction changes which option is right, not what the options say, and an item
 * whose wording also changed is a different question that should not be silently re-scored.
 *
 * `AWARD_FULL` gives every candidate the item's marks — the "this question was unanswerable"
 * case, where there is no right answer to re-mark against.
 */
export const regradeModeSchema = z.enum(['RESYNC_KEY', 'AWARD_FULL']);

export const regradeSchema = z.object({
  mode: regradeModeSchema,
  /** Required. A regrade changes marks people may already have seen; it has to say why. */
  reason: z.string().min(3).max(500),
});

export const regradeResultSchema = z.object({
  questionId: z.string().uuid(),
  mode: regradeModeSchema,
  /** Sittings carrying this item. */
  attemptsTouched: z.number().int(),
  /** Of those, how many ended up with a different mark. */
  marksChanged: z.number().int(),
  /** How many of the changed sittings had already been released to the candidate. */
  releasedAffected: z.number().int(),
  /** Sittings skipped because their snapshot no longer matches the bank question's options. */
  skippedMismatched: z.number().int(),
  /** Marks a person had set that the regrade replaced. */
  manualReplaced: z.number().int(),
});

export type ItemFlag = z.infer<typeof itemFlagSchema>;
export type ItemOptionStats = z.infer<typeof itemOptionStatsSchema>;
export type ItemAnalysis = z.infer<typeof itemAnalysisSchema>;
export type ItemAnalysisReport = z.infer<typeof itemAnalysisReportSchema>;
export type RegradeMode = z.infer<typeof regradeModeSchema>;
export type RegradeDto = z.infer<typeof regradeSchema>;
export type RegradeResult = z.infer<typeof regradeResultSchema>;

export type QuestionResult = z.infer<typeof questionResultSchema>;
export type AttemptResultDetail = z.infer<typeof attemptResultDetailSchema>;
export type AssessmentResult = z.infer<typeof assessmentResultSchema>;
export type EvaluationQueue = z.infer<typeof evaluationQueueSchema>;
export type EvaluationQueueItem = z.infer<typeof evaluationQueueItemSchema>;
export type GradeAttemptDto = z.infer<typeof gradeAttemptSchema>;

// ---- the scoring rules, shared so a marker and the engine agree ----

/**
 * Score one snapshotted question, in integer hundredths.
 *
 * `null` means "a person must decide" — an ESSAY, always. Everything else is decided here, and
 * deliberately conservatively:
 *
 *  - **MSQ is all-or-nothing.** Partial credit needs a policy (half for a right tick? a penalty
 *    for a wrong one?) that the paper cannot yet express, and inventing one silently would mean
 *    two institutes reading the same mark differently.
 *  - **An unanswered question scores zero, never a penalty.** Negative marking punishes a wrong
 *    answer, not silence — that is the near-universal convention in the exam formats this
 *    targets, and the opposite would be a nasty surprise.
 *  - **SHORT_ANSWER is compared case-insensitively on trimmed text**, against the accepted list.
 *    No fuzzy matching: a near-miss is a judgement call, and this returns marks, not opinions.
 */
export function scoreQuestion(
  question: {
    type: QuestionType;
    marks: number;
    negativeMarks: number;
    numericAnswer: number | null;
    numericTolerance: number | null;
    acceptedAnswers: string[];
    selectedOptionIds: string[];
    textAnswer: string | null;
    numericResponse: number | null;
    /** FILL_BLANK: one typed answer per gap, in gap order. Empty for every other type. */
    blankResponses?: string[];
    /**
     * `position` carries two meanings, one per family: for ORDERING/MATCH it is the correct place
     * in the sequence; for FILL_BLANK it is which gap this accepted answer belongs to. Both are
     * "the option's slot", which is why one column serves both.
     */
    options: { id: string; isCorrect: boolean; position?: number; text?: string }[];
  },
  negativeMarking: boolean,
): number | null {
  if (!AUTO_GRADED_TYPES.includes(question.type)) return null;

  const answered =
    question.selectedOptionIds.length > 0 ||
    (question.textAnswer !== null && question.textAnswer.trim().length > 0) ||
    question.numericResponse !== null ||
    (question.blankResponses ?? []).some((value) => value.trim().length > 0);
  if (!answered) return 0;

  const wrong = negativeMarking ? -question.negativeMarks : 0;

  /**
   * ORDERING and MATCH: the answer is a sequence, and the correct sequence is the options in
   * their stored order. One rule for both — see `SEQUENCE_TYPES`. All-or-nothing, for the reason
   * MSQ is: partial credit for a sequence needs a policy (Kendall's tau? adjacent pairs?) that
   * the paper cannot express, and two institutes would read the same mark differently.
   */
  if (question.type === 'ORDERING' || question.type === 'MATCH') {
    const expected = [...question.options]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((option) => option.id);
    const given = question.selectedOptionIds;
    const exact = given.length === expected.length && expected.every((id, index) => given[index] === id);
    return exact ? question.marks : wrong;
  }

  /**
   * FILL_BLANK: every gap must be right, each compared the way SHORT_ANSWER is — trimmed and
   * case-insensitive against the alternatives recorded for that gap. A gap with no recorded
   * answer cannot be got right, and the contract refuses to save such a question at all.
   */
  if (question.type === 'FILL_BLANK') {
    const gaps = [...new Set(question.options.map((option) => option.position ?? 0))].sort((a, b) => a - b);
    const responses = question.blankResponses ?? [];
    const allRight = gaps.every((gap, index) => {
      const given = (responses[index] ?? '').trim().toLowerCase();
      if (!given) return false;
      return question.options
        .filter((option) => (option.position ?? 0) === gap)
        .some((option) => (option.text ?? '').trim().toLowerCase() === given);
    });
    return allRight ? question.marks : wrong;
  }

  if (question.type === 'MCQ' || question.type === 'TRUE_FALSE' || question.type === 'MSQ') {
    const correct = new Set(question.options.filter((option) => option.isCorrect).map((o) => o.id));
    const chosen = new Set(question.selectedOptionIds);
    const exact = correct.size === chosen.size && [...correct].every((id) => chosen.has(id));
    return exact ? question.marks : wrong;
  }

  if (question.type === 'NUMERIC') {
    if (question.numericAnswer === null || question.numericResponse === null) return wrong;
    const tolerance = question.numericTolerance ?? 0;
    return Math.abs(question.numericResponse - question.numericAnswer) <= tolerance ? question.marks : wrong;
  }

  // SHORT_ANSWER
  const given = (question.textAnswer ?? '').trim().toLowerCase();
  const hit = question.acceptedAnswers.some((accepted) => accepted.trim().toLowerCase() === given);
  return hit ? question.marks : wrong;
}

/**
 * The attempt total, in hundredths: the sum of awarded marks, **floored at zero**.
 *
 * Negative marking can take a candidate below zero on the arithmetic; no exam board reports a
 * negative total, and a gradebook that has to handle one would be the first place the convention
 * breaks. Returns null while any question is unmarked — a partial total is worse than none.
 */
export function attemptScore(awarded: (number | null)[]): number | null {
  if (awarded.some((value) => value === null)) return null;
  const total = awarded.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return Math.max(0, total);
}

/** Percentage of the paper, rounded to one decimal. Zero-mark papers have no percentage. */
export function scorePercent(score: number, totalMarks: number): number | null {
  if (totalMarks <= 0) return null;
  return Math.round((score / totalMarks) * 1000) / 10;
}

// ---- item analytics arithmetic (FR-ASM-11), shared so the API and any later export agree ----

/**
 * Fewer sittings than this and the upper/lower groups are one or two scripts each, where a single
 * candidate swings discrimination from +1 to −1. Reporting nothing beats reporting noise.
 */
export const DISCRIMINATION_MIN_ATTEMPTS = 10;

/** The classic upper/lower fraction. 27% is the textbook value and maximises the split's power. */
const GROUP_FRACTION = 0.27;

/**
 * Difficulty index: the mean proportion of an item's marks that candidates earned.
 *
 * Computed over *everyone asked*, not just those who answered — an item nobody dared attempt is a
 * hard item, and dropping the blanks would report it as easy. Null when nobody was asked, and
 * floored at zero so negative marking cannot produce a "difficulty" below the scale.
 */
export function itemDifficulty(awarded: (number | null)[], marks: number): number | null {
  const scored = awarded.filter((value): value is number => value !== null);
  if (scored.length === 0 || marks <= 0) return null;
  const mean = scored.reduce((sum, value) => sum + value, 0) / scored.length;
  return Math.round(Math.max(0, Math.min(1, mean / marks)) * 1000) / 1000;
}

/**
 * Discrimination index: the top group's mean proportion on this item minus the bottom group's,
 * where the groups are the best and worst `GROUP_FRACTION` of sittings **by total score**.
 *
 * Null below `DISCRIMINATION_MIN_ATTEMPTS`, and null when nobody in either group has a mark for
 * the item. Range −1 … +1.
 */
export function itemDiscrimination(
  rows: { total: number; awarded: number | null }[],
  marks: number,
): number | null {
  const usable = rows.filter((row) => row.awarded !== null);
  if (usable.length < DISCRIMINATION_MIN_ATTEMPTS || marks <= 0) return null;

  const ranked = [...usable].sort((a, b) => b.total - a.total);
  const size = Math.max(1, Math.floor(ranked.length * GROUP_FRACTION));
  const top = ranked.slice(0, size);
  const bottom = ranked.slice(-size);

  const mean = (group: typeof ranked) =>
    group.reduce((sum, row) => sum + Math.max(0, Math.min(marks, row.awarded ?? 0)), 0) /
    (group.length * marks);

  return Math.round((mean(top) - mean(bottom)) * 1000) / 1000;
}

/**
 * What is worth a second look about an item. Ordered most-serious first, so a list truncated for
 * display still leads with the reason a setter should care.
 */
export function itemFlags(input: {
  difficultyIndex: number | null;
  discriminationIndex: number | null;
  attempted: number;
  options: { isCorrect: boolean; chosen: number }[];
}): ItemFlag[] {
  const flags: ItemFlag[] = [];
  if (input.discriminationIndex !== null && input.discriminationIndex < 0) {
    flags.push('NEGATIVE_DISCRIMINATION');
  }
  if (input.difficultyIndex !== null && input.difficultyIndex < 0.2) flags.push('TOO_HARD');
  if (input.difficultyIndex !== null && input.difficultyIndex > 0.95) flags.push('TOO_EASY');

  if (input.options.length > 0 && input.attempted > 0) {
    const key = input.options.filter((option) => option.isCorrect);
    const distractors = input.options.filter((option) => !option.isCorrect);
    const keyChosen = key.reduce((sum, option) => sum + option.chosen, 0);
    if (distractors.some((option) => option.chosen === 0)) flags.push('DEAD_DISTRACTOR');
    if (distractors.some((option) => option.chosen > keyChosen)) flags.push('POPULAR_DISTRACTOR');
  }
  return flags;
}

/**
 * Which attempt counts, under the paper's policy. Null while any counted attempt is still
 * unmarked — an average that quietly skips the ungraded attempt is a wrong number, not a partial
 * one, and BEST could flip the moment the missing mark arrives.
 */
export function finalScore(
  policy: 'BEST' | 'LAST' | 'AVERAGE',
  attempts: { attemptNo: number; score: number | null }[],
): number | null {
  if (attempts.length === 0) return null;
  if (attempts.some((attempt) => attempt.score === null)) return null;
  const scores = attempts.map((attempt) => attempt.score ?? 0);
  if (policy === 'BEST') return Math.max(...scores);
  if (policy === 'LAST') {
    const last = [...attempts].sort((a, b) => b.attemptNo - a.attemptNo)[0];
    return last?.score ?? null;
  }
  return Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length);
}
