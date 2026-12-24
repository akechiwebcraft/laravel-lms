import { describe, it, expect } from 'vitest';
import {
  candidatePercent,
  eligibility,
  furthestStage,
  panelAggregate,
  placementFunnel,
  scorecardScore,
  writeDriveSchema,
  writeInterviewSchema,
} from './placement.schema';

const COURSE_A = '11111111-1111-4111-8111-111111111111';
const COURSE_B = '22222222-2222-4222-8222-222222222222';

describe('a panellist’s score', () => {
  it('is the weighted mean of the lines, never a number somebody typed', () => {
    // Coding counts three times; communication once. (3×5 + 1×1) / 4 = 4.
    expect(
      scorecardScore([
        { weight: 3, score: 5 },
        { weight: 1, score: 1 },
      ]),
    ).toBe(4);
  });

  it('is null with no lines — a card with nothing on it is not a zero', () => {
    expect(scorecardScore([])).toBeNull();
  });
});

describe('the panel’s verdict', () => {
  const ratings = [{ weight: 1, score: 4 }];

  it('averages the panellists rather than taking a majority', () => {
    // Three mild yeses and one strong no is a panel that is not agreed. A 3–1 vote would hide that.
    const aggregate = panelAggregate(
      [
        { recommendation: 'YES', ratings },
        { recommendation: 'YES', ratings },
        { recommendation: 'YES', ratings },
        { recommendation: 'STRONG_NO', ratings },
      ],
      4,
    );
    expect(aggregate.recommendation).toBe('NO');
    expect(aggregate.submitted).toBe(4);
  });

  it('says how many of the panel have filed, so a half-heard panel is visible', () => {
    const aggregate = panelAggregate([{ recommendation: 'STRONG_YES', ratings }], 4);
    expect(aggregate).toMatchObject({ submitted: 1, expected: 4 });
  });

  it('has no verdict at all before anybody files', () => {
    expect(panelAggregate([], 3)).toMatchObject({ score: null, recommendation: null, submitted: 0 });
  });
});

describe('eligibility', () => {
  const open = { minPercent: null, eligibleCourseIds: [], status: 'OPEN' as const, closesAt: null };

  it('treats an unset bar as no bar', () => {
    expect(eligibility(open, { courseIds: [], percent: null }).eligible).toBe(true);
  });

  it('refuses a candidate on the wrong course, and admits one on any listed course', () => {
    const job = { ...open, eligibleCourseIds: [COURSE_A] };
    expect(eligibility(job, { courseIds: [COURSE_B], percent: null }).reason).toBe('COURSE');
    expect(eligibility(job, { courseIds: [COURSE_B, COURSE_A], percent: null }).eligible).toBe(true);
  });

  it('distinguishes "not marked yet" from "did not make the mark"', () => {
    const job = { ...open, minPercent: 60 };
    // Both are refusals, but only one of them is the candidate's fault, and the screen says which.
    expect(eligibility(job, { courseIds: [], percent: null }).reason).toBe('UNMARKED');
    expect(eligibility(job, { courseIds: [], percent: 55 }).reason).toBe('MARKS');
    expect(eligibility(job, { courseIds: [], percent: 60 }).eligible).toBe(true);
  });

  it('refuses a draft, a closed post and one past its date', () => {
    expect(eligibility({ ...open, status: 'DRAFT' }, { courseIds: [], percent: null }).reason).toBe('CLOSED');
    expect(
      eligibility(
        { ...open, closesAt: '2026-01-01T00:00:00.000Z' },
        { courseIds: [], percent: null },
        new Date('2026-07-27T00:00:00.000Z'),
      ).reason,
    ).toBe('CLOSED');
  });
});

describe('candidatePercent', () => {
  it('pools the marks rather than averaging the percentages', () => {
    // 180/200 and 4/10. The mean of the percentages is 65; the truth is 92.
    expect(
      candidatePercent([
        { total: 180, outOf: 200, percent: 90 },
        { total: 4, outOf: 10, percent: 40 },
      ]),
    ).toBe(87.6);
  });

  it('ignores a course with nothing marked rather than scoring it zero', () => {
    expect(
      candidatePercent([
        { total: 45, outOf: 50, percent: 90 },
        { total: 0, outOf: 0, percent: null },
      ]),
    ).toBe(90);
  });

  it('has no percentage at all when nothing is marked', () => {
    // Null, which `eligibility` reports as UNMARKED — a different answer from "fell short".
    expect(candidatePercent([{ total: 0, outOf: 0, percent: null }])).toBeNull();
    expect(candidatePercent([])).toBeNull();
  });
});

describe('the funnel', () => {
  it('is cumulative, so reaching the offer stage counts at every stage before it', () => {
    const funnel = placementFunnel([
      { stage: 'APPLIED', furthest: 'APPLIED' },
      { stage: 'OFFERED', furthest: 'OFFERED' },
      { stage: 'JOINED', furthest: 'JOINED' },
    ]);
    expect(Object.fromEntries(funnel.stages.map((s) => [s.stage, s.reached]))).toEqual({
      APPLIED: 3,
      SHORTLISTED: 2,
      INTERVIEWED: 2,
      OFFERED: 2,
      JOINED: 1,
    });
  });

  it('keeps a rejected candidate at the stage they reached', () => {
    // Otherwise the chart shrinks when somebody is rejected late, which reads as though the
    // earlier stage never happened — and the placement cell knows it did, it was in the room.
    const funnel = placementFunnel([{ stage: 'REJECTED', furthest: 'INTERVIEWED' }]);
    expect(funnel.stages.find((s) => s.stage === 'INTERVIEWED')?.reached).toBe(1);
    expect(funnel.rejected).toBe(1);
  });

  it('reports a rate over nobody as null rather than as zero per cent', () => {
    expect(placementFunnel([]).placementRate).toBeNull();
    expect(placementFunnel([{ stage: 'JOINED', furthest: 'JOINED' }]).placementRate).toBe(100);
  });
});

describe('the high-water mark', () => {
  it('rises with progress and never falls', () => {
    expect(furthestStage('APPLIED', 'SHORTLISTED')).toBe('SHORTLISTED');
    expect(furthestStage('OFFERED', 'SHORTLISTED')).toBe('OFFERED');
  });

  it('is untouched by a rejection or a withdrawal', () => {
    expect(furthestStage('INTERVIEWED', 'REJECTED')).toBe('INTERVIEWED');
    expect(furthestStage('OFFERED', 'WITHDRAWN')).toBe('OFFERED');
  });
});

describe('scheduling rules', () => {
  it('refuses an interview with nobody on the panel', () => {
    const base = {
      candidateId: COURSE_A,
      scheduledAt: '2026-08-01T09:00:00.000Z',
      panelistIds: [],
    };
    expect(writeInterviewSchema.safeParse(base).success).toBe(false);
    expect(writeInterviewSchema.safeParse({ ...base, panelistIds: [COURSE_B] }).success).toBe(true);
  });

  it('refuses a drive that ends before it starts', () => {
    const result = writeDriveSchema.safeParse({
      name: 'Autumn drive',
      startsAt: '2026-09-01T09:00:00.000Z',
      endsAt: '2026-08-01T09:00:00.000Z',
    });
    expect(result.success).toBe(false);
  });
});
