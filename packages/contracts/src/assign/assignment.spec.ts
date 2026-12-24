import { describe, it, expect } from 'vitest';
import {
  createAssignmentSchema,
  daysLate,
  finalMarksHundredths,
  latePenaltyPercent,
  submissionBlocker,
} from './assignment.schema';

/**
 * The late-submission rules are the ones a learner will argue about, so they are the ones pinned
 * down here: what counts as a day late, what a penalty does to a mark, and who is allowed to hand
 * in at all.
 */

const DUE = new Date('2026-08-01T23:59:00.000Z');

describe('daysLate', () => {
  it('counts days started, so an hour past the deadline is one day late', () => {
    expect(daysLate(DUE, new Date('2026-08-02T00:30:00.000Z'))).toBe(1);
    expect(daysLate(DUE, new Date('2026-08-03T00:30:00.000Z'))).toBe(2);
  });

  it('is zero on time, and zero when there is no deadline at all', () => {
    expect(daysLate(DUE, new Date('2026-08-01T20:00:00.000Z'))).toBe(0);
    expect(daysLate(DUE, DUE)).toBe(0);
    expect(daysLate(null, new Date('2027-01-01T00:00:00.000Z'))).toBe(0);
  });
});

describe('latePenaltyPercent', () => {
  it('applies only under a penalising policy', () => {
    expect(latePenaltyPercent('PENALISED', 10, 3)).toBe(30);
    expect(latePenaltyPercent('ALLOWED', 10, 3)).toBe(0);
    expect(latePenaltyPercent('BLOCKED', 10, 3)).toBe(0);
  });

  it('never exceeds the whole mark', () => {
    expect(latePenaltyPercent('PENALISED', 25, 8)).toBe(100);
  });
});

describe('finalMarksHundredths', () => {
  it('deducts the penalty from what the marker awarded', () => {
    expect(finalMarksHundredths(800, 25)).toBe(600);
    expect(finalMarksHundredths(800, 0)).toBe(800);
  });

  it('floors at zero rather than producing a negative mark', () => {
    expect(finalMarksHundredths(800, 100)).toBe(0);
  });
});

describe('submissionBlocker', () => {
  const base = {
    status: 'PUBLISHED' as const,
    dueAt: DUE,
    latePolicy: 'BLOCKED' as const,
    now: new Date('2026-08-01T10:00:00.000Z'),
    existing: null,
    allowResubmission: true,
  };

  it('lets an enrolled learner hand in before the deadline', () => {
    expect(submissionBlocker(base)).toBeNull();
  });

  it('closes the door after the deadline only when the policy blocks', () => {
    const late = { ...base, now: new Date('2026-08-05T10:00:00.000Z') };
    expect(submissionBlocker(late)).toBe('The deadline has passed');
    expect(submissionBlocker({ ...late, latePolicy: 'PENALISED' })).toBeNull();
    expect(submissionBlocker({ ...late, latePolicy: 'ALLOWED' })).toBeNull();
  });

  it('refuses a second attempt when the assignment does not allow one', () => {
    const existing = { status: 'SUBMITTED' as const };
    expect(submissionBlocker({ ...base, existing })).toBeNull();
    expect(submissionBlocker({ ...base, existing, allowResubmission: false })).toMatch(/already submitted/);
  });

  it('reopens for a returned submission, whatever the resubmission setting says', () => {
    // The teacher handed it back and asked for more; the setting is not the last word on that.
    expect(
      submissionBlocker({ ...base, existing: { status: 'RETURNED' }, allowResubmission: false }),
    ).toBeNull();
    expect(submissionBlocker({ ...base, existing: { status: 'GRADED' } })).toMatch(/has been graded/);
  });

  it('is closed while the assignment is a draft', () => {
    expect(submissionBlocker({ ...base, status: 'DRAFT' })).toBe('This assignment is not open');
  });
});

describe('createAssignmentSchema', () => {
  const base = { courseId: '11111111-1111-4111-8111-111111111111', title: 'Essay one' };

  it('refuses a blocking or penalising policy with no deadline to enforce', () => {
    const parsed = createAssignmentSchema.safeParse({ ...base, latePolicy: 'PENALISED' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['dueAt']);
  });

  it('accepts an open-ended assignment when late work is simply allowed', () => {
    expect(createAssignmentSchema.safeParse({ ...base, latePolicy: 'ALLOWED' }).success).toBe(true);
  });

  it('defaults to a blocked deadline once one is given', () => {
    const parsed = createAssignmentSchema.parse({ ...base, dueAt: DUE.toISOString() });
    expect(parsed.latePolicy).toBe('BLOCKED');
    expect(parsed.maxMarks).toBe(10);
    expect(parsed.allowResubmission).toBe(true);
  });
});
