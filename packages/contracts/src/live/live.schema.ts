import { z } from 'zod';

/**
 * Live classes (E15) — a scheduled meeting, and who turned up.
 *
 * **The provider is a link, deliberately.** docs/02-SRS.md names Zoom, Meet and Teams adapters;
 * this ships `EXTERNAL`, where a teacher pastes the meeting URL their institute already uses.
 * A provider *integration* means OAuth, per-tenant credentials, webhook attendance and recording
 * retrieval — real work, and pretending to have it by putting "Zoom" in a dropdown that only
 * stores a link would be a fabricated capability (rule 16). `provider` exists as an enum so the
 * real adapters slot in beside it without a migration of meaning.
 *
 * **The join URL is not part of the listing.** It is handed out by its own endpoint, to a learner
 * the session is actually for, inside the join window — a meeting link in a list is a meeting
 * link in a screenshot.
 */

export const liveProviderSchema = z.enum(['EXTERNAL']);
export type LiveProvider = z.infer<typeof liveProviderSchema>;

export const liveStatusSchema = z.enum(['SCHEDULED', 'CANCELLED', 'ENDED']);
export type LiveStatus = z.infer<typeof liveStatusSchema>;

export const attendanceStatusSchema = z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']);
export type AttendanceStatus = z.infer<typeof attendanceStatusSchema>;

/** How early a learner may join, and how long the door stays open after the start. */
export const JOIN_OPENS_MINUTES_BEFORE = 15;

/**
 * How a class repeats (FR-LIV-2). The occurrences are **created as real rows** — see the schema
 * comment on `LiveSession.seriesId` for why a stored rule with virtual occurrences would not
 * survive the first cancelled week.
 *
 * Bounded by a count rather than only a date so a scheduler cannot type "until 2099" and create
 * four thousand classes by accident.
 */
export const MAX_SERIES_OCCURRENCES = 60;

export const repeatSchema = z
  .object({
    frequency: z.enum(['DAILY', 'WEEKLY']),
    /**
     * Weekly only: 0 = Sunday. Empty repeats on the same weekday the first class falls on, which
     * is what somebody who set a start time and pressed "weekly" meant.
     */
    daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    /** How many classes in total, the first one included. */
    count: z.number().int().min(2).max(MAX_SERIES_OCCURRENCES),
  })
  .optional();

const writable = {
  title: z.string().min(3).max(160),
  description: z.string().max(5_000).nullish(),
  /** Null targets the whole course; a batch narrows it to that cohort. */
  batchId: z.string().uuid().nullish(),
  provider: liveProviderSchema.default('EXTERNAL'),
  joinUrl: z.string().url().max(2_000),
  /** Who is taking it — whose diary a clash is checked against (FR-LIV-2). */
  hostId: z.string().uuid().nullish(),
  /** Where it is held. A label, not a bookable resource; clashes are an exact match on it. */
  room: z.string().max(120).nullish(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
};

export const createLiveSessionSchema = z
  .object({
    courseId: z.string().uuid(),
    ...writable,
    repeat: repeatSchema,
    /**
     * Schedule anyway despite a clash. Off by default: a double-booked teacher is a mistake far
     * more often than a decision, and the refusal names what it clashed with. When a scheduler
     * genuinely means it — two rooms, a co-taught session — they say so, and the fact that they
     * overrode is in the audit entry for the create.
     */
    ignoreConflicts: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endsAt'],
        message: 'A class must end after it starts',
      });
    }
  });

export const updateLiveSessionSchema = z
  .object({
    title: writable.title,
    description: writable.description,
    batchId: z.string().uuid().nullish(),
    joinUrl: z.string().url().max(2_000),
    hostId: z.string().uuid().nullish(),
    room: z.string().max(120).nullish(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
  })
  // No `repeat` here: a recurrence describes how a set was *created*. Editing one class edits
  // that class; the rest of the series is reached by cancelling it or moving each one.
  .partial();

export const listLiveSessionsQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  status: liveStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const markAttendanceSchema = z.object({
  entries: z
    .array(
      z.object({
        userId: z.string().uuid(),
        status: attendanceStatusSchema,
        note: z.string().max(500).nullish(),
      }),
    )
    .min(1)
    .max(500),
});

// ---- responses ----

export const liveSessionSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  courseTitle: z.string().nullable(),
  batchId: z.string().uuid().nullable(),
  batchName: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  provider: liveProviderSchema,
  status: liveStatusSchema,
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  hostId: z.string().uuid().nullable(),
  hostName: z.string().nullable(),
  room: z.string().nullable(),
  /** Non-null when this class is one of a repeating set; null for a one-off. */
  seriesId: z.string().uuid().nullable(),
  /** Present only for staff, who need it to check the link they set. Never in a learner listing. */
  joinUrl: z.string().nullable(),
  attendanceMarked: z.number().int(),
  presentCount: z.number().int(),
  createdAt: z.string().datetime(),
});

export const liveSessionListSchema = z.object({
  items: z.array(liveSessionSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

/** The learner's view: no link until they ask for it, and a reason when they cannot. */
export const learnerLiveSessionSchema = liveSessionSchema.omit({ joinUrl: true }).extend({
  canJoin: z.boolean(),
  blockedReason: z.string().nullable(),
  myAttendance: attendanceStatusSchema.nullable(),
});

export const learnerLiveSessionListSchema = z.object({ items: z.array(learnerLiveSessionSchema) });

export const attendanceRowSchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  status: attendanceStatusSchema.nullable(),
  note: z.string().nullable(),
  joinedAt: z.string().datetime().nullable(),
});

export const attendanceSheetSchema = z.object({
  sessionId: z.string().uuid(),
  sessionTitle: z.string(),
  rows: z.array(attendanceRowSchema),
});

// ---- the course register (FR-ATT-1/2) ----

/**
 * One learner's line of the course register: how they were marked in each class, and what that
 * comes to as a percentage.
 *
 * `percent` is null when nothing about them has been marked yet — the same rule the gradebook
 * follows. A learner nobody has taken a register for has not attended 0%; they are unknown, and
 * saying 0% would put them below every rule in the product on their first day.
 */
export const attendanceRegisterRowSchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  /** One entry per session in the register, in the same order as `sessions`. */
  marks: z.array(attendanceStatusSchema.nullable()),
  present: z.number().int(),
  /** Classes that count towards the percentage — marked, and not excused. */
  counted: z.number().int(),
  percent: z.number().nullable(),
  /**
   * Whether this learner meets the course's minimum-attendance rule. Null when there is no rule,
   * or when nothing has been marked — "not yet known" is not the same as "failing".
   */
  meetsMinimum: z.boolean().nullable(),
});

export const attendanceRuleSchema = z.object({
  minPercent: z.number().int(),
  /** When true, a learner below the bar is refused when they try to start an assessment. */
  blocksAssessment: z.boolean(),
});

export const attendanceRegisterSchema = z.object({
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  sessions: z.array(
    z.object({
      id: z.string().uuid(),
      title: z.string(),
      startsAt: z.string().datetime(),
      status: liveStatusSchema,
    }),
  ),
  rows: z.array(attendanceRegisterRowSchema),
  /** Null when the course has no minimum-attendance rule. */
  rule: attendanceRuleSchema.nullable(),
});

/** Setting the rule. A `null` body removes it and the course stops gating on attendance. */
export const setAttendanceRuleSchema = z.object({
  minPercent: z.number().int().min(0).max(100),
  blocksAssessment: z.boolean().default(false),
});

// ---- self check-in (FR-ATT-1) ----

/**
 * The code a teacher shows in the room. Short enough to read off a screen and type, and rotated
 * per session rather than per institute — a code reused across classes is a code that leaks.
 */
export const CHECK_IN_CODE_LENGTH = 6;

export const setCheckInCodeSchema = z.object({
  /** Null switches self check-in off for the class. */
  code: z.string().min(4).max(16).nullable(),
});

export const checkInSchema = z.object({ code: z.string().min(1).max(16) });

export const checkInResultSchema = z.object({
  sessionId: z.string().uuid(),
  status: attendanceStatusSchema,
  markedAt: z.string().datetime(),
});

// ---- regularization (FR-ATT-3) ----

export const regularizationStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type RegularizationStatus = z.infer<typeof regularizationStatusSchema>;

/**
 * A learner's claim that a class's mark is wrong. `reason` is required and not nullable: an
 * unexplained correction to a register is exactly what a regularization trail exists to prevent.
 */
export const requestRegularizationSchema = z.object({
  requestedStatus: attendanceStatusSchema,
  reason: z.string().min(5).max(1_000),
});

export const decideRegularizationSchema = z.object({
  approve: z.boolean(),
  note: z.string().max(1_000).nullish(),
});

export const regularizationSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  sessionTitle: z.string(),
  sessionStartsAt: z.string().datetime(),
  userId: z.string().uuid(),
  userName: z.string(),
  /** What the register says today. Null when the class was never marked for them. */
  currentStatus: attendanceStatusSchema.nullable(),
  requestedStatus: attendanceStatusSchema,
  reason: z.string(),
  status: regularizationStatusSchema,
  decidedBy: z.string().uuid().nullable(),
  decidedAt: z.string().datetime().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string().datetime(),
});

export const regularizationListSchema = z.object({ items: z.array(regularizationSchema) });

export const listRegularizationsQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  status: regularizationStatusSchema.optional(),
});

export type AttendanceRegisterRow = z.infer<typeof attendanceRegisterRowSchema>;
export type AttendanceRegister = z.infer<typeof attendanceRegisterSchema>;
export type AttendanceRule = z.infer<typeof attendanceRuleSchema>;
export type SetAttendanceRuleDto = z.infer<typeof setAttendanceRuleSchema>;
export type SetCheckInCodeDto = z.infer<typeof setCheckInCodeSchema>;
export type CheckInDto = z.infer<typeof checkInSchema>;
export type CheckInResult = z.infer<typeof checkInResultSchema>;
export type Regularization = z.infer<typeof regularizationSchema>;
export type RegularizationList = z.infer<typeof regularizationListSchema>;
export type RequestRegularizationDto = z.infer<typeof requestRegularizationSchema>;
export type DecideRegularizationDto = z.infer<typeof decideRegularizationSchema>;
export type ListRegularizationsQuery = z.infer<typeof listRegularizationsQuerySchema>;

export type LiveSession = z.infer<typeof liveSessionSchema>;
export type LiveSessionList = z.infer<typeof liveSessionListSchema>;
export type LearnerLiveSession = z.infer<typeof learnerLiveSessionSchema>;
export type LearnerLiveSessionList = z.infer<typeof learnerLiveSessionListSchema>;
export type AttendanceSheet = z.infer<typeof attendanceSheetSchema>;
export type AttendanceRow = z.infer<typeof attendanceRowSchema>;
export type CreateLiveSessionDto = z.infer<typeof createLiveSessionSchema>;
export type UpdateLiveSessionDto = z.infer<typeof updateLiveSessionSchema>;
export type ListLiveSessionsQuery = z.infer<typeof listLiveSessionsQuerySchema>;
export type MarkAttendanceDto = z.infer<typeof markAttendanceSchema>;

/**
 * Why this learner cannot join right now — `null` means they can.
 *
 * The window opens a quarter of an hour before the start (nobody joins a class to the second) and
 * closes when the class ends. A cancelled class is never joinable, whatever the clock says.
 */
export function joinBlocker(session: {
  status: LiveStatus;
  startsAt: Date;
  endsAt: Date;
  now: Date;
}): string | null {
  if (session.status === 'CANCELLED') return 'This class was cancelled';
  if (session.now > session.endsAt) return 'This class has ended';
  const opens = new Date(session.startsAt.getTime() - JOIN_OPENS_MINUTES_BEFORE * 60_000);
  if (session.now < opens) return 'This class has not opened yet';
  return null;
}

/**
 * Expand a recurrence into the exact sittings that will be created (FR-LIV-2).
 *
 * Every occurrence keeps the **first class's time of day and duration**: somebody who scheduled
 * Tuesday 10:00–11:00 and pressed "weekly" means 10:00–11:00, not "the same number of
 * milliseconds later each week", which is what naive date arithmetic across a DST boundary gives
 * you. Adding whole days to a UTC instant preserves the wall-clock time in UTC, which is what the
 * rest of this module stores and displays.
 *
 * Weekly with `daysOfWeek` walks forward day by day and takes the matching weekdays, so
 * "Mon/Wed/Fri × 12" produces four weeks rather than twelve. The first class is always included,
 * whatever weekday it falls on — refusing to schedule the class somebody just typed because its
 * own weekday was not ticked would be pedantry.
 */
export function expandSeries(
  startsAt: Date,
  endsAt: Date,
  repeat: { frequency: 'DAILY' | 'WEEKLY'; daysOfWeek: number[]; count: number } | undefined,
): { startsAt: Date; endsAt: Date }[] {
  const durationMs = endsAt.getTime() - startsAt.getTime();
  if (!repeat) return [{ startsAt, endsAt }];

  const occurrences: { startsAt: Date; endsAt: Date }[] = [{ startsAt, endsAt }];
  const wanted =
    repeat.frequency === 'WEEKLY' && repeat.daysOfWeek.length > 0 ? [...new Set(repeat.daysOfWeek)] : null;
  const step = repeat.frequency === 'DAILY' || wanted ? 1 : 7;

  let cursor = startsAt;
  // Bounded independently of `count` so a daysOfWeek set that matches nothing cannot spin: the
  // walk gives up after a year rather than looking for a weekday that will never come.
  for (let guard = 0; occurrences.length < repeat.count && guard < 366; guard += 1) {
    cursor = new Date(cursor.getTime() + step * 86_400_000);
    if (wanted && !wanted.includes(cursor.getUTCDay())) continue;
    occurrences.push({ startsAt: cursor, endsAt: new Date(cursor.getTime() + durationMs) });
  }
  return occurrences;
}

/** Do two windows overlap? Touching ends do not: 10–11 and 11–12 are back-to-back, not a clash. */
export function overlaps(a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/** Two room labels are the same room when they read the same. There is no room registry. */
export function sameRoom(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

/**
 * Whether a learner clears the course's minimum-attendance bar (FR-ATT-2).
 *
 * Three answers, not two. `null` means *not yet known* — no rule, or nothing marked — and it is
 * deliberately distinct from `false`, because the gate that reads this must let an unmarked
 * learner sit their exam. A register nobody has taken is a failure of the institute's process,
 * and the person it must not fall on is the candidate.
 */
export function meetsAttendanceMinimum(
  percent: number | null,
  rule: { minPercent: number } | null,
): boolean | null {
  if (!rule || percent === null) return null;
  return percent >= rule.minPercent;
}

/** Attendance percentage over a set of marked sessions, rounded to one decimal. */
export function attendancePercent(rows: { status: AttendanceStatus | null }[]): number | null {
  const marked = rows.filter((row) => row.status !== null);
  if (marked.length === 0) return null;
  // LATE counts as attended: the learner was there. EXCUSED is not counted against them either,
  // so it is removed from the denominator rather than scored as an absence.
  const counted = marked.filter((row) => row.status !== 'EXCUSED');
  if (counted.length === 0) return null;
  const present = counted.filter((row) => row.status === 'PRESENT' || row.status === 'LATE').length;
  return Math.round((present / counted.length) * 1000) / 10;
}
