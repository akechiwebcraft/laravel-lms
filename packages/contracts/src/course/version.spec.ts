import { describe, expect, it } from 'vitest';
import {
  courseVersionDetailSchema,
  courseVersionDiffSchema,
  courseVersionSnapshotSchema,
  courseVersionSummarySchema,
  diffCourseVersions,
  snapshotLessonCount,
  type CourseVersionSnapshot,
} from './version.schema';

const snapshot = {
  course: {
    title: 'Algebra',
    slug: 'algebra',
    summary: null,
    description: null,
    level: 'BEGINNER' as const,
    language: 'en',
    priceMinor: 4900,
    currency: 'INR',
    durationMinutes: 120,
    categoryId: null,
    customFields: {},
  },
  modules: [
    {
      title: 'Module A',
      summary: 'Intro',
      position: 0,
      units: [
        {
          title: 'Unit A',
          position: 0,
          lessons: [
            {
              title: 'Reading',
              kind: 'TEXT' as const,
              contentRef: 'ref-1',
              body: null,
              durationMinutes: 10,
              isPreview: true,
              position: 0,
            },
            {
              title: 'Watch',
              kind: 'VIDEO' as const,
              contentRef: null,
              body: null,
              durationMinutes: null,
              isPreview: false,
              position: 1,
            },
          ],
        },
        { title: 'Unit B', position: 1, lessons: [] },
      ],
    },
  ],
};

describe('snapshotLessonCount', () => {
  it('sums lessons across every unit and module', () => {
    expect(snapshotLessonCount(snapshot)).toBe(2);
    expect(snapshotLessonCount({ course: snapshot.course, modules: [] })).toBe(0);
  });
});

describe('courseVersionSnapshotSchema', () => {
  it('accepts a well-formed snapshot', () => {
    const parsed = courseVersionSnapshotSchema.parse(snapshot);
    expect(parsed.modules[0]?.units[0]?.lessons[0]?.title).toBe('Reading');
  });

  it('rejects a non-integer price (money is integer minor units)', () => {
    expect(() =>
      courseVersionSnapshotSchema.parse({ ...snapshot, course: { ...snapshot.course, priceMinor: 49.5 } }),
    ).toThrow();
  });

  it('rejects an unknown lesson kind', () => {
    const bad = JSON.parse(JSON.stringify(snapshot)) as {
      modules: { units: { lessons: { kind: string }[] }[] }[];
    };
    bad.modules[0]!.units[0]!.lessons[0]!.kind = 'PODCAST';
    expect(() => courseVersionSnapshotSchema.parse(bad)).toThrow();
  });
});

describe('courseVersionSummarySchema / detail', () => {
  const summary = {
    id: '00000000-0000-0000-0000-0000000000c1',
    versionNumber: 2,
    moduleCount: 1,
    unitCount: 2,
    lessonCount: 2,
    createdAt: '2026-07-25T11:00:00.000Z',
    createdBy: null,
  };

  it('accepts a summary and a detail (summary + snapshot)', () => {
    expect(courseVersionSummarySchema.parse(summary).versionNumber).toBe(2);
    const detail = courseVersionDetailSchema.parse({ ...summary, snapshot });
    expect(detail.snapshot.modules[0]?.units).toHaveLength(2);
  });

  it('requires the snapshot on a detail', () => {
    expect(() => courseVersionDetailSchema.parse(summary)).toThrow();
  });
});

describe('diffCourseVersions', () => {
  const clone = (): CourseVersionSnapshot => JSON.parse(JSON.stringify(snapshot)) as CourseVersionSnapshot;

  it('reports an identical diff when nothing changed', () => {
    const d = diffCourseVersions(snapshot, clone(), 1, 2);
    expect(d.identical).toBe(true);
    expect(d.metadata).toHaveLength(0);
    expect(d.outline).toHaveLength(0);
    expect(courseVersionDiffSchema.parse(d).fromVersion).toBe(1);
  });

  it('detects changed course metadata with stringified from/to (money in minor units)', () => {
    const to = clone();
    to.course.title = 'Algebra II';
    to.course.priceMinor = 9900;
    to.course.summary = 'Now with more';
    const d = diffCourseVersions(snapshot, to, 1, 2);
    expect(d.identical).toBe(false);
    const byField = Object.fromEntries(d.metadata.map((m) => [m.field, m]));
    expect(byField.title).toEqual({ field: 'title', from: 'Algebra', to: 'Algebra II' });
    expect(byField.priceMinor).toEqual({ field: 'priceMinor', from: '4900', to: '9900' });
    expect(byField.summary).toEqual({ field: 'summary', from: null, to: 'Now with more' });
  });

  it('detects an added lesson, a renamed lesson and a kind change', () => {
    const to = clone();
    to.modules[0]!.units[0]!.lessons[0]!.title = 'Reading v2'; // rename
    to.modules[0]!.units[0]!.lessons[1]!.kind = 'QUIZ'; // kind change
    to.modules[0]!.units[0]!.lessons.push({
      title: 'New',
      kind: 'TEXT',
      contentRef: null,
      body: null,
      durationMinutes: null,
      isPreview: false,
      position: 2,
    });
    const d = diffCourseVersions(snapshot, to, 1, 2);
    const changes = d.outline.map((o) => o.change);
    expect(changes).toContain('added');
    expect(changes).toContain('modified');
    expect(d.outline.some((o) => o.detail.includes('title: “Reading” → “Reading v2”'))).toBe(true);
    expect(d.outline.some((o) => o.detail.includes('kind: VIDEO → QUIZ'))).toBe(true);
    expect(d.outline.some((o) => o.change === 'added' && o.path.includes('Lesson “New”'))).toBe(true);
  });

  it('detects a removed module', () => {
    const from = clone();
    from.modules.push({ title: 'Module B', summary: null, position: 1, units: [] });
    const d = diffCourseVersions(from, snapshot, 2, 3); // B present in `from`, gone in `to`
    expect(d.outline.some((o) => o.change === 'removed' && o.path === 'Module “Module B”')).toBe(true);
  });
});
