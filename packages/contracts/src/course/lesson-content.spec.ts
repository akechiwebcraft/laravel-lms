import { describe, it, expect } from 'vitest';
import { LESSON_BODY_MAX, updateLessonContentSchema } from './lesson-content.schema';
import {
  diffCourseVersions,
  type CourseVersionSnapshot,
  courseVersionSnapshotSchema,
} from './version.schema';

describe('updateLessonContentSchema', () => {
  it('keeps Markdown source exactly as written, trimmed', () => {
    const parsed = updateLessonContentSchema.parse({ body: '  # Heading\n\nBody text.  ' });
    expect(parsed.body).toBe('# Heading\n\nBody text.');
  });

  it('normalises an empty or whitespace-only body to null — "no reading" has one representation', () => {
    expect(updateLessonContentSchema.parse({ body: '' }).body).toBeNull();
    expect(updateLessonContentSchema.parse({ body: '   \n ' }).body).toBeNull();
    expect(updateLessonContentSchema.parse({ body: null }).body).toBeNull();
  });

  it('refuses content past the size bound', () => {
    expect(updateLessonContentSchema.safeParse({ body: 'x'.repeat(LESSON_BODY_MAX) }).success).toBe(true);
    expect(updateLessonContentSchema.safeParse({ body: 'x'.repeat(LESSON_BODY_MAX + 1) }).success).toBe(
      false,
    );
  });
});

describe('lesson content in version snapshots', () => {
  const snapshot = (body: string | null): CourseVersionSnapshot => ({
    course: {
      title: 'C',
      slug: 'c',
      summary: null,
      description: null,
      level: 'BEGINNER',
      language: 'en',
      priceMinor: 0,
      currency: 'INR',
      durationMinutes: null,
      categoryId: null,
      customFields: {},
    },
    modules: [
      {
        title: 'M',
        summary: null,
        position: 0,
        units: [
          {
            title: 'U',
            position: 0,
            lessons: [
              {
                title: 'L',
                kind: 'TEXT',
                contentRef: null,
                body,
                durationMinutes: null,
                isPreview: false,
                position: 0,
              },
            ],
          },
        ],
      },
    ],
  });

  it('parses a pre-E9.7 snapshot whose lessons have no body field at all', () => {
    const legacy = {
      ...snapshot(null),
      modules: [
        {
          title: 'M',
          summary: null,
          position: 0,
          units: [
            {
              title: 'U',
              position: 0,
              // Exactly what an older row contains: no `body` key.
              lessons: [
                {
                  title: 'L',
                  kind: 'TEXT',
                  contentRef: null,
                  durationMinutes: null,
                  isPreview: false,
                  position: 0,
                },
              ],
            },
          ],
        },
      ],
    };
    const parsed = courseVersionSnapshotSchema.parse(legacy);
    expect(parsed.modules[0]?.units[0]?.lessons[0]?.body).toBeNull();
  });

  it('reports added, edited and removed readings without dumping the content into the diff', () => {
    const added = diffCourseVersions(snapshot(null), snapshot('# New'), 1, 2);
    expect(added.outline[0]?.detail).toBe('reading added');

    const edited = diffCourseVersions(snapshot('# Old'), snapshot('# New'), 1, 2);
    expect(edited.outline[0]?.detail).toBe('reading edited');
    expect(edited.outline[0]?.detail).not.toContain('# New');

    const removed = diffCourseVersions(snapshot('# Old'), snapshot(null), 1, 2);
    expect(removed.outline[0]?.detail).toBe('reading removed');

    expect(diffCourseVersions(snapshot('# Same'), snapshot('# Same'), 1, 2).identical).toBe(true);
  });
});
