import { z } from 'zod';
import { courseLevelSchema } from './course.schema';
import { lessonKindSchema } from './structure.schema';

/**
 * Course version contracts — the published-snapshot history of a course (E6 versioning).
 *
 * A version is captured every time a course is **published**: an immutable record of the outline
 * and settings that went live. The snapshot is the whole tree flattened to its meaningful shape —
 * no ids (they are point-in-time and carry no identity across versions), just the titles, order,
 * lesson kinds and content references that define what a learner would have seen. Counts are sent
 * on the summary so the history list needs no snapshot; the full snapshot rides only on the detail.
 */

/** A lesson as captured in a version snapshot — content, not identity. */
export const versionLessonSchema = z.object({
  title: z.string(),
  kind: lessonKindSchema,
  contentRef: z.string().nullable(),
  /**
   * The lesson's written content (E9.7). `.nullish()` with a null default on purpose: snapshots
   * taken before lessons had a body must still parse, and they honestly had none. Restore
   * rebuilds lessons from this — omitting it would make a restore silently erase every
   * lesson's content.
   */
  body: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  durationMinutes: z.number().int().nullable(),
  isPreview: z.boolean(),
  position: z.number().int(),
});

export const versionUnitSchema = z.object({
  title: z.string(),
  position: z.number().int(),
  lessons: z.array(versionLessonSchema),
});

export const versionModuleSchema = z.object({
  title: z.string(),
  summary: z.string().nullable(),
  position: z.number().int(),
  units: z.array(versionUnitSchema),
});

/** The course metadata captured alongside the outline. Money stays an integer minor unit. */
export const versionCourseSchema = z.object({
  title: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  description: z.string().nullable(),
  level: courseLevelSchema,
  language: z.string(),
  priceMinor: z.number().int(),
  currency: z.string(),
  durationMinutes: z.number().int().nullable(),
  categoryId: z.string().uuid().nullable(),
  /**
   * The tenant's own extra fields (E27). Present with a default so versions published before
   * custom fields existed still parse — and captured at all because restore **rebuilds** the
   * course from this snapshot, so a field the snapshot omits is erased on every restore. That is
   * the trap E9.7 found with lesson bodies, and docs/14 §7 makes it an obligation for every
   * persisted field added from here on.
   */
  customFields: z.record(z.unknown()).default({}),
});

/** The full immutable payload stored per version and returned on the detail endpoint. */
export const courseVersionSnapshotSchema = z.object({
  course: versionCourseSchema,
  modules: z.array(versionModuleSchema),
});

/** A row in the version history list — light: counts, not the snapshot. */
export const courseVersionSummarySchema = z.object({
  id: z.string().uuid(),
  versionNumber: z.number().int(),
  moduleCount: z.number().int(),
  unitCount: z.number().int(),
  lessonCount: z.number().int(),
  createdAt: z.string().datetime(),
  createdBy: z.string().uuid().nullable(),
});

/** A single version with its full snapshot — the detail endpoint. */
export const courseVersionDetailSchema = courseVersionSummarySchema.extend({
  snapshot: courseVersionSnapshotSchema,
});

export type VersionLesson = z.infer<typeof versionLessonSchema>;
export type VersionUnit = z.infer<typeof versionUnitSchema>;
export type VersionModule = z.infer<typeof versionModuleSchema>;
export type VersionCourse = z.infer<typeof versionCourseSchema>;
export type CourseVersionSnapshot = z.infer<typeof courseVersionSnapshotSchema>;
export type CourseVersionSummary = z.infer<typeof courseVersionSummarySchema>;
export type CourseVersionDetail = z.infer<typeof courseVersionDetailSchema>;

/** Total lessons in a snapshot — used to summarise a version and to test the counts are honest. */
export function snapshotLessonCount(snapshot: CourseVersionSnapshot): number {
  return snapshot.modules.reduce(
    (sum, m) => sum + m.units.reduce((u, unit) => u + unit.lessons.length, 0),
    0,
  );
}

// ---- Version diff (E6) ----

/** A single changed course-level setting. Values are stringified for a uniform wire shape. */
export const versionFieldChangeSchema = z.object({
  field: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
});

/** One outline change — a module/unit/lesson added, removed, or modified between two versions. */
export const versionOutlineChangeSchema = z.object({
  /** Human-readable location, e.g. `Module “Basics” › Unit “Setup” › Lesson “Install”`. */
  path: z.string(),
  change: z.enum(['added', 'removed', 'modified']),
  /** What changed, e.g. `title: “A” → “B”` or `kind: VIDEO → QUIZ`. Empty for pure add/remove. */
  detail: z.string(),
});

/**
 * A structural diff between two published version snapshots. Outline changes are aligned by
 * position (snapshots carry no ids — a version records content, not identity), so a reorder reads
 * as a set of renames rather than a move. `identical` is the honest "nothing changed" signal.
 */
export const courseVersionDiffSchema = z.object({
  fromVersion: z.number().int(),
  toVersion: z.number().int(),
  metadata: z.array(versionFieldChangeSchema),
  outline: z.array(versionOutlineChangeSchema),
  identical: z.boolean(),
});

export type VersionFieldChange = z.infer<typeof versionFieldChangeSchema>;
export type VersionOutlineChange = z.infer<typeof versionOutlineChangeSchema>;
export type CourseVersionDiff = z.infer<typeof courseVersionDiffSchema>;

/** The course-level settings compared by the diff, in display order. */
const DIFF_META_FIELDS: (keyof VersionCourse)[] = [
  'title',
  'slug',
  'summary',
  'description',
  'level',
  'language',
  'priceMinor',
  'currency',
  'durationMinutes',
  'categoryId',
];

const str = (v: string | number | null): string | null => (v === null ? null : String(v));
const quote = (v: string | null): string => (v === null ? '∅' : `“${v}”`);

function diffMeta(a: VersionCourse, b: VersionCourse): VersionFieldChange[] {
  const changes: VersionFieldChange[] = [];
  for (const field of DIFF_META_FIELDS) {
    const from = str(a[field] as string | number | null);
    const to = str(b[field] as string | number | null);
    if (from !== to) changes.push({ field, from, to });
  }

  // Custom fields are compared key by key rather than as one blob: "custom_fields changed" tells
  // a reader nothing, and the whole point of the diff panel is that it says what.
  const keys = new Set([...Object.keys(a.customFields ?? {}), ...Object.keys(b.customFields ?? {})]);
  for (const key of [...keys].sort()) {
    const from = valueOf(a.customFields?.[key]);
    const to = valueOf(b.customFields?.[key]);
    if (from !== to) changes.push({ field: key, from, to });
  }

  return changes;
}

/** A custom-field value as the diff shows it: JSON for anything that is not already a scalar. */
function valueOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** Describe a lesson-content change without reproducing the content. */
function bodyChange(from: string | null, to: string | null): string {
  if (from === null) return 'reading added';
  if (to === null) return 'reading removed';
  return 'reading edited';
}

/** Compare two lists aligned by array index (already position-ordered in a snapshot). */
function diffLessons(prefix: string, a: VersionLesson[], b: VersionLesson[]): VersionOutlineChange[] {
  const out: VersionOutlineChange[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    const l = a[i];
    const r = b[i];
    if (l && !r) out.push({ path: `${prefix} › Lesson ${quote(l.title)}`, change: 'removed', detail: '' });
    else if (!l && r) out.push({ path: `${prefix} › Lesson ${quote(r.title)}`, change: 'added', detail: '' });
    else if (l && r) {
      const path = `${prefix} › Lesson ${quote(r.title)}`;
      const bits: string[] = [];
      if (l.title !== r.title) bits.push(`title: ${quote(l.title)} → ${quote(r.title)}`);
      if (l.kind !== r.kind) bits.push(`kind: ${l.kind} → ${r.kind}`);
      if (l.contentRef !== r.contentRef) bits.push('content reference changed');
      // The reading itself (E9.7). Reported as a fact, not a text diff: two versions of a
      // chapter would drown the outline diff, and "what changed in the words" is a question
      // for the lesson editor, not the version list.
      if (l.body !== r.body) bits.push(bodyChange(l.body, r.body));
      if (l.durationMinutes !== r.durationMinutes)
        bits.push(`duration: ${l.durationMinutes ?? '∅'} → ${r.durationMinutes ?? '∅'}`);
      if (l.isPreview !== r.isPreview) bits.push(`preview: ${l.isPreview} → ${r.isPreview}`);
      if (bits.length) out.push({ path, change: 'modified', detail: bits.join('; ') });
    }
  }
  return out;
}

function diffUnits(prefix: string, a: VersionUnit[], b: VersionUnit[]): VersionOutlineChange[] {
  const out: VersionOutlineChange[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    const l = a[i];
    const r = b[i];
    if (l && !r) out.push({ path: `${prefix} › Unit ${quote(l.title)}`, change: 'removed', detail: '' });
    else if (!l && r) out.push({ path: `${prefix} › Unit ${quote(r.title)}`, change: 'added', detail: '' });
    else if (l && r) {
      const path = `${prefix} › Unit ${quote(r.title)}`;
      if (l.title !== r.title)
        out.push({ path, change: 'modified', detail: `title: ${quote(l.title)} → ${quote(r.title)}` });
      out.push(...diffLessons(path, l.lessons, r.lessons));
    }
  }
  return out;
}

function diffModules(a: VersionModule[], b: VersionModule[]): VersionOutlineChange[] {
  const out: VersionOutlineChange[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    const l = a[i];
    const r = b[i];
    if (l && !r) out.push({ path: `Module ${quote(l.title)}`, change: 'removed', detail: '' });
    else if (!l && r) out.push({ path: `Module ${quote(r.title)}`, change: 'added', detail: '' });
    else if (l && r) {
      const path = `Module ${quote(r.title)}`;
      const bits: string[] = [];
      if (l.title !== r.title) bits.push(`title: ${quote(l.title)} → ${quote(r.title)}`);
      if (l.summary !== r.summary) bits.push('summary changed');
      if (bits.length) out.push({ path, change: 'modified', detail: bits.join('; ') });
      out.push(...diffUnits(path, l.units, r.units));
    }
  }
  return out;
}

/**
 * Diff two version snapshots (from → to). Pure: no ids, no dates, aligned by position. The API
 * loads both snapshots and calls this; the panel renders the result. See `courseVersionDiffSchema`.
 */
export function diffCourseVersions(
  from: CourseVersionSnapshot,
  to: CourseVersionSnapshot,
  fromVersion: number,
  toVersion: number,
): CourseVersionDiff {
  const metadata = diffMeta(from.course, to.course);
  const outline = diffModules(from.modules, to.modules);
  return {
    fromVersion,
    toVersion,
    metadata,
    outline,
    identical: metadata.length === 0 && outline.length === 0,
  };
}
