import { z } from 'zod';

/**
 * Lesson written content (E9.7).
 *
 * A lesson's outline entry says *what* it is; this is the reading itself — the thing a TEXT
 * lesson exists to deliver, and the notes a video lesson often carries alongside it.
 *
 * **Stored as Markdown source, never as HTML.** The renderer builds React elements from a
 * small Markdown subset and never injects markup, so content authored by any teacher — or
 * suggested by a model — cannot become script. Storing HTML would make every read a
 * sanitisation problem; storing source makes it a parsing one, and parsing is the safe half.
 */

/** 50k characters ≈ a long chapter. A bound exists so one lesson cannot become a document store. */
export const LESSON_BODY_MAX = 50_000;

export const updateLessonContentSchema = z.object({
  /** Null clears the content — an empty string means the same and is normalised to null. */
  body: z
    .string()
    .max(LESSON_BODY_MAX, `Lesson content is limited to ${LESSON_BODY_MAX} characters`)
    .nullable()
    .transform((v) => {
      const trimmed = v?.trim();
      return trimmed ? trimmed : null;
    }),
});

export const lessonContentSchema = z.object({
  lessonId: z.string().uuid(),
  body: z.string().nullable(),
});

export type UpdateLessonContentDto = z.infer<typeof updateLessonContentSchema>;
export type LessonContent = z.infer<typeof lessonContentSchema>;
