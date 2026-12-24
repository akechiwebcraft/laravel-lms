import { z } from 'zod';
import { courseLevelSchema } from '../course/course.schema';

/**
 * The course catalog (`course.catalog.view`) — what a learner can browse *before* they are
 * enrolled, and the one place they can join a course on their own without a code.
 *
 * Two separate questions, deliberately kept apart:
 *  - **discoverability**: every PUBLISHED course in the institute is listed. Browsing is not
 *    joining, and a catalog that hid the courses you must ask to join would make asking
 *    impossible. Drafts are never listed — they are unfinished, and `course.course.view` is
 *    the staff key for those.
 *  - **self-enrolment**: opt-in per course (`selfEnrolment`), default off. Enrolment has always
 *    been an act someone performs (staff enrol, or a learner redeems a code); this adds a third
 *    door and the course owner decides whether it is open.
 *
 * A price is displayed but cannot yet be *paid* (finance is Phase 3), so a paid course can never
 * be open for self-enrolment — the server refuses the combination rather than letting a learner
 * take a paid seat for free.
 */

/** One row in the browse list. `enrolled` answers "am I already in?" for the reader specifically. */
export const catalogCourseSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  level: courseLevelSchema,
  language: z.string(),
  priceMinor: z.number().int(),
  currency: z.string(),
  durationMinutes: z.number().int().nullable(),
  categoryId: z.string().uuid().nullable(),
  categoryName: z.string().nullable(),
  /** Whether this course accepts self-enrolment from the catalog at all. */
  selfEnrolment: z.boolean(),
  /** True when the reader already has a live enrolment — the card links to the player instead. */
  enrolled: z.boolean(),
});
export type CatalogCourse = z.infer<typeof catalogCourseSchema>;

export const catalogListSchema = z.object({
  items: z.array(catalogCourseSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type CatalogList = z.infer<typeof catalogListSchema>;

/** Browse query — server-side filter, search and paging, like every other list (rule: no client sort). */
export const listCatalogQuerySchema = z.object({
  q: z.string().max(160).optional(),
  categoryId: z.string().uuid().optional(),
  level: courseLevelSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type ListCatalogQuery = z.infer<typeof listCatalogQuerySchema>;

/**
 * The detail page. It carries the outline as **titles only** — no `contentRef`, no lesson body,
 * no media. A syllabus is what a prospective learner needs to decide; the content itself stays
 * behind the enrolment gate that `/learn/courses/:id` enforces.
 */
export const catalogLessonSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  kind: z.string(),
  durationMinutes: z.number().int().nullable(),
  isPreview: z.boolean(),
});

export const catalogUnitSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  lessons: z.array(catalogLessonSchema),
});

export const catalogModuleSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  units: z.array(catalogUnitSchema),
});

export const catalogCourseDetailSchema = catalogCourseSchema.extend({
  description: z.string().nullable(),
  lessonCount: z.number().int().nonnegative(),
  modules: z.array(catalogModuleSchema),
});
export type CatalogCourseDetail = z.infer<typeof catalogCourseDetailSchema>;

/** What a successful self-enrolment returns: enough to send the learner straight into the player. */
export const catalogEnrolResultSchema = z.object({
  courseId: z.string().uuid(),
  enrollmentId: z.string().uuid(),
});
export type CatalogEnrolResult = z.infer<typeof catalogEnrolResultSchema>;
