import { describe, it, expect } from 'vitest';
import { generateLessonContentSchema, lessonContentResultSchema } from './ai.schema';
import { LESSON_BODY_MAX, updateLessonContentSchema } from '../course/lesson-content.schema';

/**
 * The lesson-content generation contract (E12.3).
 *
 * The property worth pinning is the one that makes the draft→apply seam honest: a suggestion
 * must always be something the teacher can then save. Generation and the lesson-content write
 * therefore share one bound — if they ever drift, a teacher gets handed a reading the save
 * route refuses, which reads as a bug in their own work.
 */

const base = { lessonTitle: 'Balancing redox equations', level: 'BEGINNER' as const };

describe('generateLessonContentSchema', () => {
  it('needs a lesson title of at least a few words', () => {
    expect(generateLessonContentSchema.safeParse({ ...base, lessonTitle: 'ab' }).success).toBe(false);
    expect(generateLessonContentSchema.safeParse(base).success).toBe(true);
  });

  it('carries optional context that steers the writing', () => {
    const parsed = generateLessonContentSchema.parse({
      ...base,
      courseTitle: 'Class 11 Chemistry',
      kind: 'VIDEO',
      minutes: '15', // a form field arrives as a string
      notes: 'Assume they have seen oxidation numbers.',
    });
    expect(parsed).toMatchObject({ courseTitle: 'Class 11 Chemistry', kind: 'VIDEO', minutes: 15 });
  });

  it('refuses a lesson kind the lesson API would not accept', () => {
    // The kind comes from the shared lessonKindSchema, so generation cannot describe a
    // lesson type the rest of the product does not have (CLAUDE.md rule 11).
    expect(generateLessonContentSchema.safeParse({ ...base, kind: 'PODCAST' }).success).toBe(false);
  });

  it('bounds the free-text steer', () => {
    expect(generateLessonContentSchema.safeParse({ ...base, notes: 'x'.repeat(2001) }).success).toBe(false);
  });
});

describe('lessonContentResultSchema', () => {
  const result = (body: string) => ({
    body,
    provenance: { provider: 'p', model: 'm', promptVersion: 'lesson-content@1', cached: false },
    draft: true as const,
  });

  it('accepts exactly what the lesson-content write accepts, and no more', () => {
    const atLimit = 'x'.repeat(LESSON_BODY_MAX);
    expect(lessonContentResultSchema.safeParse(result(atLimit)).success).toBe(true);
    expect(updateLessonContentSchema.safeParse({ body: atLimit }).success).toBe(true);

    const over = 'x'.repeat(LESSON_BODY_MAX + 1);
    expect(lessonContentResultSchema.safeParse(result(over)).success).toBe(false);
    expect(updateLessonContentSchema.safeParse({ body: over }).success).toBe(false);
  });

  it('has no empty state — a blank suggestion is a failure, not a result', () => {
    expect(lessonContentResultSchema.safeParse(result('')).success).toBe(false);
  });

  it('keeps Markdown source verbatim, including characters that look like markup', () => {
    // Nothing here sanitises: the body is stored as source and rendered by a parser that
    // emits React elements, so `<script>` is text both on the wire and on the page.
    const hostile = '## Heading\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))';
    expect(lessonContentResultSchema.parse(result(hostile)).body).toBe(hostile);
  });

  it('is always marked a draft', () => {
    expect(lessonContentResultSchema.safeParse({ ...result('text'), draft: false }).success).toBe(false);
  });
});
