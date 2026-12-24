import { z } from 'zod';

/**
 * The question bank (E13.1) — the first Assessment slice, and the foundation every later one
 * stands on: papers pick from it, attempts snapshot it, item analytics aggregate over it.
 *
 * **Marks are integer hundredths**, exactly like money is integer minor units (CLAUDE.md rule 8).
 * A quarter-mark negative penalty is standard in Indian exam formats, and a score is a sum of
 * hundreds of these — floats would drift a total by a hundredth and a candidate would be right to
 * complain. The wire carries marks as a *number of marks* (`2.25`); `marksToHundredths` is the
 * only conversion, and it refuses anything finer than a hundredth rather than rounding silently.
 *
 * **Types are the ones the engine can actually handle.** docs/02-SRS.md FR-ASM-1 lists eleven;
 * this enum lists six, because a type in the enum is a promise that a paper can contain it and an
 * attempt can be scored on it. CODING, MATCH, ORDERING, FILL_BLANK and MEDIA join the enum in the
 * slice that implements them (rule 16: no fabricated capability).
 */

export const questionTypeSchema = z.enum([
  'MCQ', // one correct option
  'MSQ', // several correct options
  'TRUE_FALSE',
  'NUMERIC', // a number, with an optional tolerance
  'SHORT_ANSWER', // free text matched against accepted answers
  'ORDERING', // put the options in the right sequence
  'MATCH', // pair each item on the left with one on the right
  'FILL_BLANK', // type a word into each gap in the stem
  'ESSAY', // human-graded, no key
]);
export type QuestionType = z.infer<typeof questionTypeSchema>;

export const questionDifficultySchema = z.enum(['EASY', 'MEDIUM', 'HARD']);
export type QuestionDifficulty = z.infer<typeof questionDifficultySchema>;

/**
 * Types whose correctness a machine can decide. ESSAY is graded by a person (E13.4).
 *
 * `CODING` from FR-ASM-1 is deliberately absent and is not a missing enum value: scoring code
 * means *running* it, which is a sandboxed executor with a resource budget and a hostile-input
 * threat model — infrastructure, not a scoring branch. An enum entry that reached the marker as
 * "unscorable, decide yourself" would be a coding question in name only.
 */
export const AUTO_GRADED_TYPES: QuestionType[] = [
  'MCQ',
  'MSQ',
  'TRUE_FALSE',
  'NUMERIC',
  'SHORT_ANSWER',
  'ORDERING',
  'MATCH',
  'FILL_BLANK',
];

/** Types that carry a list of options. */
export const OPTION_TYPES: QuestionType[] = ['MCQ', 'MSQ', 'TRUE_FALSE'];

/**
 * Types whose options are an ordered *sequence* rather than a set of choices.
 *
 * ORDERING and MATCH share one storage shape and one scoring rule, and differ only in how they
 * are presented. In both, the correct answer is the option list in `position` order, and the
 * candidate's answer is an ordered list of option ids:
 *
 *  - **ORDERING** — the candidate arranges the options. Their sequence is the answer.
 *  - **MATCH** — each option is a pair (`text` on the left, `matchText` on the right). The rights
 *    are shuffled for display, and the candidate's choice for the *i*-th left is recorded as the
 *    id of the option that right belongs to. Getting every pair right therefore produces exactly
 *    the position order.
 *
 * One rule rather than two is the point: two implementations of "is this sequence correct" would
 * eventually disagree, and a candidate would be the one to find out.
 */
export const SEQUENCE_TYPES: QuestionType[] = ['ORDERING', 'MATCH'];

/**
 * Blanks are options too: one option per accepted answer, `position` naming which blank it
 * belongs to. Several options sharing a position are alternatives for that blank ("colour" and
 * "color"), which is the same "any of these counts" rule SHORT_ANSWER already uses — extended
 * per gap rather than reinvented.
 */
export const BLANK_MARKER = /\{\{\s*(\d+)\s*\}\}/g;

/** The blank indices a stem actually contains, in ascending order and de-duplicated. */
export function blanksInStem(stem: string): number[] {
  const found = new Set<number>();
  for (const match of stem.matchAll(BLANK_MARKER)) {
    const index = Number(match[1]);
    if (Number.isInteger(index) && index > 0) found.add(index);
  }
  return [...found].sort((a, b) => a - b);
}

export const MAX_OPTIONS = 10;
export const MAX_MARKS = 1_000;
/** Gaps in one FILL_BLANK stem. Beyond this it is a worksheet, not a question. */
export const MAX_BLANKS = 10;

// ---- marks ----

/**
 * Convert marks (`2.25`) to the stored integer hundredths (`225`).
 *
 * Throws on a value finer than a hundredth: rounding here would mean a paper worth 100 marks that
 * adds up to 99.99, discovered by a candidate rather than by us. `Math.round` on the multiplication
 * is not sloppiness — it repairs the binary representation of e.g. `0.29 * 100 = 28.999999999999996`
 * *before* the check, which then rejects only genuinely-too-precise input like `0.005`.
 */
export function marksToHundredths(marks: number): number {
  if (!Number.isFinite(marks)) throw new RangeError('Marks must be a finite number');
  const scaled = marks * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new RangeError('Marks cannot be finer than a hundredth of a mark');
  }
  return rounded;
}

/** The inverse. Safe: a hundredth-precision value always round-trips through a double. */
export function hundredthsToMarks(hundredths: number): number {
  return Math.round(hundredths) / 100;
}

/** A marks value on the wire: non-negative, at most `MAX_MARKS`, no finer than a hundredth. */
const marksSchema = z
  .number()
  .min(0)
  .max(MAX_MARKS)
  .refine((n) => {
    try {
      marksToHundredths(n);
      return true;
    } catch {
      return false;
    }
  }, 'Use at most two decimal places');

// ---- banks ----

export const createQuestionBankSchema = z.object({
  name: z.string().min(2, 'Give the bank a name of at least 2 characters').max(120),
  description: z.string().max(500).nullish(),
});
export type CreateQuestionBankDto = z.infer<typeof createQuestionBankSchema>;

export const updateQuestionBankSchema = createQuestionBankSchema.partial();
export type UpdateQuestionBankDto = z.infer<typeof updateQuestionBankSchema>;

export const questionBankSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  /** Live questions in the bank — the number an author actually cares about. */
  questionCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type QuestionBank = z.infer<typeof questionBankSchema>;

// ---- options ----

export const questionOptionInputSchema = z.object({
  text: z.string().min(1, 'An option cannot be empty').max(2_000),
  isCorrect: z.boolean().default(false),
  /** Shown after submission when solutions are released (E13.4). */
  feedback: z.string().max(1_000).nullish(),
  /** MATCH only: the right-hand item this one pairs with. */
  matchText: z.string().min(1).max(2_000).nullish(),
  /**
   * FILL_BLANK only: which gap in the stem this accepted answer belongs to (1-based, matching
   * the `{{1}}` markers). Ignored for every other type, where position is assigned by order.
   */
  blankIndex: z.number().int().min(1).max(MAX_BLANKS).nullish(),
});
export type QuestionOptionInput = z.infer<typeof questionOptionInputSchema>;

export const questionOptionSchema = z.object({
  id: z.string().uuid(),
  text: z.string(),
  isCorrect: z.boolean(),
  feedback: z.string().nullable(),
  position: z.number().int().nonnegative(),
  matchText: z.string().nullable(),
});
export type QuestionOption = z.infer<typeof questionOptionSchema>;

// ---- questions ----

const questionWritableShape = {
  type: questionTypeSchema,
  stem: z.string().min(3, 'Write the question').max(10_000),
  marks: marksSchema.default(1),
  /** Deducted for a wrong answer. Stored positive; the scorer subtracts it. */
  negativeMarks: marksSchema.default(0),
  difficulty: questionDifficultySchema.default('MEDIUM'),
  /** Free-form taxonomy until subjects/topics become first-class (P3 taxonomy). */
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  solution: z.string().max(10_000).nullish(),
  hint: z.string().max(2_000).nullish(),
  options: z.array(questionOptionInputSchema).max(MAX_OPTIONS).default([]),
  /** NUMERIC only: the expected value and how far off may still be right. */
  numericAnswer: marksSchema.nullish(),
  numericTolerance: marksSchema.nullish(),
  /** SHORT_ANSWER only: any of these counts as correct (compared case-insensitively). */
  acceptedAnswers: z.array(z.string().min(1).max(500)).max(20).default([]),
};

/**
 * The rules that make a question *answerable*, applied to whatever shape a caller sends.
 *
 * They live here rather than in the service because the author's form and the API must agree on
 * what a valid MCQ is — one definition, shared (CLAUDE.md rule 11). An MCQ with no correct option
 * is not a data-entry nicety to catch later: it is a question every candidate gets wrong.
 */
function checkQuestionShape(
  value: {
    type: QuestionType;
    stem?: string;
    options: QuestionOptionInput[];
    numericAnswer?: number | null;
    acceptedAnswers: string[];
  },
  ctx: z.RefinementCtx,
): void {
  const correct = value.options.filter((o) => o.isCorrect).length;

  if (SEQUENCE_TYPES.includes(value.type)) {
    checkSequenceShape(value, ctx);
  } else if (value.type === 'FILL_BLANK') {
    checkBlankShape(value, ctx);
  } else if (OPTION_TYPES.includes(value.type)) {
    const expected = value.type === 'TRUE_FALSE' ? 2 : undefined;
    if (expected !== undefined && value.options.length !== expected) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'A true/false question has exactly two options',
      });
    } else if (expected === undefined && value.options.length < 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Give at least two options' });
    }
    if (correct === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Mark the correct answer' });
    }
    // MCQ and TRUE_FALSE have exactly one key; MSQ is the type that means "more than one".
    if (value.type !== 'MSQ' && correct > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'Only one option can be correct — use a multiple-select question for more',
      });
    }
  } else if (value.options.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'This question type has no options',
    });
  }

  if (value.type === 'NUMERIC' && (value.numericAnswer === undefined || value.numericAnswer === null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['numericAnswer'],
      message: 'Give the expected value',
    });
  }
  if (value.type !== 'NUMERIC' && value.numericAnswer !== undefined && value.numericAnswer !== null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['numericAnswer'],
      message: 'Only a numeric question has an expected value',
    });
  }

  if (value.type === 'SHORT_ANSWER' && value.acceptedAnswers.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['acceptedAnswers'],
      message: 'Give at least one accepted answer',
    });
  }
  if (value.type !== 'SHORT_ANSWER' && value.acceptedAnswers.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['acceptedAnswers'],
      message: 'Only a short-answer question has accepted answers',
    });
  }
}

/**
 * ORDERING and MATCH.
 *
 * The stored order **is** the key, so `isCorrect` is meaningless here and is refused rather than
 * ignored: an author who ticked it would reasonably believe it did something. MATCH additionally
 * needs a right-hand item on every row — a pair with one side missing is a row the candidate
 * cannot answer and the scorer cannot mark.
 */
function checkSequenceShape(
  value: { type: QuestionType; options: QuestionOptionInput[] },
  ctx: z.RefinementCtx,
): void {
  if (value.options.length < 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: value.type === 'MATCH' ? 'Give at least two pairs' : 'Give at least two items to order',
    });
  }
  if (value.options.some((option) => option.isCorrect)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'The order you enter these in is the answer — there is no correct option to tick',
    });
  }
  if (value.type === 'MATCH' && value.options.some((option) => !option.matchText?.trim())) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'Every pair needs an item on both sides',
    });
  }
  if (value.type === 'ORDERING' && value.options.some((option) => option.matchText)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'An ordering question has one item per row, not a pair',
    });
  }
}

/**
 * FILL_BLANK.
 *
 * The stem's `{{1}}` markers are the source of truth for how many gaps there are, and every gap
 * must have at least one accepted answer. A gap nobody supplied an answer for is a gap every
 * candidate loses — the same argument as "an MCQ with no correct option".
 */
function checkBlankShape(
  value: { stem?: string; options: QuestionOptionInput[] },
  ctx: z.RefinementCtx,
): void {
  const blanks = blanksInStem(value.stem ?? '');
  if (blanks.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['stem'],
      message: 'Mark each gap in the question with {{1}}, {{2}} and so on',
    });
    return;
  }
  if (blanks.length > MAX_BLANKS) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['stem'], message: `At most ${MAX_BLANKS} gaps` });
  }

  const answered = new Set(
    value.options.map((option) => option.blankIndex).filter((index): index is number => !!index),
  );
  const missing = blanks.filter((blank) => !answered.has(blank));
  if (missing.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: `Give an accepted answer for gap ${missing.join(', ')}`,
    });
  }
  const unknown = [...answered].filter((index) => !blanks.includes(index));
  if (unknown.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: `The question has no gap ${unknown.join(', ')}`,
    });
  }
}

export const createQuestionSchema = z.object(questionWritableShape).superRefine(checkQuestionShape);
export type CreateQuestionDto = z.infer<typeof createQuestionSchema>;

/**
 * Update is a **whole-question replace**, not a patch, and deliberately so: the validity of a
 * question is a property of the whole (type ⇄ options ⇄ key), so a patch that changed `type`
 * alone would have to guess what the options now mean. The editor always holds the full question.
 */
export const updateQuestionSchema = createQuestionSchema;
export type UpdateQuestionDto = z.infer<typeof updateQuestionSchema>;

/**
 * The wire shape of a bank question. Named `assessment*` because `Question` was already taken by
 * lesson Q&A (E9.4) — two different domain objects with one obvious English name, and the newer
 * one yields rather than have every importer disambiguate an alias.
 */
export const assessmentQuestionSchema = z.object({
  id: z.string().uuid(),
  bankId: z.string().uuid(),
  type: questionTypeSchema,
  stem: z.string(),
  marks: z.number(),
  negativeMarks: z.number(),
  difficulty: questionDifficultySchema,
  tags: z.array(z.string()),
  solution: z.string().nullable(),
  hint: z.string().nullable(),
  options: z.array(questionOptionSchema),
  numericAnswer: z.number().nullable(),
  numericTolerance: z.number().nullable(),
  acceptedAnswers: z.array(z.string()),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type AssessmentQuestion = z.infer<typeof assessmentQuestionSchema>;

export const listQuestionsQuerySchema = z.object({
  type: questionTypeSchema.optional(),
  difficulty: questionDifficultySchema.optional(),
  tag: z.string().max(40).optional(),
  q: z.string().max(160).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListQuestionsQuery = z.infer<typeof listQuestionsQuerySchema>;

export const questionListSchema = z.object({
  items: z.array(assessmentQuestionSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type QuestionList = z.infer<typeof questionListSchema>;
