import { z } from 'zod';
import { emailSchema } from '../auth/auth.schema';

/**
 * The learner and teacher directories.
 *
 * Both nav entries existed from Phase 1 and both led to a `<ModuleStub />`, because permission
 * gating is not existence. This is what they should have been.
 *
 * **They are not a second user list.** `/admin/users` already answers "who belongs to this
 * institute, and what may they do" — a second copy of that with a role filter would be the
 * duplicate-surface mistake this codebase has spent time undoing elsewhere. These answer a
 * different question, the *teaching* one: how many courses is this learner on and how far through
 * are they; what does this teacher run. So each row carries work, not account administration, and
 * changing a person is still a link away to the directory that owns that.
 *
 * **Who counts as a student or a teacher is a role, not a guess.** Membership alone does not say;
 * an institute that renames its roles keeps working because the query is by role key, and a
 * person holding both roles appears in both lists, which is the truth about them.
 */

/** A learner, with what they are enrolled on. */
export const learnerDirectoryEntrySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: emailSchema,
  membershipStatus: z.enum(['ACTIVE', 'SUSPENDED']),
  joinedAt: z.string().datetime(),
  /**
   * Enrolment and progress are **null, not zero**, for a caller who may see people but not
   * enrolments. Zero would read as "this learner is on nothing", which is a different fact and
   * a wrong one.
   */
  activeCourses: z.number().int().nullable(),
  completedCourses: z.number().int().nullable(),
  /**
   * Lessons finished over lessons that still exist, pooled across their courses — the same
   * definition the parent portal uses, so a parent and a teacher never see two different numbers
   * for the same child. Null when there is nothing enrolled to average over.
   */
  progressPercent: z.number().nullable(),
});
export type LearnerDirectoryEntry = z.infer<typeof learnerDirectoryEntrySchema>;

export const learnerDirectorySchema = z.object({
  items: z.array(learnerDirectoryEntrySchema),
  total: z.number().int(),
  limit: z.number().int(),
  /** False when the caller may not read enrolments, so the UI omits those columns rather than
   *  rendering a row of dashes it cannot explain. */
  includesLearning: z.boolean(),
});
export type LearnerDirectory = z.infer<typeof learnerDirectorySchema>;

/** A teacher, with what they run. */
export const teacherDirectoryEntrySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: emailSchema,
  membershipStatus: z.enum(['ACTIVE', 'SUSPENDED']),
  joinedAt: z.string().datetime(),
  /** Roles they hold here, because "teacher" and "academic head" are different jobs. */
  roles: z.array(z.string()),
  /**
   * Courses they authored. `Course.createdBy` is the only teacher↔course link the data model
   * actually has: there is no instructor assignment table, and inferring one from who marks the
   * work would be a guess presented as a fact. Null when the caller cannot read courses.
   */
  authoredCourses: z.number().int().nullable(),
});
export type TeacherDirectoryEntry = z.infer<typeof teacherDirectoryEntrySchema>;

export const teacherDirectorySchema = z.object({
  items: z.array(teacherDirectoryEntrySchema),
  total: z.number().int(),
  limit: z.number().int(),
  includesCourses: z.boolean(),
});
export type TeacherDirectory = z.infer<typeof teacherDirectorySchema>;

export const directoryQuerySchema = z.object({
  q: z.string().max(160).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type DirectoryQuery = z.infer<typeof directoryQuerySchema>;

/** The role keys each directory is built from. Seeded templates; see the seed. */
export const LEARNER_ROLE_KEYS = ['student'] as const;
export const TEACHER_ROLE_KEYS = ['teacher', 'academic-head'] as const;
