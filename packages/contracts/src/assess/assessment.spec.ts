import { describe, it, expect } from 'vitest';
import {
  createAssessmentSchema,
  publishBlockers,
  PUBLISHED_EDITABLE_FIELDS,
  sectionDeadlines,
  updateAssessmentSchema,
} from './assessment.schema';

/**
 * Two things in this contract are load-bearing: an availability window that can never open, and
 * the publish preconditions — which the editor states as the reason a button is disabled and the
 * API refuses with. If they disagree, an author is told a paper is publishable and then told it
 * is not.
 */

const base = { courseId: '11111111-1111-4111-8111-111111111111', title: 'Unit test 1' };

describe('availability window', () => {
  it('accepts a window that opens before it closes', () => {
    const parsed = createAssessmentSchema.safeParse({
      ...base,
      opensAt: '2026-08-01T09:00:00.000Z',
      closesAt: '2026-08-01T11:00:00.000Z',
    });
    expect(parsed.success).toBe(true);
  });

  it('refuses a window that closes before it opens', () => {
    const parsed = createAssessmentSchema.safeParse({
      ...base,
      opensAt: '2026-08-01T11:00:00.000Z',
      closesAt: '2026-08-01T09:00:00.000Z',
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['closesAt']);
  });

  it('refuses a window that closes at the instant it opens', () => {
    const at = '2026-08-01T09:00:00.000Z';
    expect(createAssessmentSchema.safeParse({ ...base, opensAt: at, closesAt: at }).success).toBe(false);
  });

  it('leaves an open-ended window alone — one end is not a contradiction', () => {
    expect(createAssessmentSchema.safeParse({ ...base, closesAt: '2026-08-01T09:00:00.000Z' }).success).toBe(
      true,
    );
    expect(updateAssessmentSchema.safeParse({ opensAt: null }).success).toBe(true);
  });
});

describe('rules', () => {
  it('defaults to a single graded attempt scored on the best try', () => {
    const parsed = createAssessmentSchema.parse(base);
    expect(parsed.type).toBe('GRADED');
    expect(parsed.scoringPolicy).toBe('BEST');
    expect(parsed.negativeMarking).toBe(false);
    expect(parsed.navigationLocked).toBe(false);
  });

  it('refuses a time limit longer than a day or shorter than a minute', () => {
    expect(createAssessmentSchema.safeParse({ ...base, timeLimitMinutes: 1441 }).success).toBe(false);
    expect(createAssessmentSchema.safeParse({ ...base, timeLimitMinutes: 0 }).success).toBe(false);
    expect(createAssessmentSchema.safeParse({ ...base, timeLimitMinutes: 90 }).success).toBe(true);
  });

  it('treats null as "no limit" for time and attempts rather than as zero', () => {
    const parsed = createAssessmentSchema.parse({ ...base, timeLimitMinutes: null, attemptsAllowed: null });
    expect(parsed.timeLimitMinutes).toBeNull();
    expect(parsed.attemptsAllowed).toBeNull();
    expect(createAssessmentSchema.safeParse({ ...base, attemptsAllowed: 0 }).success).toBe(false);
  });

  it('keeps a passing score a percentage', () => {
    expect(createAssessmentSchema.safeParse({ ...base, passPercent: 101 }).success).toBe(false);
    expect(createAssessmentSchema.safeParse({ ...base, passPercent: 40 }).success).toBe(true);
  });
});

describe('publishBlockers', () => {
  it('is empty for a draft with a question', () => {
    expect(publishBlockers({ status: 'DRAFT', sections: [{ questions: [{}] }] })).toEqual([]);
  });

  it('names the empty paper, not just "invalid"', () => {
    expect(publishBlockers({ status: 'DRAFT', sections: [] })).toEqual(['Add at least one section']);
    expect(publishBlockers({ status: 'DRAFT', sections: [{ questions: [] }] })).toEqual([
      'Add at least one question',
    ]);
  });

  it('accepts a paper where only one of several sections carries questions', () => {
    expect(publishBlockers({ status: 'DRAFT', sections: [{ questions: [] }, { questions: [{}] }] })).toEqual(
      [],
    );
  });

  it('refuses to publish anything that is not a draft', () => {
    expect(publishBlockers({ status: 'PUBLISHED', sections: [{ questions: [{}] }] })).toContain(
      'Only a draft assessment can be published',
    );
  });
});

describe('the access code (FR-ASM-7)', () => {
  it('accepts a code and a null that means "no code"', () => {
    expect(createAssessmentSchema.safeParse({ ...base, accessCode: 'HALL-42' }).success).toBe(true);
    expect(updateAssessmentSchema.safeParse({ accessCode: null }).success).toBe(true);
  });

  it('refuses a code short enough to guess', () => {
    expect(createAssessmentSchema.safeParse({ ...base, accessCode: 'ab' }).success).toBe(false);
  });

  it('is editable on a published paper, alongside the closing time', () => {
    // A paper is often published days ahead and the code decided on the morning; a code that
    // could not be rotated after a leak would be worth less than none.
    expect([...PUBLISHED_EDITABLE_FIELDS]).toEqual(['closesAt', 'accessCode']);
  });
});

describe('per-section deadlines (FR-ASM-6)', () => {
  const start = new Date('2026-08-01T10:00:00.000Z');

  it('accumulates each section’s minutes from the start of the sitting', () => {
    const deadlines = sectionDeadlines(start, [
      { position: 0, timeLimitMinutes: 10 },
      { position: 1, timeLimitMinutes: 20 },
    ]);

    expect(deadlines.get(0)?.toISOString()).toBe('2026-08-01T10:10:00.000Z');
    expect(deadlines.get(1)?.toISOString()).toBe('2026-08-01T10:30:00.000Z');
  });

  it('leaves an untimed section open without delaying the ones after it', () => {
    const deadlines = sectionDeadlines(start, [
      { position: 0, timeLimitMinutes: null },
      { position: 1, timeLimitMinutes: 15 },
    ]);

    expect(deadlines.get(0)).toBeNull();
    expect(deadlines.get(1)?.toISOString()).toBe('2026-08-01T10:15:00.000Z');
  });

  it('reads sections in paper order however they arrive', () => {
    const deadlines = sectionDeadlines(start, [
      { position: 1, timeLimitMinutes: 20 },
      { position: 0, timeLimitMinutes: 10 },
    ]);

    expect(deadlines.get(0)?.toISOString()).toBe('2026-08-01T10:10:00.000Z');
    expect(deadlines.get(1)?.toISOString()).toBe('2026-08-01T10:30:00.000Z');
  });

  it('gives an untimed paper no section deadlines at all', () => {
    const deadlines = sectionDeadlines(start, [{ position: 0, timeLimitMinutes: null }]);
    expect([...deadlines.values()]).toEqual([null]);
  });
});
