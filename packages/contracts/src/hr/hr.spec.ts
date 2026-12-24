import { describe, expect, it } from 'vitest';
import {
  createLeaveRequestSchema,
  datesBetween,
  formatHalfDays,
  isoWeekday,
  leaveHalfDays,
  leaveRemaining,
  updateStaffSchema,
  writeHrSettingsSchema,
} from './hr.schema';

const MON_TO_SAT = [1, 2, 3, 4, 5, 6];

describe('the working calendar', () => {
  it('reads weekdays in UTC so a leave count does not depend on the server’s timezone', () => {
    expect(isoWeekday('2026-07-27')).toBe(1); // a Monday
    expect(isoWeekday('2026-08-02')).toBe(7); // the Sunday after
  });

  it('counts a range inclusively at both ends', () => {
    expect(datesBetween('2026-07-27', '2026-07-29')).toEqual(['2026-07-27', '2026-07-28', '2026-07-29']);
    expect(datesBetween('2026-07-27', '2026-07-27')).toEqual(['2026-07-27']);
  });
});

describe('what a leave request costs', () => {
  it('does not charge for the weekend inside a week off', () => {
    // Monday to the following Monday, Sunday closed: eight calendar days, seven working.
    expect(
      leaveHalfDays({
        fromDate: '2026-07-27',
        toDate: '2026-08-03',
        isHalfDay: false,
        workingDays: MON_TO_SAT,
        holidays: [],
      }),
    ).toBe(14);
  });

  it('does not charge for a holiday in the middle either', () => {
    expect(
      leaveHalfDays({
        fromDate: '2026-07-27',
        toDate: '2026-07-29',
        isHalfDay: false,
        workingDays: MON_TO_SAT,
        holidays: ['2026-07-28'],
      }),
    ).toBe(4);
  });

  it('follows the institute’s own week rather than a European one', () => {
    // An institute that works Sunday to Thursday. The same Friday–Saturday costs nothing here
    // and two days elsewhere, which is the whole reason the calendar is configurable.
    const gulfWeek = [7, 1, 2, 3, 4];
    expect(
      leaveHalfDays({
        fromDate: '2026-07-31', // Friday
        toDate: '2026-08-01', // Saturday
        isHalfDay: false,
        workingDays: gulfWeek,
        holidays: [],
      }),
    ).toBe(0);
  });

  it('is one half-day for a half day, and nothing if that day is closed', () => {
    expect(
      leaveHalfDays({
        fromDate: '2026-07-27',
        toDate: '2026-07-27',
        isHalfDay: true,
        workingDays: MON_TO_SAT,
        holidays: [],
      }),
    ).toBe(1);
    expect(
      leaveHalfDays({
        fromDate: '2026-07-27',
        toDate: '2026-07-27',
        isHalfDay: true,
        workingDays: MON_TO_SAT,
        holidays: ['2026-07-27'],
      }),
    ).toBe(0);
  });
});

describe('what is left', () => {
  it('subtracts pending requests as well as approved ones', () => {
    // 20 days entitlement, 6 taken, 4 asked for. Showing 14 would invite a colleague to apply
    // for leave they have already applied for.
    expect(leaveRemaining(40, 12, 8)).toBe(20);
  });

  it('reads half-days back as people say them', () => {
    expect(formatHalfDays(1)).toBe('½ day');
    expect(formatHalfDays(2)).toBe('1 day');
    expect(formatHalfDays(3)).toBe('1½ days');
    expect(formatHalfDays(0)).toBe('0 days');
  });
});

describe('the request form', () => {
  it('refuses a range that ends before it starts', () => {
    const result = createLeaveRequestSchema.safeParse({
      leaveTypeId: '00000000-0000-0000-0000-000000000001',
      fromDate: '2026-07-29',
      toDate: '2026-07-27',
      reason: 'Family',
    });
    expect(result.success).toBe(false);
  });

  it('refuses a half day spread over a range, because nobody can say which half', () => {
    const result = createLeaveRequestSchema.safeParse({
      leaveTypeId: '00000000-0000-0000-0000-000000000001',
      fromDate: '2026-07-27',
      toDate: '2026-07-29',
      isHalfDay: true,
      reason: 'Appointment',
    });
    expect(result.success).toBe(false);
  });
});

describe('the staff record', () => {
  const base = {
    employeeCode: 'T-101',
    employmentType: 'FULL_TIME' as const,
    joinedOn: '2024-06-01',
    status: 'ACTIVE' as const,
  };

  it('refuses an exit with no last working day, and a last working day with no exit', () => {
    expect(updateStaffSchema.safeParse({ ...base, status: 'EXITED' }).success).toBe(false);
    expect(updateStaffSchema.safeParse({ ...base, exitedOn: '2026-01-31' }).success).toBe(false);
    expect(updateStaffSchema.safeParse({ ...base, status: 'EXITED', exitedOn: '2026-01-31' }).success).toBe(
      true,
    );
  });

  it('refuses an exit before the joining date', () => {
    expect(updateStaffSchema.safeParse({ ...base, status: 'EXITED', exitedOn: '2020-01-01' }).success).toBe(
      false,
    );
  });
});

describe('the institute’s week', () => {
  it('refuses a week with no working days at all', () => {
    expect(writeHrSettingsSchema.safeParse({ workingDays: [] }).success).toBe(false);
    expect(writeHrSettingsSchema.safeParse({ workingDays: [1, 2, 3, 4, 5] }).success).toBe(true);
  });
});
