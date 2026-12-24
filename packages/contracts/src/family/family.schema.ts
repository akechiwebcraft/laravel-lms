import { z } from 'zod';
import { enrollmentStatusSchema } from '../learn/enrollment.schema';
import { myGradesSchema } from '../grade/gradebook.schema';

/**
 * Guardian links and the parent's view (FR-IDN-13, NFR-CMP-2).
 *
 * **A parent sees nothing except through a link.** The `parent` role template has exactly one
 * grant — `learn.progress.view` — and that key alone would be a licence to read every learner in
 * the institute if the routes took a learner id on trust. They do not: every route below resolves
 * the children from the *signed-in guardian's* links first, and a learner id that is not on that
 * list is a 404. The permission says "may read progress"; the link says "whose".
 *
 * **The link is staff-created, not self-claimed.** A guardian relationship is an assertion about
 * a minor's records; letting an account claim one by typing an email address would make FERPA
 * scoping (NFR-CMP-2) a matter of who guesses an address first. `identity.guardian.manage` is an
 * administrator's key.
 *
 * **What a parent gets is what already exists, unchanged**: the child's enrolments with the same
 * progress figures the learner sees, and the child's gradebook line — which counts released
 * results only, because it is the very same read model. Nothing here re-derives a mark, so a
 * parent can never see a result before the learner does.
 */

/** Free text rather than an enum: "Mother", "Nani", "Legal guardian" — families do not enumerate. */
export const relationshipSchema = z.string().min(2).max(80);

export const linkGuardianSchema = z.object({
  guardianUserId: z.string().uuid(),
  relationship: relationshipSchema.nullish(),
});

export const guardianLinkSchema = z.object({
  id: z.string().uuid(),
  guardianId: z.string().uuid(),
  guardianName: z.string(),
  guardianEmail: z.string(),
  learnerId: z.string().uuid(),
  learnerName: z.string(),
  learnerEmail: z.string(),
  relationship: z.string().nullable(),
  createdAt: z.string().datetime(),
});

export const guardianLinkListSchema = z.object({ items: z.array(guardianLinkSchema) });

/** One child, as their guardian's list shows them. */
export const childSummarySchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  relationship: z.string().nullable(),
  courseCount: z.number().int(),
  completedCount: z.number().int(),
  /** Lessons finished across every enrolment, as a percentage. Null when nothing is enrolled. */
  progressPercent: z.number().nullable(),
});

export const childListSchema = z.object({ items: z.array(childSummarySchema) });

export const childCourseSchema = z.object({
  courseId: z.string().uuid(),
  title: z.string(),
  status: enrollmentStatusSchema,
  enrolledAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
  completedLessons: z.number().int(),
  totalLessons: z.number().int(),
  /** The learner's own figure, from the learner's own helper — a course with no lessons reads 0%. */
  percent: z.number(),
});

/**
 * One class the child was expected at, and what was recorded.
 *
 * `status` is nullable and that is the point: a class nobody marked is **unmarked**, not an
 * absence. Rendering a blank register as absences is how a parent is told their child skipped a
 * fortnight of lessons that the teacher simply never took a register for.
 */
export const childAttendanceEntrySchema = z.object({
  sessionId: z.string().uuid(),
  title: z.string(),
  courseTitle: z.string(),
  startsAt: z.string().datetime(),
  status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']).nullable(),
});
export type ChildAttendanceEntry = z.infer<typeof childAttendanceEntrySchema>;

export const childAttendanceSchema = z.object({
  present: z.number().int(),
  late: z.number().int(),
  absent: z.number().int(),
  excused: z.number().int(),
  /** Classes that have happened and nobody marked. Counted, and never counted as absences. */
  unmarked: z.number().int(),
  /**
   * Attended over marked, as a percentage — null when nothing has been marked at all.
   *
   * Computed by `attendancePercent` from the live-classes contract, deliberately reused rather
   * than reimplemented: a parent and the teacher who set an attendance rule must not be looking
   * at two different definitions of the same number. The denominator excludes unmarked classes,
   * because a school that marks one register in ten would otherwise show every child at 10% — a
   * fact about the school's paperwork that reads to a parent as a fact about their child.
   */
  percent: z.number().nullable(),
  /** The most recent classes, newest first. A term's worth of history is a report, not a portal. */
  recent: z.array(childAttendanceEntrySchema),
});
export type ChildAttendance = z.infer<typeof childAttendanceSchema>;

export const childDetailSchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  relationship: z.string().nullable(),
  courses: z.array(childCourseSchema),
  /** The child's own gradebook lines — released results only, from the E16 read model. */
  grades: z.array(myGradesSchema),
  /** Attendance at live classes (E15), for the courses the child is enrolled on. */
  attendance: childAttendanceSchema,
});

export type LinkGuardianDto = z.infer<typeof linkGuardianSchema>;
export type GuardianLink = z.infer<typeof guardianLinkSchema>;
export type GuardianLinkList = z.infer<typeof guardianLinkListSchema>;
export type ChildSummary = z.infer<typeof childSummarySchema>;
export type ChildList = z.infer<typeof childListSchema>;
export type ChildCourse = z.infer<typeof childCourseSchema>;
export type ChildDetail = z.infer<typeof childDetailSchema>;

/**
 * A child's overall progress: lessons finished over lessons enrolled in, across every course.
 *
 * Courses are pooled rather than averaged, so a 40-lesson course does not weigh the same as a
 * 4-lesson one. A child with no enrolments has no percentage — not 0%, which would read as
 * failure where the truth is that nothing has started.
 */
export function overallProgressPercent(
  courses: { completedLessons: number; totalLessons: number }[],
): number | null {
  const total = courses.reduce((sum, course) => sum + course.totalLessons, 0);
  if (total === 0) return null;
  const done = courses.reduce((sum, course) => sum + course.completedLessons, 0);
  return Math.round((done / total) * 1000) / 10;
}
