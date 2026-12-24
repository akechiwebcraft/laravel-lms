import { describe, expect, it } from 'vitest';
import { completionPercent, courseProgressAnalyticsSchema } from './analytics.schema';

describe('completionPercent', () => {
  it('rounds to a whole percentage', () => {
    expect(completionPercent(1, 3)).toBe(33);
    expect(completionPercent(2, 3)).toBe(67);
    expect(completionPercent(1, 2)).toBe(50);
  });

  it('is 0 when there is nothing to divide (no enrolments / empty course)', () => {
    expect(completionPercent(0, 0)).toBe(0);
    expect(completionPercent(5, 0)).toBe(0);
  });

  it('is 100 when everyone is done', () => {
    expect(completionPercent(4, 4)).toBe(100);
  });
});

describe('courseProgressAnalyticsSchema', () => {
  it('accepts a well-formed analytics payload', () => {
    const parsed = courseProgressAnalyticsSchema.parse({
      courseId: '00000000-0000-0000-0000-0000000000c1',
      courseTitle: 'Algebra',
      totalEnrolled: 3,
      completedCount: 1,
      lessonCount: 1,
      lessons: [
        {
          lessonId: '00000000-0000-0000-0000-0000000000a1',
          title: 'Intro',
          moduleTitle: 'M1',
          unitTitle: 'U1',
          completedCount: 2,
        },
      ],
    });
    expect(parsed.lessons[0]?.completedCount).toBe(2);
  });

  it('rejects a non-integer count', () => {
    expect(() =>
      courseProgressAnalyticsSchema.parse({
        courseId: '00000000-0000-0000-0000-0000000000c1',
        courseTitle: 'Algebra',
        totalEnrolled: 1.5,
        completedCount: 0,
        lessonCount: 0,
        lessons: [],
      }),
    ).toThrow();
  });
});
