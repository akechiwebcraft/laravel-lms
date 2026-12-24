import { z } from 'zod';

/**
 * The gradebook (E16) — one grid per course, drawn from the marks that already exist.
 *
 * **It is a read model, not a second record of the marks.** A column is an assessment or an
 * assignment; a cell is what that learner earned there, taken from the released attempt or the
 * graded submission. Copying marks into gradebook rows would create a second source of truth that
 * goes stale the first time a marker changes their mind — the failure mode every "sync the
 * gradebook" button in this market exists to paper over.
 *
 * **There is no separate gradebook release.** Assessment results are released by
 * `assess.result.release` and assignment marks are visible once marked; a third gate would let an
 * institute publish a result and hide it again in the same product. What *is* stored here is the
 * one thing that has no other home: an **override**, where a teacher records a different mark for
 * a stated reason, over the top of what the machinery produced.
 */

export const gradeItemKindSchema = z.enum(['ASSESSMENT', 'ASSIGNMENT']);
export type GradeItemKind = z.infer<typeof gradeItemKindSchema>;

export const gradeItemSchema = z.object({
  kind: gradeItemKindSchema,
  id: z.string().uuid(),
  title: z.string(),
  maxMarks: z.number(),
  /** Null when nothing is due — an assessment window that never closes, an open assignment. */
  dueAt: z.string().datetime().nullable(),
});

export const gradeCellSchema = z.object({
  itemKind: gradeItemKindSchema,
  itemId: z.string().uuid(),
  /** What the marking produced. Null means nothing is countable yet (unsat, unmarked, unreleased). */
  marks: z.number().nullable(),
  /** What a teacher recorded instead, if they did. */
  overrideMarks: z.number().nullable(),
  /** The number that counts: the override if there is one, else the mark. */
  finalMarks: z.number().nullable(),
  overrideReason: z.string().nullable(),
  /** Why there is no mark, in a learner-readable phrase. Null when there is one. */
  pending: z.string().nullable(),
});

// ---- weighted categories (FR-GRD-1) ----

export const MAX_GRADE_CATEGORIES = 20;

export const gradeCategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  weightPercent: z.number().int(),
  dropLowest: z.number().int(),
  position: z.number().int(),
  /** The columns in this category. */
  items: z.array(z.object({ itemKind: gradeItemKindSchema, itemId: z.string().uuid() })),
});

/**
 * The whole scheme, replaced in one write — half-applied categories would leave a course weighted
 * to something other than 100%, which is a wrong final mark rather than a partial one. An empty
 * array removes weighting and the course goes back to a plain sum.
 */
export const setGradeSchemeSchema = z.object({
  categories: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        weightPercent: z.number().int().min(0).max(100),
        dropLowest: z.number().int().min(0).max(20).default(0),
        items: z
          .array(z.object({ itemKind: gradeItemKindSchema, itemId: z.string().uuid() }))
          .max(200)
          .default([]),
      }),
    )
    .max(MAX_GRADE_CATEGORIES),
});

/** One category's contribution to a learner's final mark. */
export const categoryResultSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string(),
  weightPercent: z.number().int(),
  /** Null when the learner has nothing marked in this category yet. */
  percent: z.number().nullable(),
  /** How many of their items were dropped by `dropLowest`. */
  dropped: z.number().int(),
  /** The weight this category actually carried, after renormalising round empty categories. */
  effectiveWeight: z.number(),
});

// ---- letter / GPA scales (FR-GRD-1) ----

export const MAX_GRADE_BANDS = 20;

export const gradeBandSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
  minPercent: z.number().int(),
  /** Grade points in hundredths (4.00 → 400). Null on a letters-only scale. */
  gradePoints: z.number().int().nullable(),
  isPass: z.boolean(),
});

export const gradeScaleSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  isDefault: z.boolean(),
  /** Highest band first, as a marks table is printed. */
  bands: z.array(gradeBandSchema),
  /** How many courses report against this scale — what makes deleting it a considered act. */
  courseCount: z.number().int(),
});

export const gradeScaleListSchema = z.object({ items: z.array(gradeScaleSchema) });

/**
 * Writing a scale replaces its bands wholesale, for the reason the weighting scheme is replaced
 * wholesale: a half-applied scale has a hole in it, and a hole in a scale is a learner with no
 * grade rather than a partly-configured one.
 */
export const writeGradeScaleSchema = z.object({
  name: z.string().min(1).max(120),
  isDefault: z.boolean().default(false),
  bands: z
    .array(
      z.object({
        label: z.string().min(1).max(40),
        minPercent: z.number().int().min(0).max(100),
        gradePoints: z.number().int().min(0).max(10_000).nullish(),
        isPass: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(MAX_GRADE_BANDS),
});

/** Which scale a course reports against. Null goes back to the institute's default. */
export const setCourseScaleSchema = z.object({ scaleId: z.string().uuid().nullable() });

/** What a learner's percentage came out as on the scale in force. */
export const gradeAwardSchema = z.object({
  label: z.string(),
  gradePoints: z.number().nullable(),
  isPass: z.boolean(),
});

export const gradebookRowSchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  cells: z.array(gradeCellSchema),
  /** Sum of what counts, and the same as a percentage of what was available to earn. */
  total: z.number(),
  outOf: z.number(),
  percent: z.number().nullable(),
  /** Empty on an unweighted course; then `percent` is the plain proportion above. */
  categories: z.array(categoryResultSchema),
  /** On a weighted course, the weighted percentage. Null when nothing is marked yet. */
  weightedPercent: z.number().nullable(),
  /**
   * The band this learner's standing falls in, on the scale in force. Null when the course has no
   * scale, or when nothing is marked — an unmarked learner has no grade, and printing the bottom
   * band would read as a fail they never earned.
   */
  award: gradeAwardSchema.nullable(),
});

export const gradebookSchema = z.object({
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  items: z.array(gradeItemSchema),
  rows: z.array(gradebookRowSchema),
  /** The scheme in force. Empty means the course is not weighted. */
  scheme: z.array(gradeCategorySchema),
  /**
   * Columns in no category. On a weighted course these count towards nothing, and saying so is
   * the difference between a configuration mistake anyone can see and one nobody notices.
   */
  uncategorisedItems: z.array(z.object({ itemKind: gradeItemKindSchema, itemId: z.string().uuid() })),
  /** The letter/GPA scale this course reports against. Null means percentages only. */
  scale: gradeScaleSchema.nullable(),
});

/** A learner's own line of the grid, on one course. */
export const myGradesSchema = z.object({
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  items: z.array(gradeItemSchema),
  cells: z.array(gradeCellSchema),
  total: z.number(),
  outOf: z.number(),
  percent: z.number().nullable(),
  categories: z.array(categoryResultSchema),
  weightedPercent: z.number().nullable(),
  award: gradeAwardSchema.nullable(),
  scale: gradeScaleSchema.nullable(),
});

export const myGradesListSchema = z.object({
  courses: z.array(myGradesSchema),
  /**
   * The mean grade point across the courses that produced one. **Unweighted** — a credit-weighted
   * GPA needs credit hours per course, and `Course` carries no such field, so weighting them
   * equally is the only average this data supports. Null when no course has a points scale.
   */
  gradePointAverage: z.number().nullable(),
});

export const setOverrideSchema = z.object({
  itemKind: gradeItemKindSchema,
  itemId: z.string().uuid(),
  userId: z.string().uuid(),
  /** Null clears the override and lets the underlying mark stand again. */
  marks: z.number().min(0).max(10_000).nullable(),
  /** Required whenever a mark is being overridden — an unexplained override is not defensible. */
  reason: z.string().max(1_000).nullish(),
});

export type GradeItem = z.infer<typeof gradeItemSchema>;
export type GradeCell = z.infer<typeof gradeCellSchema>;
export type GradebookRow = z.infer<typeof gradebookRowSchema>;
export type Gradebook = z.infer<typeof gradebookSchema>;
export type MyGrades = z.infer<typeof myGradesSchema>;
export type MyGradesList = z.infer<typeof myGradesListSchema>;
export type SetOverrideDto = z.infer<typeof setOverrideSchema>;
export type GradeBand = z.infer<typeof gradeBandSchema>;
export type GradeScale = z.infer<typeof gradeScaleSchema>;
export type GradeScaleList = z.infer<typeof gradeScaleListSchema>;
export type WriteGradeScaleDto = z.infer<typeof writeGradeScaleSchema>;
export type SetCourseScaleDto = z.infer<typeof setCourseScaleSchema>;
export type GradeAward = z.infer<typeof gradeAwardSchema>;
export type GradeCategory = z.infer<typeof gradeCategorySchema>;
export type CategoryResult = z.infer<typeof categoryResultSchema>;
export type SetGradeSchemeDto = z.infer<typeof setGradeSchemeSchema>;

/**
 * The line total, in hundredths: the sum of what counts, over the marks that *were* countable.
 *
 * Unmarked work is left out of both halves rather than scored as zero — a learner two weeks into
 * a course has not earned 4%, they have earned 80% of what has been marked so far. Reporting the
 * other number is the commonest way a gradebook lies to somebody.
 */
export function lineTotal(
  cells: { finalMarks: number | null }[],
  items: { maxMarks: number }[],
): {
  total: number;
  outOf: number;
  percent: number | null;
} {
  let total = 0;
  let outOf = 0;
  cells.forEach((cell, index) => {
    if (cell.finalMarks === null) return;
    total += cell.finalMarks;
    outOf += items[index]?.maxMarks ?? 0;
  });
  const percent = outOf > 0 ? Math.round((total / outOf) * 1000) / 10 : null;
  return { total: round2(total), outOf: round2(outOf), percent };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The band a percentage falls in (FR-GRD-1): the highest band whose floor it reaches.
 *
 * It is given the percentage the gradebook already computed — weighted where the course is
 * weighted, plain otherwise — and does no arithmetic of its own. A letter is a *label* for a
 * number, and a scale that recomputed the number would be a second gradebook.
 *
 * Null for a learner with no percentage. That is not the bottom band: somebody two weeks into a
 * course has not failed, and printing an F against an empty row is the single most damaging thing
 * a grade scale can do.
 */
export function bandFor(
  percent: number | null,
  bands: readonly { label: string; minPercent: number; gradePoints: number | null; isPass: boolean }[],
): GradeAward | null {
  if (percent === null || bands.length === 0) return null;
  const match = [...bands]
    .sort((a, b) => b.minPercent - a.minPercent)
    .find((band) => percent >= band.minPercent);
  if (!match) return null;
  return {
    label: match.label,
    // Points are stored in hundredths, as marks are; the wire carries the readable number.
    gradePoints: match.gradePoints === null ? null : Math.round(match.gradePoints) / 100,
    isPass: match.isPass,
  };
}

/**
 * The mean of the grade points a learner earned, over the courses that produced one.
 *
 * Unweighted, because nothing in the model says one course is worth more than another. Courses
 * with a letters-only scale, or no scale, or nothing marked, are left out rather than counted as
 * zero — the same rule the totals follow.
 */
export function gradePointAverage(awards: readonly (GradeAward | null)[]): number | null {
  const points = awards.flatMap((award) => (award?.gradePoints == null ? [] : [award.gradePoints]));
  if (points.length === 0) return null;
  return Math.round((points.reduce((sum, point) => sum + point, 0) / points.length) * 100) / 100;
}

/**
 * The weighted final mark (FR-GRD-1), and each category's part in it.
 *
 * Three rules, each of which is a way this arithmetic could otherwise lie to someone:
 *
 *  1. **Unmarked work is left out**, exactly as `lineTotal` leaves it out. A category's percentage
 *     is over what has been marked in it, not over everything it will eventually hold.
 *  2. **`dropLowest` drops the learner's lowest *marked* items**, by proportion earned rather than
 *     by raw marks — dropping a 40/100 in favour of keeping a 4/5 is what "your worst piece" means.
 *     It never drops the last remaining item: a category with everything dropped has no meaning.
 *  3. **Empty categories are renormalised away.** A course weighted "coursework 40 / final 60"
 *     would otherwise cap everyone at 40% until the exam is sat, and a learner told they are on
 *     38% in October would be told something false. The weights that *carried* are reported as
 *     `effectiveWeight`, so the renormalisation is visible rather than assumed.
 */
export function weightedTotal(
  categories: {
    categoryId: string;
    name: string;
    weightPercent: number;
    dropLowest: number;
    /** One entry per item in the category that has a countable mark. */
    scores: { earned: number; outOf: number }[];
  }[],
): { categories: CategoryResult[]; weightedPercent: number | null } {
  const results: CategoryResult[] = categories.map((category) => {
    const usable = category.scores.filter((score) => score.outOf > 0);
    const ranked = [...usable].sort((a, b) => a.earned / a.outOf - b.earned / b.outOf);
    const dropped = Math.min(category.dropLowest, Math.max(0, ranked.length - 1));
    const kept = ranked.slice(dropped);

    const earned = kept.reduce((sum, score) => sum + score.earned, 0);
    const outOf = kept.reduce((sum, score) => sum + score.outOf, 0);
    return {
      categoryId: category.categoryId,
      name: category.name,
      weightPercent: category.weightPercent,
      percent: outOf > 0 ? Math.round((earned / outOf) * 1000) / 10 : null,
      dropped,
      effectiveWeight: 0,
    };
  });

  const carrying = results.filter((result) => result.percent !== null);
  const carriedWeight = carrying.reduce((sum, result) => sum + result.weightPercent, 0);
  if (carrying.length === 0 || carriedWeight === 0) {
    return { categories: results, weightedPercent: null };
  }

  let weighted = 0;
  for (const result of carrying) {
    result.effectiveWeight = Math.round((result.weightPercent / carriedWeight) * 1000) / 10;
    weighted += (result.percent ?? 0) * (result.weightPercent / carriedWeight);
  }
  return { categories: results, weightedPercent: Math.round(weighted * 10) / 10 };
}
