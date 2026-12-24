import { z } from 'zod';

/**
 * HR (E25): the staff record, leave, and the staff register.
 *
 * Two decisions run through the whole file and are worth stating once.
 *
 * **Leave is counted in half-days, as integers.** Half a day is the smallest unit an institute
 * actually grants, and the alternative — 0.5 in a float column — is a rounding argument waiting
 * to happen the first time eleven of them are summed against an entitlement. It is the same rule
 * money follows in `common/money`, for the same reason.
 *
 * **The day count is computed, never submitted.** `halfDays` is derived here from the institute's
 * working calendar and its holiday list, so two people applying for the same Friday to Monday get
 * the same answer, and neither of them decides what it is.
 */

// ---- the working calendar ----

/** ISO weekday numbers: 1 = Monday … 7 = Sunday. */
export const workingDaySchema = z.number().int().min(1).max(7);

export const hrSettingsSchema = z.object({
  workingDays: z.array(workingDaySchema),
  fallbackApproverId: z.string().uuid().nullable(),
});
export type HrSettings = z.infer<typeof hrSettingsSchema>;

export const writeHrSettingsSchema = z.object({
  /**
   * At least one working day. An institute with none is closed, and every leave request would
   * come back as zero days — a silent refusal that looks like a bug rather than a policy.
   */
  workingDays: z.array(workingDaySchema).min(1).max(7),
  fallbackApproverId: z.string().uuid().nullish(),
});
export type WriteHrSettingsDto = z.infer<typeof writeHrSettingsSchema>;

export const holidaySchema = z.object({
  id: z.string().uuid(),
  date: z.string(),
  name: z.string(),
});
export type Holiday = z.infer<typeof holidaySchema>;

export const holidayListSchema = z.object({ items: z.array(holidaySchema) });
export type HolidayList = z.infer<typeof holidayListSchema>;

export const writeHolidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  name: z.string().trim().min(1).max(120),
});
export type WriteHolidayDto = z.infer<typeof writeHolidaySchema>;

// ---- staff ----

export const employmentTypeSchema = z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'VISITING', 'INTERN']);
export type EmploymentType = z.infer<typeof employmentTypeSchema>;

export const staffStatusSchema = z.enum(['ACTIVE', 'ON_NOTICE', 'EXITED']);
export type StaffStatus = z.infer<typeof staffStatusSchema>;

export const staffProfileSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  employeeCode: z.string(),
  designation: z.string().nullable(),
  department: z.string().nullable(),
  employmentType: employmentTypeSchema,
  status: staffStatusSchema,
  joinedOn: z.string(),
  exitedOn: z.string().nullable(),
  reportsToId: z.string().uuid().nullable(),
  reportsToName: z.string().nullable(),
  workPhone: z.string().nullable(),
  customFields: z.record(z.unknown()),
});
export type StaffProfile = z.infer<typeof staffProfileSchema>;

export const staffListSchema = z.object({ items: z.array(staffProfileSchema) });
export type StaffList = z.infer<typeof staffListSchema>;

/**
 * Creating a staff record names an existing account. There is no "create the person too" path:
 * accounts are made by invitation (E2), and a second door into the users table that skipped the
 * invitation would be a way to add a colleague nobody ever emailed.
 */
export const createStaffSchema = z.object({
  userId: z.string().uuid(),
  employeeCode: z.string().trim().min(1).max(40),
  designation: z.string().trim().max(120).nullish(),
  department: z.string().trim().max(120).nullish(),
  employmentType: employmentTypeSchema.default('FULL_TIME'),
  joinedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  reportsToId: z.string().uuid().nullish(),
  workPhone: z.string().trim().max(30).nullish(),
  customFields: z.record(z.unknown()).optional(),
});
export type CreateStaffDto = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = createStaffSchema
  .omit({ userId: true })
  .extend({
    status: staffStatusSchema,
    /** Required once the status is EXITED — see `assertExitConsistent`. */
    exitedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'EXITED' && !value.exitedOn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['exitedOn'],
        message: 'An exited colleague needs a last working day',
      });
    }
    if (value.status !== 'EXITED' && value.exitedOn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['exitedOn'],
        message: 'Only an exited colleague has a last working day',
      });
    }
    if (value.exitedOn && value.exitedOn < value.joinedOn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['exitedOn'],
        message: 'The last working day cannot be before the joining date',
      });
    }
  });
export type UpdateStaffDto = z.infer<typeof updateStaffSchema>;

// ---- leave types and balances ----

export const leaveTypeSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  annualHalfDays: z.number().int().nonnegative(),
  paid: z.boolean(),
  description: z.string().nullable(),
  isActive: z.boolean(),
});
export type LeaveType = z.infer<typeof leaveTypeSchema>;

export const leaveTypeListSchema = z.object({ items: z.array(leaveTypeSchema) });
export type LeaveTypeList = z.infer<typeof leaveTypeListSchema>;

export const writeLeaveTypeSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** 730 half-days is a year of them; anything more is a data-entry slip, not a policy. */
  annualHalfDays: z.number().int().min(0).max(730),
  paid: z.boolean().default(true),
  description: z.string().trim().max(300).nullish(),
  isActive: z.boolean().default(true),
});
export type WriteLeaveTypeDto = z.infer<typeof writeLeaveTypeSchema>;

/**
 * One person's position on one kind of leave.
 *
 * `taken` and `pending` are summed from requests rather than stored, so the four numbers here
 * cannot disagree with the request list a colleague is looking at on the same screen.
 */
export const leaveBalanceSchema = z.object({
  leaveTypeId: z.string().uuid(),
  leaveTypeName: z.string(),
  paid: z.boolean(),
  year: z.number().int(),
  entitledHalfDays: z.number().int(),
  takenHalfDays: z.number().int(),
  pendingHalfDays: z.number().int(),
  remainingHalfDays: z.number().int(),
});
export type LeaveBalance = z.infer<typeof leaveBalanceSchema>;

export const setLeaveBalanceSchema = z.object({
  staffId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  year: z.number().int().min(2000).max(2100),
  entitledHalfDays: z.number().int().min(0).max(730),
  note: z.string().trim().max(300).nullish(),
});
export type SetLeaveBalanceDto = z.infer<typeof setLeaveBalanceSchema>;

// ---- leave requests ----

export const leaveRequestStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']);
export type LeaveRequestStatus = z.infer<typeof leaveRequestStatusSchema>;

export const leaveRequestSchema = z.object({
  id: z.string().uuid(),
  staffId: z.string().uuid(),
  staffName: z.string(),
  leaveTypeId: z.string().uuid(),
  leaveTypeName: z.string(),
  fromDate: z.string(),
  toDate: z.string(),
  isHalfDay: z.boolean(),
  halfDays: z.number().int(),
  reason: z.string(),
  status: leaveRequestStatusSchema,
  decidedBy: z.string().uuid().nullable(),
  decidedAt: z.string().datetime().nullable(),
  decisionNote: z.string().nullable(),
  /** Set when an approval chain (E27) decided this rather than a single approver. */
  approvalRequestId: z.string().uuid().nullable(),
  /** True when the reader may act on it: their own pending request, or one they may decide. */
  canCancel: z.boolean(),
  canDecide: z.boolean(),
  createdAt: z.string().datetime(),
});
export type LeaveRequest = z.infer<typeof leaveRequestSchema>;

export const leaveRequestListSchema = z.object({ items: z.array(leaveRequestSchema) });
export type LeaveRequestList = z.infer<typeof leaveRequestListSchema>;

export const createLeaveRequestSchema = z
  .object({
    leaveTypeId: z.string().uuid(),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
    isHalfDay: z.boolean().default(false),
    reason: z.string().trim().min(1).max(500),
  })
  .superRefine((value, ctx) => {
    if (value.toDate < value.fromDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toDate'],
        message: 'The range ends before it starts',
      });
    }
    // A half day is a statement about one day. Applied to a range it is ambiguous — the first
    // day, the last, or half of each? — so it is refused rather than guessed at.
    if (value.isHalfDay && value.toDate !== value.fromDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isHalfDay'],
        message: 'A half day is a single date',
      });
    }
  });
export type CreateLeaveRequestDto = z.infer<typeof createLeaveRequestSchema>;

export const decideLeaveSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(500).nullish(),
});
export type DecideLeaveDto = z.infer<typeof decideLeaveSchema>;

/** The leave screen: what the reader may see, in one payload. */
export const leaveOverviewSchema = z.object({
  /** The reader's own record, when they have one. Null for an admin who is not staff. */
  staffId: z.string().uuid().nullable(),
  balances: z.array(leaveBalanceSchema),
  mine: z.array(leaveRequestSchema),
  /** Requests awaiting this reader's decision. Empty unless they may approve. */
  toDecide: z.array(leaveRequestSchema),
  types: z.array(leaveTypeSchema),
});
export type LeaveOverview = z.infer<typeof leaveOverviewSchema>;

// ---- the staff register ----

export const staffAttendanceStatusSchema = z.enum([
  'PRESENT',
  'ABSENT',
  'LEAVE',
  'HOLIDAY',
  'WEEKLY_OFF',
  'HALF_DAY',
]);
export type StaffAttendanceStatus = z.infer<typeof staffAttendanceStatusSchema>;

export const staffAttendanceRowSchema = z.object({
  staffId: z.string().uuid(),
  staffName: z.string(),
  employeeCode: z.string(),
  department: z.string().nullable(),
  status: staffAttendanceStatusSchema.nullable(),
  checkIn: z.string().datetime().nullable(),
  checkOut: z.string().datetime().nullable(),
  note: z.string().nullable(),
  /** Set when approved leave covers this date — the register says so instead of asking. */
  onLeave: z.boolean(),
});
export type StaffAttendanceRow = z.infer<typeof staffAttendanceRowSchema>;

export const staffRegisterSchema = z.object({
  date: z.string(),
  /** Why the day is not a working one, when it is not: a holiday name, or the weekly off. */
  closedReason: z.string().nullable(),
  rows: z.array(staffAttendanceRowSchema),
});
export type StaffRegister = z.infer<typeof staffRegisterSchema>;

export const markStaffAttendanceSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  entries: z
    .array(
      z.object({
        staffId: z.string().uuid(),
        status: staffAttendanceStatusSchema,
        note: z.string().trim().max(200).nullish(),
      }),
    )
    .min(1)
    .max(500),
});
export type MarkStaffAttendanceDto = z.infer<typeof markStaffAttendanceSchema>;

// ---- the calendar arithmetic ----

/** The longest leave one request may span. Beyond a year it is a career break, applied for once. */
export const LEAVE_MAX_DAYS = 366;

/** ISO weekday (1 = Monday … 7 = Sunday) of a `YYYY-MM-DD` date, read in UTC. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Every date from `from` to `to` inclusive, as `YYYY-MM-DD`, capped at `LEAVE_MAX_DAYS`. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  const cursor = new Date(`${from}T00:00:00Z`);
  while (cursor.getTime() <= end && out.length < LEAVE_MAX_DAYS) {
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/**
 * How much entitlement a request actually consumes.
 *
 * Non-working days and holidays contribute nothing, which is the entire reason this function
 * exists: charging somebody for a Sunday inside a week off is the complaint every leave system
 * gets first. A request that lands entirely on closed days comes back as **zero**, and the
 * service refuses it — not because it is greedy, but because it is a request for nothing.
 */
export function leaveHalfDays(input: {
  fromDate: string;
  toDate: string;
  isHalfDay: boolean;
  workingDays: number[];
  holidays: Iterable<string>;
}): number {
  const working = new Set(input.workingDays);
  const closed = new Set(input.holidays);
  const open = (date: string) => working.has(isoWeekday(date)) && !closed.has(date);

  if (input.isHalfDay) return open(input.fromDate) ? 1 : 0;
  return datesBetween(input.fromDate, input.toDate).filter(open).length * 2;
}

/** "1½ days", "2 days", "½ day" — half-days are storage; nobody says "three half-days". */
export function formatHalfDays(halfDays: number): string {
  const whole = Math.floor(halfDays / 2);
  const half = halfDays % 2 === 1;
  if (whole === 0) return half ? '½ day' : '0 days';
  const label = `${whole}${half ? '½' : ''}`;
  return `${label} ${whole === 1 && !half ? 'day' : 'days'}`;
}

/**
 * What is left, given an entitlement and the requests against it.
 *
 * Pending requests are subtracted as well as approved ones. An institute that shows the
 * optimistic number invites a colleague to apply for leave they have already asked for, and the
 * second refusal arrives after they have booked the tickets.
 */
export function leaveRemaining(entitled: number, taken: number, pending: number): number {
  return entitled - taken - pending;
}
