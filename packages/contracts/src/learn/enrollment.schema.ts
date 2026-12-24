import { z } from 'zod';
import { contentStatusSchema, courseLevelSchema } from '../course/course.schema';

/**
 * Enrollment (E8.1) — the link between a learner and a course, and the first surface a
 * student actually gets. Everything built before this was authoring-side.
 *
 * Enrolment is by email rather than by user id: there is no user-picker API yet, and "enrol
 * this person by their email" is the shape institutes actually use. The server resolves the
 * email to a user with an ACTIVE membership in the caller's tenant — it never trusts a
 * client-supplied user id.
 */

export const enrollmentStatusSchema = z.enum(['ACTIVE', 'COMPLETED', 'CANCELLED']);
export type EnrollmentStatus = z.infer<typeof enrollmentStatusSchema>;

export const createEnrollmentSchema = z.object({
  email: z.string().email('Enter the learner’s email address').max(320),
});
export type CreateEnrollmentDto = z.infer<typeof createEnrollmentSchema>;

/**
 * Bulk enrolment (E8.4) — enrol many learners at once by pasting their emails.
 *
 * The request carries a list of already-valid emails; the form parses the pasted blob with
 * `parseEmailList` + `isEmailLike` first, so a malformed token is dropped client-side rather
 * than 400ing the whole batch. Each email is still resolved to an ACTIVE member of the caller's
 * tenant on the server — the client is never trusted for that. Capped so one paste can't run an
 * unbounded loop inside a request-scoped transaction.
 */
export const BULK_ENROLL_MAX = 200;

const bulkEmailSchema = z.string().email().max(320);

export const bulkEnrollSchema = z.object({
  emails: z
    .array(bulkEmailSchema)
    .min(1, 'Enter at least one email address')
    .max(BULK_ENROLL_MAX, `Enrol at most ${BULK_ENROLL_MAX} learners at a time`),
});
export type BulkEnrollDto = z.infer<typeof bulkEnrollSchema>;

/** What happened to one pasted address. */
export const bulkEnrollOutcomeSchema = z.enum(['ENROLLED', 'ALREADY_ENROLLED', 'NOT_A_MEMBER']);
export type BulkEnrollOutcome = z.infer<typeof bulkEnrollOutcomeSchema>;

export const bulkEnrollRowSchema = z.object({
  email: z.string(),
  outcome: bulkEnrollOutcomeSchema,
});
export type BulkEnrollRow = z.infer<typeof bulkEnrollRowSchema>;

/** The per-row report the API returns for a bulk enrol, plus tallies for the summary line. */
export const bulkEnrollResultSchema = z.object({
  rows: z.array(bulkEnrollRowSchema),
  enrolled: z.number().int().nonnegative(),
  alreadyEnrolled: z.number().int().nonnegative(),
  notMembers: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type BulkEnrollResult = z.infer<typeof bulkEnrollResultSchema>;

/**
 * Split a pasted blob of addresses (commas, semicolons, whitespace or newlines) into a deduped,
 * lower-cased list, preserving first-seen order. Purely syntactic — it does not check that an
 * address is a real member (the server does that) and it does not drop malformed tokens; pair it
 * with `isEmailLike` to separate the ones worth sending. Shared by the bulk-enrol form.
 */
export function parseEmailList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const email = token.trim().toLowerCase();
    if (email && !seen.has(email)) {
      seen.add(email);
      out.push(email);
    }
  }
  return out;
}

/** True when a token parses as an email under the same rule the bulk-enrol request enforces. */
export function isEmailLike(value: string): boolean {
  return bulkEmailSchema.safeParse(value.trim()).success;
}

/**
 * A course's roster row — who is enrolled, as shown to a teacher or admin. `status` +
 * `completedAt` are derived from lesson progress (E8 completion): a learner who finishes every
 * lesson flips to COMPLETED; they are never client-asserted.
 */
export const enrollmentSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  userId: z.string().uuid(),
  learnerName: z.string(),
  learnerEmail: z.string(),
  status: enrollmentStatusSchema,
  enrolledAt: z.string(),
  completedAt: z.string().nullable(),
  /** End of access (from the course's access validity at enrolment); null = no limit. */
  expiresAt: z.string().nullable(),
  /** Server-computed so the UI never compares against a client clock. */
  accessExpired: z.boolean(),
});
export type Enrollment = z.infer<typeof enrollmentSchema>;

/** A learner's own enrolled course, as shown on "My courses". */
export const myEnrollmentSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  title: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  level: courseLevelSchema,
  courseStatus: contentStatusSchema,
  status: enrollmentStatusSchema,
  enrolledAt: z.string(),
  completedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  accessExpired: z.boolean(),
  /** Whole days of access left (rounded up, so the last day reads 1); null = no limit; 0 once expired. */
  daysRemaining: z.number().int().nonnegative().nullable(),
});
export type MyEnrollment = z.infer<typeof myEnrollmentSchema>;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When an enrolment made at `from` stops granting access, given the course's access validity.
 * Null days means no limit. Shared by every door that creates or renews an enrolment (staff enrol,
 * bulk enrol, catalog join, invite code) so they can never disagree about the date.
 */
export function accessExpiresAt(accessDays: number | null | undefined, from: Date = new Date()): Date | null {
  if (accessDays === null || accessDays === undefined) return null;
  return new Date(from.getTime() + accessDays * DAY_MS);
}

/** True once an enrolment's access has ended. Expiry is the instant itself: at expiresAt, access is gone. */
export function isAccessExpired(expiresAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (expiresAt === null || expiresAt === undefined) return false;
  const at = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt;
  return at.getTime() <= now.getTime();
}

/**
 * Whole days of access left, rounded up: 3.2 days left reads as 4, the final hours read as 1, and
 * it is 0 only once access has actually ended. Rounding up is deliberate — telling a learner "0 days
 * left" while they can still open the course would be wrong. Null = no limit.
 */
export function daysRemaining(expiresAt: Date | string | null | undefined, now: Date = new Date()): number | null {
  if (expiresAt === null || expiresAt === undefined) return null;
  const at = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt;
  const ms = at.getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / DAY_MS);
}
