import { describe, it, expect } from 'vitest';
import {
  attendancePercent,
  createLiveSessionSchema,
  expandSeries,
  joinBlocker,
  meetsAttendanceMinimum,
  overlaps,
  sameRoom,
} from './live.schema';

/**
 * Two rules a learner meets directly: when the door opens, and what "attended" means when their
 * attendance is reported back to them.
 */

const STARTS = new Date('2026-08-01T10:00:00.000Z');
const ENDS = new Date('2026-08-01T11:00:00.000Z');

describe('joinBlocker', () => {
  const base = { status: 'SCHEDULED' as const, startsAt: STARTS, endsAt: ENDS };

  it('opens a quarter of an hour early, because nobody joins to the second', () => {
    expect(joinBlocker({ ...base, now: new Date('2026-08-01T09:44:00.000Z') })).toBe(
      'This class has not opened yet',
    );
    expect(joinBlocker({ ...base, now: new Date('2026-08-01T09:46:00.000Z') })).toBeNull();
  });

  it('stays open until the class ends, and not a minute longer', () => {
    expect(joinBlocker({ ...base, now: new Date('2026-08-01T10:59:00.000Z') })).toBeNull();
    expect(joinBlocker({ ...base, now: new Date('2026-08-01T11:01:00.000Z') })).toBe('This class has ended');
  });

  it('never opens a cancelled class, whatever the clock says', () => {
    expect(joinBlocker({ ...base, status: 'CANCELLED', now: STARTS })).toBe('This class was cancelled');
  });
});

describe('attendancePercent', () => {
  it('counts late as attended — the learner was there', () => {
    expect(attendancePercent([{ status: 'PRESENT' }, { status: 'LATE' }, { status: 'ABSENT' }])).toBe(66.7);
  });

  it('takes excused sessions out of the denominator rather than scoring them as absence', () => {
    expect(attendancePercent([{ status: 'PRESENT' }, { status: 'EXCUSED' }])).toBe(100);
  });

  it('has no answer when nothing has been marked', () => {
    expect(attendancePercent([])).toBeNull();
    expect(attendancePercent([{ status: null }])).toBeNull();
    expect(attendancePercent([{ status: 'EXCUSED' }])).toBeNull();
  });
});

describe('createLiveSessionSchema', () => {
  const base = {
    courseId: '11111111-1111-4111-8111-111111111111',
    title: 'Week 1 lecture',
    joinUrl: 'https://meet.example.test/abc',
    startsAt: STARTS.toISOString(),
    endsAt: ENDS.toISOString(),
  };

  it('accepts a class that ends after it starts', () => {
    expect(createLiveSessionSchema.safeParse(base).success).toBe(true);
  });

  it('refuses one that ends before it starts, or at the same instant', () => {
    expect(createLiveSessionSchema.safeParse({ ...base, endsAt: base.startsAt }).success).toBe(false);
    const backwards = createLiveSessionSchema.safeParse({ ...base, endsAt: '2026-08-01T09:00:00.000Z' });
    expect(backwards.success).toBe(false);
    expect(backwards.error?.issues[0]?.path).toEqual(['endsAt']);
  });

  it('requires a real join URL — there is no meeting without one', () => {
    expect(createLiveSessionSchema.safeParse({ ...base, joinUrl: 'not-a-url' }).success).toBe(false);
  });
});

// FR-ATT-2.
describe('meetsAttendanceMinimum', () => {
  it('answers only when there is both a rule and something marked', () => {
    expect(meetsAttendanceMinimum(80, { minPercent: 75 })).toBe(true);
    expect(meetsAttendanceMinimum(70, { minPercent: 75 })).toBe(false);
  });

  it('says “not yet known” rather than “failing” for an unmarked learner', () => {
    // The gate that reads this must let them sit: an unkept register is the institute's failure.
    expect(meetsAttendanceMinimum(null, { minPercent: 75 })).toBeNull();
    expect(meetsAttendanceMinimum(20, null)).toBeNull();
  });
});

// FR-LIV-2.
describe('expandSeries', () => {
  // A Tuesday.
  const startsAt = new Date('2026-08-04T10:00:00.000Z');
  const endsAt = new Date('2026-08-04T11:00:00.000Z');

  it('is a single class with no recurrence', () => {
    expect(expandSeries(startsAt, endsAt, undefined)).toEqual([{ startsAt, endsAt }]);
  });

  it('repeats weekly on the same weekday, keeping the time of day and the duration', () => {
    const series = expandSeries(startsAt, endsAt, { frequency: 'WEEKLY', daysOfWeek: [], count: 3 });

    expect(series).toHaveLength(3);
    expect(series[1]?.startsAt.toISOString()).toBe('2026-08-11T10:00:00.000Z');
    expect(series[2]?.startsAt.toISOString()).toBe('2026-08-18T10:00:00.000Z');
    // Every occurrence is still an hour long.
    expect(series.every((one) => one.endsAt.getTime() - one.startsAt.getTime() === 3_600_000)).toBe(true);
  });

  it('repeats daily', () => {
    const series = expandSeries(startsAt, endsAt, { frequency: 'DAILY', daysOfWeek: [], count: 3 });
    expect(series.map((one) => one.startsAt.toISOString().slice(0, 10))).toEqual([
      '2026-08-04',
      '2026-08-05',
      '2026-08-06',
    ]);
  });

  it('takes the chosen weekdays, so “Mon/Wed/Fri × 6” is two weeks and not six', () => {
    // 1 = Monday, 3 = Wednesday, 5 = Friday. The first class is a Tuesday and is kept anyway:
    // refusing to schedule the class somebody just typed would be pedantry.
    const series = expandSeries(startsAt, endsAt, { frequency: 'WEEKLY', daysOfWeek: [1, 3, 5], count: 4 });

    expect(series).toHaveLength(4);
    expect(series[0]?.startsAt.toISOString().slice(0, 10)).toBe('2026-08-04');
    expect(series.slice(1).map((one) => one.startsAt.getUTCDay())).toEqual([3, 5, 1]);
  });

  it('gives up rather than spinning when no weekday can ever match', () => {
    // An impossible ask cannot hang the request; it returns what it could find.
    const series = expandSeries(startsAt, endsAt, { frequency: 'WEEKLY', daysOfWeek: [], count: 60 });
    expect(series).toHaveLength(60);
  });
});

describe('overlaps', () => {
  const at = (from: string, to: string) => ({ startsAt: new Date(from), endsAt: new Date(to) });

  it('is true when the windows share any time at all', () => {
    expect(
      overlaps(at('2026-08-04T10:00Z', '2026-08-04T11:00Z'), at('2026-08-04T10:30Z', '2026-08-04T11:30Z')),
    ).toBe(true);
  });

  it('is false for back-to-back classes — 10–11 and 11–12 are not a clash', () => {
    expect(
      overlaps(at('2026-08-04T10:00Z', '2026-08-04T11:00Z'), at('2026-08-04T11:00Z', '2026-08-04T12:00Z')),
    ).toBe(false);
  });
});

describe('sameRoom', () => {
  it('matches on how the label reads, since there is no room registry', () => {
    expect(sameRoom(' Lab 2 ', 'lab 2')).toBe(true);
    expect(sameRoom('Lab 2', 'Lab 3')).toBe(false);
  });

  it('never matches when either class has no room — “nowhere” is not a place two classes share', () => {
    expect(sameRoom(null, 'Lab 2')).toBe(false);
    expect(sameRoom(null, null)).toBe(false);
  });
});
