import { describe, it, expect } from 'vitest';
import {
  OUTLINE_MAX_LESSONS_PER_UNIT,
  OUTLINE_MAX_MODULES,
  applyOutlineSchema,
  countOutline,
} from './structure.schema';

/**
 * The outline contract is the boundary between generated (or imported) content and the real
 * course structure. These tests pin the two things that boundary exists for: it must accept
 * only shapes the lesson API could actually create, and it must be bounded — an apply runs
 * inside one request-scoped transaction (ADR 0006), so an unbounded outline is a held
 * connection, not just a big write.
 */

const lesson = (title: string) => ({ title, kind: 'TEXT' as const });
const outlineOf = (moduleCount: number, lessonsPerUnit = 1) => ({
  outline: {
    modules: Array.from({ length: moduleCount }, (_, m) => ({
      title: `Module ${m + 1}`,
      units: [
        {
          title: 'Unit',
          lessons: Array.from({ length: lessonsPerUnit }, (_, l) => lesson(`Lesson ${l + 1}`)),
        },
      ],
    })),
  },
});

describe('applyOutlineSchema', () => {
  it('accepts a well-formed outline', () => {
    expect(applyOutlineSchema.safeParse(outlineOf(2)).success).toBe(true);
  });

  it('rejects an empty outline — applying nothing is a mistake, not a no-op', () => {
    expect(applyOutlineSchema.safeParse({ outline: { modules: [] } }).success).toBe(false);
  });

  it('rejects a lesson kind the real lesson API would refuse', () => {
    const bad = {
      outline: {
        modules: [{ title: 'M', units: [{ title: 'U', lessons: [{ title: 'L', kind: 'PODCAST' }] }] }],
      },
    };
    expect(applyOutlineSchema.safeParse(bad).success).toBe(false);
  });

  it('caps modules and lessons so one apply cannot hold the transaction open', () => {
    expect(applyOutlineSchema.safeParse(outlineOf(OUTLINE_MAX_MODULES)).success).toBe(true);
    expect(applyOutlineSchema.safeParse(outlineOf(OUTLINE_MAX_MODULES + 1)).success).toBe(false);
    expect(applyOutlineSchema.safeParse(outlineOf(1, OUTLINE_MAX_LESSONS_PER_UNIT + 1)).success).toBe(false);
  });
});

describe('countOutline', () => {
  it('counts every level, including units that have no lessons yet', () => {
    expect(
      countOutline({
        modules: [
          { title: 'A', units: [{ title: 'A1', lessons: [lesson('x'), lesson('y')] }] },
          {
            title: 'B',
            units: [
              { title: 'B1', lessons: [] },
              { title: 'B2', lessons: [lesson('z')] },
            ],
          },
        ],
      }),
    ).toEqual({ modules: 2, units: 3, lessons: 3 });
  });

  it('counts an empty outline as zero rather than throwing', () => {
    expect(countOutline({ modules: [] })).toEqual({ modules: 0, units: 0, lessons: 0 });
  });
});
