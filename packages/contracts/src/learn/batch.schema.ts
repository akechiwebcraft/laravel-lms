import { z } from 'zod';
import { timetableEntrySchema } from './timetable.schema';

/**
 * Batches (E8.2) — a course's sections/cohorts. A batch groups learners already enrolled in a
 * course ("Grade 10 – Section A", "Morning batch") so teaching, and later attendance and
 * timetables, can be organised per cohort rather than per whole course.
 *
 * A batch member links a *batch* to an *enrolment* (not a raw user): you can only place someone
 * in a section of a course they are actually enrolled in, and unenrolling them from the course
 * takes their section membership with it. One batch per enrolment — a learner is in at most one
 * section of any given course.
 */

export const batchStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']);
export type BatchStatus = z.infer<typeof batchStatusSchema>;

export const createBatchSchema = z.object({
  name: z.string().trim().min(1, 'Give the batch a name').max(120),
  /** Optional short label (e.g. "A", "2026-M1"). */
  code: z.string().trim().max(32).nullish(),
  /** Optional seat cap; null/undefined means unlimited. The API refuses assignment past it. */
  capacity: z.number().int().positive().max(100_000).nullish(),
});
export type CreateBatchDto = z.infer<typeof createBatchSchema>;

export const updateBatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    code: z.string().trim().max(32).nullable(),
    capacity: z.number().int().positive().max(100_000).nullable(),
    status: batchStatusSchema,
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Provide at least one field to change');
export type UpdateBatchDto = z.infer<typeof updateBatchSchema>;

/** One learner in a batch, as shown on the section roster. */
export const batchMemberSchema = z.object({
  id: z.string().uuid(),
  enrollmentId: z.string().uuid(),
  userId: z.string().uuid(),
  learnerName: z.string(),
  learnerEmail: z.string(),
  addedAt: z.string(),
});
export type BatchMember = z.infer<typeof batchMemberSchema>;

/**
 * One learner waiting for a seat in a batch (E8 waitlists). When a section is at capacity, staff
 * queue interested learners here in FIFO order (`position`) and promote them into a seat once one
 * opens. A learner waits for at most one batch at a time.
 */
export const batchWaitlistEntrySchema = z.object({
  id: z.string().uuid(),
  enrollmentId: z.string().uuid(),
  userId: z.string().uuid(),
  learnerName: z.string(),
  learnerEmail: z.string(),
  position: z.number().int(),
  addedAt: z.string(),
});
export type BatchWaitlistEntry = z.infer<typeof batchWaitlistEntrySchema>;

/** A batch with its members, waitlist and weekly timetable embedded — the whole section in one read. */
export const batchSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  name: z.string(),
  code: z.string().nullable(),
  status: batchStatusSchema,
  capacity: z.number().int().positive().nullable(),
  members: z.array(batchMemberSchema),
  waitlist: z.array(batchWaitlistEntrySchema),
  timetable: z.array(timetableEntrySchema),
  createdAt: z.string(),
});
export type Batch = z.infer<typeof batchSchema>;

export const assignBatchMemberSchema = z.object({
  enrollmentId: z.string().uuid('Choose a learner to add'),
});
export type AssignBatchMemberDto = z.infer<typeof assignBatchMemberSchema>;

/** Queue a learner on a batch's waitlist (E8 waitlists). */
export const waitlistBatchMemberSchema = z.object({
  enrollmentId: z.string().uuid('Choose a learner to waitlist'),
});
export type WaitlistBatchMemberDto = z.infer<typeof waitlistBatchMemberSchema>;

/**
 * Move a learner from one section to another within the same course (E8 transfers). The target
 * batch is the URL path (`batches/:id/transfer`); the body names the learner and the section they
 * are moving *from*, so a stale UI (someone else already moved them) is caught rather than silently
 * re-placing them.
 */
export const transferBatchMemberSchema = z.object({
  enrollmentId: z.string().uuid('Choose a learner to move'),
  fromBatchId: z.string().uuid('Name the batch the learner is moving from'),
});
export type TransferBatchMemberDto = z.infer<typeof transferBatchMemberSchema>;
