import { z } from 'zod';

/**
 * Lesson Q&A (E9.4) — a discussion attached to a lesson. An enrolled learner asks a question;
 * enrolled peers and teaching staff answer; the asker or a moderator resolves it (FR-LRN-4,
 * US-STU-3). Questions belong to the learner's *enrolment* (so they vanish if the enrolment is
 * removed, like notes and progress); answers belong to their question and may come from a learner
 * or from staff who are not enrolled at all.
 *
 * Two gates, both server-owned: reading/participating needs a live enrolment in the course OR the
 * `learn.qa.moderate` permission (the staff path); resolving or deleting needs to be the author OR
 * a moderator. The client is never trusted for either — see QaService.
 */

/** A question stays short — it is a question, not an essay. Answers get more room. */
export const QUESTION_MAX_LENGTH = 2000;
export const ANSWER_MAX_LENGTH = 5000;

const body = (max: number) => z.string().trim().min(1, 'Write something first').max(max);

export const askQuestionSchema = z.object({ body: body(QUESTION_MAX_LENGTH) });
export type AskQuestionDto = z.infer<typeof askQuestionSchema>;

export const postAnswerSchema = z.object({ body: body(ANSWER_MAX_LENGTH) });
export type PostAnswerDto = z.infer<typeof postAnswerSchema>;

export const resolveQuestionSchema = z.object({ resolved: z.boolean() });
export type ResolveQuestionDto = z.infer<typeof resolveQuestionSchema>;

/**
 * View-model fields are computed server-side from the caller's identity and grants, never sent by
 * the client: `isMine` gates the edit/delete-own controls, `byStaff` renders the "Instructor"
 * badge, `canModerate` (author or moderator) gates resolve/delete on a question.
 */
export const answerSchema = z.object({
  id: z.string().uuid(),
  questionId: z.string().uuid(),
  body: z.string(),
  byStaff: z.boolean(),
  isMine: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Answer = z.infer<typeof answerSchema>;

export const questionSchema = z.object({
  id: z.string().uuid(),
  lessonId: z.string().uuid(),
  body: z.string(),
  resolved: z.boolean(),
  isMine: z.boolean(),
  canModerate: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  answers: z.array(answerSchema),
});
export type Question = z.infer<typeof questionSchema>;

/** The full thread for a lesson, plus whether the viewer holds staff (moderator) powers. */
export const qaThreadSchema = z.object({
  viewerIsStaff: z.boolean(),
  questions: z.array(questionSchema),
});
export type QaThread = z.infer<typeof qaThreadSchema>;

/**
 * A question as it appears in the STAFF Q&A inbox (E9.5) — the same question a learner sees, plus
 * the course/lesson context a teacher needs to know what it is about. The inbox lists questions
 * across the tenant (staff hold `learn.qa.moderate`), so `canModerate` is always true here and the
 * staff member answers/resolves in place through the same E9.4 endpoints.
 */
export const staffQuestionSchema = questionSchema.extend({
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  lessonTitle: z.string(),
});
export type StaffQuestion = z.infer<typeof staffQuestionSchema>;

/** Filter for the staff inbox: `open` (unresolved only, the default) or `all`. */
export const qaInboxStatusValues = ['open', 'all'] as const;
export const qaInboxStatusSchema = z.enum(qaInboxStatusValues).default('open');
export type QaInboxStatus = (typeof qaInboxStatusValues)[number];
