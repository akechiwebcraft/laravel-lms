import { z } from 'zod';
import { courseLevelSchema } from '../course/course.schema';
import { lessonKindSchema } from '../course/structure.schema';

/**
 * Learner course view + lesson progress (E9.1) — what an enrolled student sees when they open
 * a course, and how completion is recorded.
 *
 * Progress is binary for v1 (a lesson is completed or not); an IN_PROGRESS state and per-media
 * position tracking are later slices. The shapes here are learner-facing: they carry only the
 * outline and each lesson's completion, never authoring fields.
 */

export const progressStatusSchema = z.enum(['NOT_STARTED', 'COMPLETED']);
export type ProgressStatus = z.infer<typeof progressStatusSchema>;

export const setProgressSchema = z.object({
  completed: z.boolean(),
});
export type SetProgressDto = z.infer<typeof setProgressSchema>;

export const learnerLessonSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  kind: lessonKindSchema,
  isPreview: z.boolean(),
  completed: z.boolean(),
});

export const learnerUnitSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  lessons: z.array(learnerLessonSchema),
});

export const learnerModuleSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  units: z.array(learnerUnitSchema),
});

export const learnerCourseSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  summary: z.string().nullable(),
  level: courseLevelSchema,
  modules: z.array(learnerModuleSchema),
  progress: z.object({
    completed: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    percent: z.number().int().min(0).max(100),
  }),
  /** The learner's access window for this course (course access validity). Null fields = no limit. */
  access: z.object({
    expiresAt: z.string().nullable(),
    daysRemaining: z.number().int().nonnegative().nullable(),
  }),
});

export type LearnerLesson = z.infer<typeof learnerLessonSchema>;
export type LearnerUnit = z.infer<typeof learnerUnitSchema>;
export type LearnerModule = z.infer<typeof learnerModuleSchema>;
export type LearnerCourse = z.infer<typeof learnerCourseSchema>;

/** Whole-number percent, guarding against divide-by-zero for a course with no lessons. */
export function progressPercent(completed: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((completed / total) * 100);
}
