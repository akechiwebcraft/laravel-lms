import { z } from 'zod';

/**
 * AI mock interviews (E26).
 *
 * A rehearsal, and private on purpose: there is no staff key for reading these anywhere in the
 * catalog, and the service resolves the owner from the session rather than from the request. A
 * practice run a teacher can read is not a practice run, it is an assessment, and learners who
 * know it is being read stop using it to fail safely.
 *
 * Everything generated here goes through the same AI port as course content, so a deployment with
 * `AI_PROVIDER=disabled` does not offer the feature at all — rather than offering a button that
 * returns a 503.
 */

export const mockInterviewStatusSchema = z.enum(['DRAFTED', 'ANSWERED', 'REVIEWED']);
export type MockInterviewStatus = z.infer<typeof mockInterviewStatusSchema>;

export const mockQuestionSchema = z.object({
  question: z.string(),
  /** What a good answer covers. Shown *before* answering: this is practice, not an exam. */
  guidance: z.string(),
});
export type MockQuestion = z.infer<typeof mockQuestionSchema>;

export const mockAnswerSchema = z.object({
  index: z.number().int().nonnegative(),
  answer: z.string(),
});
export type MockAnswer = z.infer<typeof mockAnswerSchema>;

export const mockFeedbackSchema = z.object({
  overall: z.string(),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  perQuestion: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      comment: z.string(),
      /** Out of 5. A rehearsal deserves a reading, not a mark that follows anybody anywhere. */
      rating: z.number().int().min(1).max(5),
    }),
  ),
});
export type MockFeedback = z.infer<typeof mockFeedbackSchema>;

export const mockInterviewSchema = z.object({
  id: z.string().uuid(),
  role: z.string(),
  focus: z.string().nullable(),
  status: mockInterviewStatusSchema,
  questions: z.array(mockQuestionSchema),
  answers: z.array(mockAnswerSchema),
  feedback: mockFeedbackSchema.nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type MockInterview = z.infer<typeof mockInterviewSchema>;

export const mockInterviewListSchema = z.object({ items: z.array(mockInterviewSchema) });
export type MockInterviewList = z.infer<typeof mockInterviewListSchema>;

export const MOCK_QUESTION_COUNT = 5;
export const MOCK_ANSWER_MAX = 3000;

export const startMockInterviewSchema = z.object({
  role: z.string().trim().min(2).max(120),
  focus: z.string().trim().max(200).nullish(),
});
export type StartMockInterviewDto = z.infer<typeof startMockInterviewSchema>;

export const answerMockInterviewSchema = z.object({
  answers: z
    .array(
      z.object({ index: z.number().int().min(0).max(20), answer: z.string().trim().max(MOCK_ANSWER_MAX) }),
    )
    .min(1)
    .max(20),
});
export type AnswerMockInterviewDto = z.infer<typeof answerMockInterviewSchema>;
