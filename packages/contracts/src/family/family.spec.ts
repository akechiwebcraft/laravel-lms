import { describe, it, expect } from 'vitest';
import { linkGuardianSchema, overallProgressPercent } from './family.schema';

describe('overallProgressPercent', () => {
  it('pools lessons rather than averaging courses, so a long course weighs more', () => {
    // Averaging the two course percentages would give 50%. Pooling gives the truth: 4 of 44.
    expect(
      overallProgressPercent([
        { completedLessons: 0, totalLessons: 40 },
        { completedLessons: 4, totalLessons: 4 },
      ]),
    ).toBe(9.1);
  });

  it('has no answer when nothing is enrolled — 0% would read as failure', () => {
    expect(overallProgressPercent([])).toBeNull();
    expect(overallProgressPercent([{ completedLessons: 0, totalLessons: 0 }])).toBeNull();
  });

  it('reports a finished child as finished', () => {
    expect(overallProgressPercent([{ completedLessons: 10, totalLessons: 10 }])).toBe(100);
  });
});

describe('linkGuardianSchema', () => {
  const guardianUserId = '11111111-1111-4111-8111-111111111111';

  it('takes a relationship or none at all', () => {
    expect(linkGuardianSchema.safeParse({ guardianUserId }).success).toBe(true);
    expect(linkGuardianSchema.safeParse({ guardianUserId, relationship: 'Mother' }).success).toBe(true);
    expect(linkGuardianSchema.safeParse({ guardianUserId, relationship: null }).success).toBe(true);
  });

  it('refuses a one-character relationship and a missing guardian', () => {
    expect(linkGuardianSchema.safeParse({ guardianUserId, relationship: 'M' }).success).toBe(false);
    expect(linkGuardianSchema.safeParse({ relationship: 'Mother' }).success).toBe(false);
  });
});
