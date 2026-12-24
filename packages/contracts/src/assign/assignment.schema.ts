import { z } from 'zod';
import { marksToHundredths } from '../assess/question.schema';
import { attachmentSchema } from '../common/attachment.schema';

/**
 * Assignments (E14) — work a learner hands in, and a person marks.
 *
 * Deliberately shaped like assessment where the two are the same problem, and deliberately not
 * where they are not: marks are integer hundredths (same discipline, same helpers), publishing
 * makes it real to learners, and grading is a person's act. But there is no timer, no snapshot
 * and no auto-marking — a submission is a document, not an answer key comparison.
 *
 * **All three submission types work end to end.** Text and a URL are columns on the submission;
 * FILE is backed by the shared attachment path, and for that kind the upload *is* the hand-in —
 * there is no second "submit" press, so an empty submission can never appear in a marking queue.
 */

export const assignmentTypeSchema = z.enum(['ASSIGNMENT', 'PROJECT', 'LAB', 'CASE_STUDY', 'HOMEWORK']);
export type AssignmentType = z.infer<typeof assignmentTypeSchema>;

/**
 * What the assignment asks for.
 *
 * `FILE` is backed by attachments rather than a column, because a piece of coursework is often
 * several files and one `url`-shaped column holds one. It also changes *where* the hand-in happens:
 * for a file assignment the upload **is** the submission (see `MAX_SUBMISSION_FILES`), so there is
 * no separate "now submit" step that could leave an empty hand-in sitting in the marking queue.
 */
export const submissionKindSchema = z.enum(['TEXT', 'URL', 'FILE']);
export type SubmissionKind = z.infer<typeof submissionKindSchema>;

export const assignmentStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'CLOSED']);
export type AssignmentStatus = z.infer<typeof assignmentStatusSchema>;

/**
 * What happens after the due date (FR-ASG-3).
 * `BLOCKED` — the door closes. `PENALISED` — accepted, minus a percentage per day started.
 * `ALLOWED` — accepted, marked late, no automatic penalty.
 */
export const latePolicySchema = z.enum(['BLOCKED', 'PENALISED', 'ALLOWED']);
export type LatePolicy = z.infer<typeof latePolicySchema>;

export const submissionStatusSchema = z.enum(['SUBMITTED', 'GRADED', 'RETURNED']);
export type SubmissionStatus = z.infer<typeof submissionStatusSchema>;

export const MAX_SUBMISSION_TEXT = 50_000;

// ---- rubrics (FR-ASG-4) ----
export const MAX_RUBRIC_CRITERIA = 30;
export const MAX_RUBRIC_LEVELS = 10;

const writable = {
  title: z.string().min(3, 'Give the assignment a title of at least 3 characters').max(160),
  description: z.string().max(20_000).nullish(),
  type: assignmentTypeSchema.default('ASSIGNMENT'),
  submissionKind: submissionKindSchema.default('TEXT'),
  /** Marks the assignment is out of. */
  maxMarks: z.number().min(0.01).max(1_000).default(10),
  dueAt: z.string().datetime().nullish(),
  latePolicy: latePolicySchema.default('BLOCKED'),
  /** Percent of the total deducted per day started, when the policy is PENALISED. */
  latePenaltyPercentPerDay: z.number().int().min(0).max(100).default(10),
  /** May a learner replace what they handed in, before it is graded? */
  allowResubmission: z.boolean().default(true),
};

export const createAssignmentSchema = z
  .object({ courseId: z.string().uuid(), ...writable })
  .superRefine((value, ctx) => {
    // A penalty policy with no deadline penalises nothing, and reads as a rule that is being
    // applied. Refused rather than silently ignored.
    if (value.latePolicy !== 'ALLOWED' && !value.dueAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueAt'],
        message: 'A due date is needed before late submissions can be blocked or penalised',
      });
    }
  });

export const updateAssignmentSchema = z
  .object({
    title: writable.title,
    description: writable.description,
    type: assignmentTypeSchema,
    submissionKind: submissionKindSchema,
    maxMarks: z.number().min(0.01).max(1_000),
    dueAt: z.string().datetime().nullish(),
    latePolicy: latePolicySchema,
    latePenaltyPercentPerDay: z.number().int().min(0).max(100),
    allowResubmission: z.boolean(),
  })
  .partial();

export const listAssignmentsQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  status: assignmentStatusSchema.optional(),
  q: z.string().max(160).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const submitAssignmentSchema = z.object({
  text: z.string().max(MAX_SUBMISSION_TEXT).nullish(),
  url: z.string().url().max(2_000).nullish(),
});

export const gradeSubmissionSchema = z.object({
  /**
   * The total, typed by the marker. **Ignored — and refused — when the assignment has a rubric**,
   * where the total is the sum of the criterion marks below. A rubric whose total could be
   * overtyped is decorative, and the number that reaches the gradebook would not be the one the
   * criteria justify.
   */
  awarded: z.number().min(0).max(1_000).optional(),
  /** Required, and complete, when the assignment has a rubric (FR-ASG-4). */
  criteria: z
    .array(
      z.object({
        criterionId: z.string().uuid(),
        awarded: z.number().min(0).max(1_000),
        comment: z.string().max(2_000).nullish(),
      }),
    )
    .max(MAX_RUBRIC_CRITERIA)
    .optional(),
  feedback: z.string().max(10_000).nullish(),
  /** Hand it back for another try instead of closing it off. */
  returnForRevision: z.boolean().default(false),
});

/**
 * The whole rubric, replaced in one write.
 *
 * Criteria are not addressed individually because a rubric is one document: half-applied edits
 * would leave an assignment out of a total nobody chose. An empty array removes the rubric and
 * hands `maxMarks` back to the assignment.
 */
export const setRubricSchema = z.object({
  criteria: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        description: z.string().max(2_000).nullish(),
        maxMarks: z.number().min(0.01).max(1_000),
        /** Optional named bands. A criterion with none is marked by typing a number. */
        levels: z
          .array(
            z.object({
              label: z.string().min(1).max(80),
              description: z.string().max(1_000).nullish(),
              marks: z.number().min(0).max(1_000),
            }),
          )
          .max(MAX_RUBRIC_LEVELS)
          .default([]),
      }),
    )
    .max(MAX_RUBRIC_CRITERIA),
});

// ---- responses ----

export const rubricLevelSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
  description: z.string().nullable(),
  marks: z.number(),
  position: z.number().int(),
});

export const rubricCriterionSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  maxMarks: z.number(),
  position: z.number().int(),
  levels: z.array(rubricLevelSchema),
});

export const assignmentSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  courseTitle: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  type: assignmentTypeSchema,
  status: assignmentStatusSchema,
  submissionKind: submissionKindSchema,
  maxMarks: z.number(),
  dueAt: z.string().datetime().nullable(),
  latePolicy: latePolicySchema,
  latePenaltyPercentPerDay: z.number().int(),
  allowResubmission: z.boolean(),
  publishedAt: z.string().datetime().nullable(),
  submissionCount: z.number().int(),
  gradedCount: z.number().int(),
  /** Empty when the assignment is marked out of a single total (FR-ASG-4). */
  rubric: z.array(rubricCriterionSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const assignmentListSchema = z.object({
  items: z.array(assignmentSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export const submissionSchema = z.object({
  id: z.string().uuid(),
  assignmentId: z.string().uuid(),
  /** Anonymous on the grading queue; the learner's own view knows who they are. */
  learnerRef: z.string(),
  status: submissionStatusSchema,
  text: z.string().nullable(),
  url: z.string().nullable(),
  submittedAt: z.string().datetime(),
  late: z.boolean(),
  daysLate: z.number().int(),
  /** What the marker gave, before the late penalty. */
  awarded: z.number().nullable(),
  /** What it is worth after the late penalty — the number that counts. */
  finalMarks: z.number().nullable(),
  penaltyPercent: z.number().int(),
  feedback: z.string().nullable(),
  gradedAt: z.string().datetime().nullable(),
  /** What was given on each rubric line. Empty when the assignment has no rubric. */
  criterionMarks: z.array(
    z.object({
      criterionId: z.string().uuid(),
      awarded: z.number(),
      comment: z.string().nullable(),
    }),
  ),
  /** The files handed in. Always empty for a TEXT or URL assignment. */
  files: z.array(attachmentSchema),
});

/** What a learner sees: the assignment, and their own submission if there is one. */
export const learnerAssignmentSchema = assignmentSchema.extend({
  mySubmission: submissionSchema.nullable(),
  canSubmit: z.boolean(),
  blockedReason: z.string().nullable(),
});

export const learnerAssignmentListSchema = z.object({ items: z.array(learnerAssignmentSchema) });

export const submissionListSchema = z.object({
  assignmentId: z.string().uuid(),
  assignmentTitle: z.string(),
  maxMarks: z.number(),
  items: z.array(submissionSchema),
});

export type RubricCriterion = z.infer<typeof rubricCriterionSchema>;
export type RubricLevel = z.infer<typeof rubricLevelSchema>;
export type SetRubricDto = z.infer<typeof setRubricSchema>;
export type Assignment = z.infer<typeof assignmentSchema>;
export type AssignmentList = z.infer<typeof assignmentListSchema>;
export type Submission = z.infer<typeof submissionSchema>;
export type SubmissionList = z.infer<typeof submissionListSchema>;
export type LearnerAssignment = z.infer<typeof learnerAssignmentSchema>;
export type LearnerAssignmentList = z.infer<typeof learnerAssignmentListSchema>;
export type CreateAssignmentDto = z.infer<typeof createAssignmentSchema>;
export type UpdateAssignmentDto = z.infer<typeof updateAssignmentSchema>;
export type ListAssignmentsQuery = z.infer<typeof listAssignmentsQuerySchema>;
export type SubmitAssignmentDto = z.infer<typeof submitAssignmentSchema>;
export type GradeSubmissionDto = z.infer<typeof gradeSubmissionSchema>;

// ---- rules shared by the API and the forms ----

/**
 * Days late, counted as **days started** rather than whole days elapsed: an hour past the deadline
 * is one day late, not zero. That is how late penalties are described in practice ("10% per day"),
 * and rounding the other way would make the first day free.
 */
export function daysLate(dueAt: Date | null, submittedAt: Date): number {
  if (!dueAt || submittedAt <= dueAt) return 0;
  return Math.ceil((submittedAt.getTime() - dueAt.getTime()) / 86_400_000);
}

/** The penalty percentage this submission carries, capped at 100 — never a negative mark. */
export function latePenaltyPercent(policy: LatePolicy, perDay: number, late: number): number {
  if (policy !== 'PENALISED' || late <= 0) return 0;
  return Math.min(100, perDay * late);
}

/**
 * The mark that counts, in hundredths: what the marker awarded, less the late penalty, floored at
 * zero. Applying the penalty here rather than asking the marker to do the arithmetic is the point
 * — a marker marks the work, and the policy does the rest, identically for everyone.
 */
export function finalMarksHundredths(awardedHundredths: number, penaltyPercent: number): number {
  if (penaltyPercent <= 0) return awardedHundredths;
  return Math.max(0, Math.round(awardedHundredths * (1 - penaltyPercent / 100)));
}

/** Convenience for callers holding marks rather than hundredths. */
export function finalMarks(awarded: number, penaltyPercent: number): number {
  return finalMarksHundredths(marksToHundredths(awarded), penaltyPercent) / 100;
}

/** Why this learner cannot hand in right now — `null` means they can. */
export function submissionBlocker(input: {
  status: AssignmentStatus;
  dueAt: Date | null;
  latePolicy: LatePolicy;
  now: Date;
  existing: { status: SubmissionStatus } | null;
  allowResubmission: boolean;
}): string | null {
  if (input.status !== 'PUBLISHED') return 'This assignment is not open';
  if (input.existing) {
    // A returned submission is an invitation to try again, so it reopens the door whatever the
    // resubmission setting says — the teacher asked for it back.
    if (input.existing.status === 'GRADED') return 'Your submission has been graded';
    if (input.existing.status === 'SUBMITTED' && !input.allowResubmission) {
      return 'You have already submitted, and this assignment does not allow another attempt';
    }
  }
  if (input.dueAt && input.now > input.dueAt && input.latePolicy === 'BLOCKED') {
    return 'The deadline has passed';
  }
  return null;
}
