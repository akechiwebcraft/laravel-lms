import { describe, it, expect } from 'vitest';
import { bandFor, gradePointAverage, lineTotal, weightedTotal } from './gradebook.schema';

/**
 * One rule, and it is the one that decides whether a gradebook tells the truth early in a course:
 * unmarked work is not a zero.
 */
describe('lineTotal', () => {
  const items = [{ maxMarks: 10 }, { maxMarks: 20 }, { maxMarks: 5 }];

  it('counts only what has been marked, in both halves of the fraction', () => {
    const cells = [{ finalMarks: 8 }, { finalMarks: 16 }, { finalMarks: null }];
    // 24 of the 30 that have been marked — not 24 of 35, which would report a learner as behind
    // for work nobody has looked at yet.
    expect(lineTotal(cells, items)).toEqual({ total: 24, outOf: 30, percent: 80 });
  });

  it('has no percentage before anything is marked', () => {
    expect(lineTotal([{ finalMarks: null }], items)).toEqual({ total: 0, outOf: 0, percent: null });
  });

  it('counts a zero as marked, because it is', () => {
    expect(lineTotal([{ finalMarks: 0 }], items)).toEqual({ total: 0, outOf: 10, percent: 0 });
  });

  it('keeps quarter marks intact', () => {
    expect(lineTotal([{ finalMarks: 8.25 }], items)).toMatchObject({ total: 8.25, percent: 82.5 });
  });
});

/**
 * Weighted categories (FR-GRD-1). Every case here is a way the arithmetic could quietly report a
 * number the learner would be right to dispute.
 */
describe('weightedTotal', () => {
  const category = (over: Partial<Parameters<typeof weightedTotal>[0][number]> = {}) => ({
    categoryId: '11111111-1111-4111-8111-111111111111',
    name: 'Coursework',
    weightPercent: 50,
    dropLowest: 0,
    scores: [] as { earned: number; outOf: number }[],
    ...over,
  });

  it('weights each category by its own proportion, not by its raw marks', () => {
    const result = weightedTotal([
      category({ name: 'Coursework', weightPercent: 40, scores: [{ earned: 8, outOf: 10 }] }),
      category({
        categoryId: '22222222-2222-4222-8222-222222222222',
        name: 'Exam',
        weightPercent: 60,
        scores: [{ earned: 50, outOf: 100 }],
      }),
    ]);

    // 80% at 40 + 50% at 60 = 62%. The exam's larger raw total does not make it count more than
    // its weight says.
    expect(result.weightedPercent).toBe(62);
  });

  it('renormalises round a category nobody has been marked in yet', () => {
    const result = weightedTotal([
      category({ name: 'Coursework', weightPercent: 40, scores: [{ earned: 8, outOf: 10 }] }),
      category({
        categoryId: '22222222-2222-4222-8222-222222222222',
        name: 'Exam',
        weightPercent: 60,
        scores: [],
      }),
    ]);

    // 80%, not 32%: a learner in October has earned 80% of what has been marked, and telling them
    // they are on 32 because the final has not happened is simply false.
    expect(result.weightedPercent).toBe(80);
    expect(result.categories[0]?.effectiveWeight).toBe(100);
    expect(result.categories[1]?.percent).toBeNull();
  });

  it('drops the lowest by proportion, not by raw marks', () => {
    const result = weightedTotal([
      category({
        weightPercent: 100,
        dropLowest: 1,
        // 40/100 is the weaker piece even though it is worth more raw marks than 4/5.
        scores: [
          { earned: 40, outOf: 100 },
          { earned: 4, outOf: 5 },
        ],
      }),
    ]);

    expect(result.weightedPercent).toBe(80);
    expect(result.categories[0]?.dropped).toBe(1);
  });

  it('never drops the last item — a category with nothing left means nothing', () => {
    const result = weightedTotal([
      category({ weightPercent: 100, dropLowest: 3, scores: [{ earned: 3, outOf: 10 }] }),
    ]);

    expect(result.categories[0]?.dropped).toBe(0);
    expect(result.weightedPercent).toBe(30);
  });

  it('has no weighted mark at all when nothing anywhere is marked', () => {
    const result = weightedTotal([category({ weightPercent: 100, scores: [] })]);
    expect(result.weightedPercent).toBeNull();
  });
});

// FR-GRD-1 — letter and GPA scales.
describe('bandFor', () => {
  const bands = [
    { label: 'A', minPercent: 80, gradePoints: 400, isPass: true },
    { label: 'B', minPercent: 60, gradePoints: 300, isPass: true },
    { label: 'F', minPercent: 0, gradePoints: 0, isPass: false },
  ];

  it('takes the highest band the result reaches, and reports points in whole units', () => {
    expect(bandFor(85, bands)).toEqual({ label: 'A', gradePoints: 4, isPass: true });
    expect(bandFor(80, bands)).toEqual({ label: 'A', gradePoints: 4, isPass: true });
    expect(bandFor(79.9, bands)).toEqual({ label: 'B', gradePoints: 3, isPass: true });
  });

  it('reports a fail as a fail — the band says so, the function does not decide it', () => {
    expect(bandFor(12, bands)?.isPass).toBe(false);
  });

  it('gives an unmarked learner no grade at all, rather than the bottom band', () => {
    // The single most damaging thing a scale can do is print an F against an empty row.
    expect(bandFor(null, bands)).toBeNull();
  });

  it('carries no points on a letters-only scale', () => {
    expect(bandFor(90, [{ label: 'Pass', minPercent: 0, gradePoints: null, isPass: true }])).toEqual({
      label: 'Pass',
      gradePoints: null,
      isPass: true,
    });
  });

  it('has nothing to say without a scale', () => {
    expect(bandFor(90, [])).toBeNull();
  });
});

describe('gradePointAverage', () => {
  it('averages the courses that produced points and leaves the rest out', () => {
    expect(
      gradePointAverage([
        { label: 'A', gradePoints: 4, isPass: true },
        { label: 'B', gradePoints: 3, isPass: true },
        // A letters-only course and an unmarked one contribute nothing rather than a zero.
        { label: 'Pass', gradePoints: null, isPass: true },
        null,
      ]),
    ).toBe(3.5);
  });

  it('is null when no course has a points scale', () => {
    expect(gradePointAverage([null, { label: 'Pass', gradePoints: null, isPass: true }])).toBeNull();
  });
});
