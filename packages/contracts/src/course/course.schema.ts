import { z } from 'zod';
import { currencySchema } from '../common/money';

/**
 * Course contracts — the first Core-LMS (E6) slice.
 *
 * One definition powers API validation, the SDK types and the React form resolver
 * (docs/11 §2, step 1). A course here is the catalog entity only: its structure
 * (modules → units → lessons), versioning and approval workflow arrive in later E6
 * slices, so this shape stays deliberately small but real.
 */

export const courseLevelSchema = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']);

/**
 * Content lifecycle. A course is born DRAFT; the transitions to IN_REVIEW / PUBLISHED /
 * ARCHIVED are governed actions (`course.course.{submit,approve,publish,archive}`) with
 * their own endpoints — never a free-form field edit — so `status` is read-only on the
 * update DTO and moves only through those routes (shipped in the workflow slice).
 */
export const contentStatusSchema = z.enum(['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED']);

/** Longest access validity a course may grant, in days (10 years). */
export const ACCESS_DAYS_MAX = 3650;

const accessDaysSchema = z
  .number()
  .int()
  .min(1, 'Access must last at least 1 day — leave it empty for no limit')
  .max(ACCESS_DAYS_MAX, `Access can last at most ${ACCESS_DAYS_MAX} days`)
  .nullish();

/** Editable fields shared by create and update. */
const courseWritableShape = {
  title: z.string().min(3, 'Give the course a title of at least 3 characters').max(160),
  summary: z.string().max(280).nullish(),
  description: z.string().max(20_000).nullish(),
  level: courseLevelSchema.default('BEGINNER'),
  language: z.string().min(2).max(10).default('en'),
  /** Integer minor units (paise for INR). Money is never a float (CLAUDE.md rule 8). */
  priceMinor: z.number().int().min(0).default(0),
  currency: currencySchema.default('INR'),
  durationMinutes: z.number().int().min(0).max(100_000).nullish(),
  /**
   * Access validity: how many days a learner keeps access after enrolling. Null/absent = no limit
   * (lifetime). Stamped onto each enrolment as an absolute `expiresAt` when they enrol; changing it
   * later re-dates existing enrolments too (enrolledAt + days), by the institute's choice.
   */
  accessDays: accessDaysSchema,
  /** Optional catalog category. Validated server-side to belong to the tenant. */
  categoryId: z.string().uuid().nullish(),
  /**
   * Whether learners may join this course themselves from the catalog. Off by default: the
   * existing doors (staff enrol, invite code) are deliberate acts, and opening a third one is
   * a decision the course owner makes. Refused server-side on a paid course — there is no
   * payment step yet, so an open paid course would give the seat away (see catalog.schema).
   */
  selfEnrolment: z.boolean().default(false),
  /**
   * The tenant's own extra fields (E27, docs/14 §7 rule 2). Loosely typed here and validated in
   * the service against the institute's definitions — the shape is per tenant, so it cannot be
   * stated in a shared contract, only compiled from one.
   */
  customFields: z.record(z.unknown()).optional(),
};

export const createCourseSchema = z.object(courseWritableShape);

/** Every field optional on update; `status` is intentionally absent (see above). */
export const updateCourseSchema = z
  .object({
    title: courseWritableShape.title,
    summary: courseWritableShape.summary,
    description: courseWritableShape.description,
    level: courseLevelSchema,
    language: z.string().min(2).max(10),
    priceMinor: z.number().int().min(0),
    currency: currencySchema,
    durationMinutes: z.number().int().min(0).max(100_000).nullish(),
    accessDays: accessDaysSchema,
    categoryId: z.string().uuid().nullish(),
    selfEnrolment: z.boolean(),
    customFields: z.record(z.unknown()).optional(),
  })
  .partial();

/** List query — server-side filter, search and pagination (never client-side sort). */
export const listCoursesQuerySchema = z.object({
  status: contentStatusSchema.optional(),
  level: courseLevelSchema.optional(),
  categoryId: z.string().uuid().optional(),
  q: z.string().max(160).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const courseSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  description: z.string().nullable(),
  level: courseLevelSchema,
  language: z.string(),
  status: contentStatusSchema,
  priceMinor: z.number().int(),
  currency: z.string(),
  durationMinutes: z.number().int().nullable(),
  accessDays: z.number().int().nullable(),
  categoryId: z.string().uuid().nullable(),
  categoryName: z.string().nullable(),
  selfEnrolment: z.boolean(),
  customFields: z.record(z.unknown()),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const courseListSchema = z.object({
  items: z.array(courseSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export type CourseLevel = z.infer<typeof courseLevelSchema>;
export type ContentStatus = z.infer<typeof contentStatusSchema>;
export type Course = z.infer<typeof courseSchema>;
export type CourseList = z.infer<typeof courseListSchema>;
export type CreateCourseDto = z.infer<typeof createCourseSchema>;
export type UpdateCourseDto = z.infer<typeof updateCourseSchema>;
export type ListCoursesQuery = z.infer<typeof listCoursesQuerySchema>;
