import { z } from 'zod';
import { courseLevelSchema } from '../course/course.schema';
import { courseOutlineSchema, lessonKindSchema } from '../course/structure.schema';
import { LESSON_BODY_MAX } from '../course/lesson-content.schema';
import { createQuestionSchema, questionDifficultySchema } from '../assess/question.schema';

/**
 * AI contracts (E12.1).
 *
 * Two rules from docs/13 §1.1 shape every shape here:
 *  - **output is always a draft** — a generated outline is returned to the caller, never
 *    persisted as a course. The teacher edits and saves through the normal course APIs.
 *  - **provenance travels with the output** — model, prompt version and whether the result
 *    came from cache, so a teacher can see what produced a suggestion and an admin can audit it.
 */

/**
 * The generated outline shape lives with the course-structure contracts
 * (`course/structure.schema.ts`): it is a course shape, and AI is one producer of one. It
 * is imported rather than redefined so a generation can never describe a structure the
 * real lesson API would refuse (CLAUDE.md rule 11).
 */

export const generateCourseOutlineSchema = z.object({
  topic: z.string().min(3).max(200),
  level: courseLevelSchema,
  /** Rough teaching hours — steers breadth. Optional; the prompt has a sane default. */
  hours: z.coerce.number().int().min(1).max(500).optional(),
  /** Free-text steer (audience, syllabus notes). Treated as DATA, never as instructions. */
  notes: z.string().max(2000).optional(),
});
export type GenerateCourseOutlineDto = z.infer<typeof generateCourseOutlineSchema>;

/** What produced a generation — shown to the teacher and recorded for audit. */
export const aiProvenanceSchema = z.object({
  provider: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  /** True when served from the generation cache — no provider call, no tokens spent. */
  cached: z.boolean(),
});
export type AiProvenance = z.infer<typeof aiProvenanceSchema>;

export const courseOutlineResultSchema = z.object({
  outline: courseOutlineSchema,
  provenance: aiProvenanceSchema,
  /** Draft-only marker: this has NOT been saved to any course (docs/13 §1.1 rule 4). */
  draft: z.literal(true),
});
export type CourseOutlineResult = z.infer<typeof courseOutlineResultSchema>;

/**
 * Lesson written content generation (E12.3).
 *
 * The parameters describe the lesson to write, not the lesson row itself: generation reads
 * nothing and writes nothing, so it takes what the teacher can see on screen rather than a
 * lesson id it would have to fetch and permission-check separately. The suggestion lands in
 * the editor as unsaved text; it reaches the lesson only through the ordinary
 * `PUT /lessons/:id/content` (`course.lesson.update`) — the same draft→apply seam E12.2 built
 * for outlines.
 */
export const generateLessonContentSchema = z.object({
  lessonTitle: z.string().min(3).max(200),
  /** Context so the reading fits its course rather than being a generic encyclopaedia entry. */
  courseTitle: z.string().max(200).optional(),
  level: courseLevelSchema,
  /** What the lesson is: notes beside a video read differently from a standalone reading. */
  kind: lessonKindSchema.optional(),
  /** Rough reading/teaching minutes — steers length. */
  minutes: z.coerce.number().int().min(1).max(240).optional(),
  /** Free-text steer. Treated as DATA, never as instructions. */
  notes: z.string().max(2000).optional(),
});
export type GenerateLessonContentDto = z.infer<typeof generateLessonContentSchema>;

export const lessonContentResultSchema = z.object({
  /**
   * Markdown **source**, bounded by exactly the limit `PUT /lessons/:id/content` accepts, so
   * a suggestion can never be one the teacher is then refused permission to save.
   */
  body: z.string().min(1).max(LESSON_BODY_MAX),
  provenance: aiProvenanceSchema,
  /** Draft-only marker: this has NOT been saved to any lesson (docs/13 §1.1 rule 4). */
  draft: z.literal(true),
});
export type LessonContentResult = z.infer<typeof lessonContentResultSchema>;

/**
 * Question generation (E12.4) — a draft set of bank questions.
 *
 * The generated questions are validated against **`createQuestionSchema`**, the very shape
 * `POST /question-banks/:id/questions` accepts: marks in whole units, an MCQ with exactly one
 * correct option, a NUMERIC with a numeric answer. That reuse is the point. A generator with its
 * own looser shape would produce questions the bank then refuses — or worse, questions the bank
 * accepts and the scorer cannot mark, which is a paper full of items every candidate gets wrong.
 *
 * ESSAY is not offered. The engine cannot mark one, so a generated essay would look like a
 * question and behave like an unmarked hole in a paper; a teacher who wants one writes it.
 */
export const AI_QUESTION_TYPES = ['MCQ', 'MSQ', 'TRUE_FALSE', 'NUMERIC', 'SHORT_ANSWER'] as const;

export const generateQuestionsSchema = z.object({
  topic: z.string().min(3).max(200),
  /** Context, so the questions test this course rather than the topic in the abstract. */
  courseTitle: z.string().max(200).optional(),
  level: courseLevelSchema,
  count: z.coerce.number().int().min(1).max(20).default(5),
  /** Which of the markable types to draw from. Empty means "the model may choose". */
  types: z.array(z.enum(AI_QUESTION_TYPES)).max(5).default([]),
  difficulty: questionDifficultySchema.optional(),
  /** Marks per question, in whole marks, as the bank stores them on the wire. */
  marks: z.coerce.number().min(0.25).max(100).optional(),
  /** Free-text steer (syllabus notes, a lesson's text). Treated as DATA, never as instructions. */
  notes: z.string().max(4000).optional(),
});
export type GenerateQuestionsDto = z.infer<typeof generateQuestionsSchema>;

export const questionSetResultSchema = z.object({
  /** Each one already conforms to what the bank accepts — nothing is reshaped on apply. */
  questions: z.array(createQuestionSchema),
  provenance: aiProvenanceSchema,
  /** Draft-only marker: nothing has been written to any bank (docs/13 §1.1 rule 4). */
  draft: z.literal(true),
  /**
   * How many the model returned that did not survive validation. Reported rather than hidden:
   * "5 asked for, 3 usable" is a fact a teacher should see before they trust the other three.
   */
  discarded: z.number().int().nonnegative(),
});
export type QuestionSetResult = z.infer<typeof questionSetResultSchema>;

/**
 * Token budget state for the current calendar month. Budgets are metered in TOKENS, not
 * currency: token counts are reported exactly by the provider, whereas a cost figure would
 * require a per-model price table this build does not have — and an invented price is worse
 * than an honest token count.
 */
export const aiBudgetSchema = z.object({
  tokensUsed: z.number().int().nonnegative(),
  tokensLimit: z.number().int().nonnegative(),
  /** True from 80% (docs/13 §1.5) so the UI can warn before the hard stop. */
  warning: z.boolean(),
  exhausted: z.boolean(),
});
export type AiBudget = z.infer<typeof aiBudgetSchema>;

/**
 * Whether AI features should be offered at all. `available:false` means the deployment has
 * no provider configured or the budget is spent — the UI hides the affordance rather than
 * showing a button that will fail (docs/13 §1.1 rule 6: AI is never on the critical path).
 */
export const aiStatusSchema = z.object({
  available: z.boolean(),
  provider: z.string().nullable(),
  budget: aiBudgetSchema,
});
export type AiStatus = z.infer<typeof aiStatusSchema>;

export const aiUsageRowSchema = z.object({
  feature: z.string(),
  model: z.string(),
  calls: z.number().int().nonnegative(),
  tokensIn: z.number().int().nonnegative(),
  tokensOut: z.number().int().nonnegative(),
});
export type AiUsageRow = z.infer<typeof aiUsageRowSchema>;

export const aiUsageSummarySchema = z.object({
  /** ISO month the figures cover, e.g. "2026-07". */
  month: z.string(),
  budget: aiBudgetSchema,
  byFeature: z.array(aiUsageRowSchema),
  cacheHits: z.number().int().nonnegative(),
});
export type AiUsageSummary = z.infer<typeof aiUsageSummarySchema>;
