import { z } from 'zod';

/**
 * Course progress analytics — the staff view of how a course's enrolled learners are progressing
 * (E7 progress analytics). Read-only aggregation over lesson progress: **counts only, no floats**
 * (completion rates are derived in the UI from the counts, honouring the money/no-float discipline
 * for anything that could accrete rounding error server-side). Every number is real, computed from
 * live enrolments and live lessons — never a sampled estimate.
 */

/** Per-lesson engagement: how many enrolled learners have finished this lesson. */
export const lessonProgressStatSchema = z.object({
  lessonId: z.string().uuid(),
  title: z.string(),
  moduleTitle: z.string(),
  unitTitle: z.string(),
  completedCount: z.number().int(),
});
export type LessonProgressStat = z.infer<typeof lessonProgressStatSchema>;

export const courseProgressAnalyticsSchema = z.object({
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  /** Live enrolments in the course — the denominator for every rate. */
  totalEnrolled: z.number().int(),
  /** Enrolments whose status is COMPLETED (every live lesson done). */
  completedCount: z.number().int(),
  lessonCount: z.number().int(),
  /** Lessons in outline order (module → unit → lesson), each with its completed-learner count. */
  lessons: z.array(lessonProgressStatSchema),
});
export type CourseProgressAnalytics = z.infer<typeof courseProgressAnalyticsSchema>;

/** Whole-number percentage (0–100) of `part` out of `whole`; 0 when there is nothing to divide. */
export function completionPercent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}
