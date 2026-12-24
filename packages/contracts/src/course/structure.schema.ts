import { z } from 'zod';

/**
 * Course structure contracts — the module → unit → lesson outline (E6.2).
 *
 * The tree is read whole (`courseTreeSchema`) for the authoring UI and mutated one node
 * at a time. `position` is server-managed: create appends to the end, reorder rewrites a
 * parent's children from an ordered id list. Lessons reference their content opaquely
 * (`contentRef`) until the media/assessment services give it a typed identity (E7/E13).
 */

export const lessonKindSchema = z.enum(['VIDEO', 'TEXT', 'QUIZ', 'ASSIGNMENT', 'LIVE', 'FILE']);
export type LessonKind = z.infer<typeof lessonKindSchema>;

// ---- Create / update DTOs ----

export const createModuleSchema = z.object({
  title: z.string().min(1).max(160),
  summary: z.string().max(500).nullish(),
});
export const updateModuleSchema = createModuleSchema.partial();

export const createUnitSchema = z.object({
  title: z.string().min(1).max(160),
});
export const updateUnitSchema = createUnitSchema.partial();

export const createLessonSchema = z.object({
  title: z.string().min(1).max(160),
  kind: lessonKindSchema.default('TEXT'),
  contentRef: z.string().max(512).nullish(),
  durationMinutes: z.number().int().min(0).max(100_000).nullish(),
  isPreview: z.boolean().default(false),
});
export const updateLessonSchema = z
  .object({
    title: z.string().min(1).max(160),
    kind: lessonKindSchema,
    contentRef: z.string().max(512).nullish(),
    durationMinutes: z.number().int().min(0).max(100_000).nullish(),
    isPreview: z.boolean(),
  })
  .partial();

/** Reorder a parent's direct children: the full set of sibling ids in the desired order. */
export const reorderSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1),
});

// ---- Response shapes ----

export const lessonSchema = z.object({
  id: z.string().uuid(),
  unitId: z.string().uuid(),
  title: z.string(),
  kind: lessonKindSchema,
  contentRef: z.string().nullable(),
  durationMinutes: z.number().int().nullable(),
  isPreview: z.boolean(),
  position: z.number().int(),
});

export const unitSchema = z.object({
  id: z.string().uuid(),
  moduleId: z.string().uuid(),
  title: z.string(),
  position: z.number().int(),
  lessons: z.array(lessonSchema),
});

export const moduleSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  title: z.string(),
  summary: z.string().nullable(),
  position: z.number().int(),
  units: z.array(unitSchema),
});

export const courseTreeSchema = z.object({
  courseId: z.string().uuid(),
  modules: z.array(moduleSchema),
});

// ---- Outline (id-less structure) ----

/**
 * An outline is a course's shape without identity: titles and lesson kinds, no ids, no
 * positions (order is the array order). It lives here rather than with the AI contracts
 * because it is a *course-structure* shape — AI generation (E12) is one producer of one,
 * and an import wizard or a course template would be another (CLAUDE.md rule 11: one shape,
 * one definition). Lesson kinds reuse `lessonKindSchema`, so an outline can never suggest a
 * kind the real lesson API would reject.
 */
export const outlineLessonSchema = z.object({
  title: z.string().min(1).max(160),
  kind: lessonKindSchema,
});

export const outlineUnitSchema = z.object({
  title: z.string().min(1).max(160),
  lessons: z.array(outlineLessonSchema),
});

export const outlineModuleSchema = z.object({
  title: z.string().min(1).max(160),
  units: z.array(outlineUnitSchema),
});

export const courseOutlineSchema = z.object({
  modules: z.array(outlineModuleSchema),
});

/**
 * Ceilings for applying an outline in one request. A generated outline is untrusted input
 * shaped by whatever a teacher typed, and the whole apply runs inside the single
 * request-scoped tenant transaction (ADR 0006, 10s cap) — so the size is bounded here
 * rather than discovered as a timeout holding a connection open.
 */
export const OUTLINE_MAX_MODULES = 20;
export const OUTLINE_MAX_UNITS_PER_MODULE = 20;
export const OUTLINE_MAX_LESSONS_PER_UNIT = 30;

/**
 * Append an outline to a course's existing structure. Deliberately additive: it never
 * deletes or reorders what is already there, so applying a suggestion to a course with
 * content is safe and reversible by ordinary editing.
 */
export const applyOutlineSchema = z.object({
  outline: courseOutlineSchema.extend({
    modules: z
      .array(
        outlineModuleSchema.extend({
          units: z
            .array(
              outlineUnitSchema.extend({
                lessons: z.array(outlineLessonSchema).max(OUTLINE_MAX_LESSONS_PER_UNIT),
              }),
            )
            .max(OUTLINE_MAX_UNITS_PER_MODULE),
        }),
      )
      .min(1, 'An outline needs at least one module')
      .max(OUTLINE_MAX_MODULES),
  }),
});

/** What an apply actually created — shown to the teacher, and asserted by the tests. */
export const applyOutlineResultSchema = z.object({
  modules: z.number().int().nonnegative(),
  units: z.number().int().nonnegative(),
  lessons: z.number().int().nonnegative(),
});

export type CourseModuleNode = z.infer<typeof moduleSchema>;
export type UnitNode = z.infer<typeof unitSchema>;
export type LessonNode = z.infer<typeof lessonSchema>;
export type CourseTree = z.infer<typeof courseTreeSchema>;
export type CreateModuleDto = z.infer<typeof createModuleSchema>;
export type UpdateModuleDto = z.infer<typeof updateModuleSchema>;
export type CreateUnitDto = z.infer<typeof createUnitSchema>;
export type UpdateUnitDto = z.infer<typeof updateUnitSchema>;
export type CreateLessonDto = z.infer<typeof createLessonSchema>;
export type UpdateLessonDto = z.infer<typeof updateLessonSchema>;
export type ReorderDto = z.infer<typeof reorderSchema>;
export type CourseOutline = z.infer<typeof courseOutlineSchema>;
export type OutlineModule = z.infer<typeof outlineModuleSchema>;
export type OutlineUnit = z.infer<typeof outlineUnitSchema>;
export type OutlineLesson = z.infer<typeof outlineLessonSchema>;
export type ApplyOutlineDto = z.infer<typeof applyOutlineSchema>;
export type ApplyOutlineResult = z.infer<typeof applyOutlineResultSchema>;

/** Count what an outline contains, without applying it — used by the UI preview and the API. */
export function countOutline(outline: CourseOutline): ApplyOutlineResult {
  let units = 0;
  let lessons = 0;
  for (const module of outline.modules) {
    units += module.units.length;
    for (const unit of module.units) lessons += unit.lessons.length;
  }
  return { modules: outline.modules.length, units, lessons };
}
