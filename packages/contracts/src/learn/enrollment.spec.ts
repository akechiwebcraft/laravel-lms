import { describe, expect, it } from 'vitest';
import {
  accessExpiresAt,
  daysRemaining,
  isAccessExpired,
  BULK_ENROLL_MAX,
  bulkEnrollSchema,
  enrollmentSchema,
  isEmailLike,
  myEnrollmentSchema,
  parseEmailList,
} from './enrollment.schema';

/**
 * Bulk-enrol contract (E8.4): the request shape and the pure helpers the paste form relies on
 * to turn a messy textarea into a clean, deduped list of addresses worth sending.
 */
describe('parseEmailList', () => {
  it('splits on commas, semicolons, spaces and newlines', () => {
    expect(parseEmailList('a@x.com, b@x.com; c@x.com\nd@x.com e@x.com')).toEqual([
      'a@x.com',
      'b@x.com',
      'c@x.com',
      'd@x.com',
      'e@x.com',
    ]);
  });

  it('lower-cases and dedupes case-insensitively, keeping first-seen order', () => {
    expect(parseEmailList('B@x.com\na@x.com\nA@X.com\nb@x.com')).toEqual(['b@x.com', 'a@x.com']);
  });

  it('drops empty tokens but keeps malformed ones for the caller to filter', () => {
    expect(parseEmailList('  , ; \n notanemail  , good@x.com')).toEqual(['notanemail', 'good@x.com']);
  });
});

describe('isEmailLike', () => {
  it('accepts a real address and rejects a bare word', () => {
    expect(isEmailLike('good@x.com')).toBe(true);
    expect(isEmailLike('notanemail')).toBe(false);
    expect(isEmailLike(' spaced@x.com ')).toBe(true);
  });
});

describe('bulkEnrollSchema', () => {
  it('accepts a list of valid emails', () => {
    expect(bulkEnrollSchema.parse({ emails: ['a@x.com', 'b@x.com'] }).emails).toHaveLength(2);
  });

  it('rejects an empty list and a list that is too long', () => {
    expect(bulkEnrollSchema.safeParse({ emails: [] }).success).toBe(false);
    const tooMany = Array.from({ length: BULK_ENROLL_MAX + 1 }, (_, i) => `u${i}@x.com`);
    expect(bulkEnrollSchema.safeParse({ emails: tooMany }).success).toBe(false);
  });

  it('rejects a list containing a malformed address', () => {
    expect(bulkEnrollSchema.safeParse({ emails: ['a@x.com', 'nope'] }).success).toBe(false);
  });
});

describe('completion field (E8)', () => {
  const roster = {
    id: '11111111-1111-1111-1111-111111111111',
    courseId: '22222222-2222-2222-2222-222222222222',
    userId: '33333333-3333-3333-3333-333333333333',
    learnerName: 'Sana',
    learnerEmail: 'sana@x.com',
    status: 'ACTIVE' as const,
    enrolledAt: '2026-07-24T00:00:00.000Z',
    expiresAt: null,
    accessExpired: false,
  };

  it('roster row carries completedAt (null while active, a timestamp when completed)', () => {
    expect(enrollmentSchema.safeParse({ ...roster, completedAt: null }).success).toBe(true);
    expect(
      enrollmentSchema.safeParse({ ...roster, status: 'COMPLETED', completedAt: '2026-07-25T00:00:00.000Z' })
        .success,
    ).toBe(true);
    // completedAt is required (present-but-null), so an old shape without it is rejected.
    expect(enrollmentSchema.safeParse(roster).success).toBe(false);
  });

  it('my-courses row carries completedAt too', () => {
    const mine = {
      id: '11111111-1111-1111-1111-111111111111',
      courseId: '22222222-2222-2222-2222-222222222222',
      title: 'Algebra',
      slug: 'algebra',
      summary: null,
      level: 'BEGINNER' as const,
      courseStatus: 'PUBLISHED' as const,
      status: 'COMPLETED' as const,
      enrolledAt: '2026-07-24T00:00:00.000Z',
      completedAt: '2026-07-25T00:00:00.000Z',
      expiresAt: '2026-10-22T00:00:00.000Z',
      accessExpired: true,
      daysRemaining: 0,
    };
    expect(myEnrollmentSchema.safeParse(mine).success).toBe(true);
  });
});

describe('access validity helpers', () => {
  const FROM = new Date('2026-12-01T00:00:00.000Z');

  it('accessExpiresAt: no limit when days is null or undefined', () => {
    expect(accessExpiresAt(null, FROM)).toBeNull();
    expect(accessExpiresAt(undefined, FROM)).toBeNull();
  });

  it('accessExpiresAt: adds whole days to the enrolment instant', () => {
    expect(accessExpiresAt(30, FROM)?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
  });

  it('isAccessExpired: never for a null expiry', () => {
    expect(isAccessExpired(null, FROM)).toBe(false);
  });

  it('isAccessExpired: expired at the instant itself, not a millisecond later', () => {
    expect(isAccessExpired('2026-12-01T00:00:00.000Z', FROM)).toBe(true);
    expect(isAccessExpired(new Date(FROM.getTime() + 1), FROM)).toBe(false);
    expect(isAccessExpired(new Date(FROM.getTime() - 1), FROM)).toBe(true);
  });
});

describe('daysRemaining', () => {
  const NOW = new Date('2026-12-01T10:00:00.000Z');
  const at = (ms: number) => new Date(NOW.getTime() + ms);
  const DAY = 24 * 60 * 60 * 1000;

  it('is null when access has no limit', () => {
    expect(daysRemaining(null, NOW)).toBeNull();
  });

  it('counts whole days, rounding up', () => {
    expect(daysRemaining(at(30 * DAY), NOW)).toBe(30);
    expect(daysRemaining(at(3.2 * DAY), NOW)).toBe(4);
  });

  it('reads 1 in the final hours, never 0 while access is still open', () => {
    expect(daysRemaining(at(60 * 60 * 1000), NOW)).toBe(1);
    expect(daysRemaining(at(1), NOW)).toBe(1);
  });

  it('is 0 once access has ended', () => {
    expect(daysRemaining(at(0), NOW)).toBe(0);
    expect(daysRemaining(at(-5 * DAY), NOW)).toBe(0);
  });
});
