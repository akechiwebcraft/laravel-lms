import { z } from 'zod';

/**
 * The adaptive path (E26): what one learner should do next, and why.
 *
 * The roadmap's phrase is "next-best-lesson from mastery estimates, not click history". Two thirds
 * of that ship here and the last third does not, for a reason worth writing down rather than
 * quietly approximating.
 *
 * What ships: **order** (the next lesson, and the ones skipped past) and **mastery by topic**,
 * computed from the tags on the questions a learner has actually answered — real evidence,
 * summarised honestly, with topics that have too few answers left out entirely rather than shown
 * with a meaningless percentage.
 *
 * What does not: **topic → lesson**. Questions carry tags; lessons do not. Inferring the link
 * from lesson titles would be a guess presented as guidance, and a learner sent to revise the
 * wrong lesson loses more than the one who was told nothing. When lessons carry tags, this file
 * is where the join goes.
 */

/** Below this, a topic's accuracy is noise. Three questions is not a measurement. */
export const MASTERY_MIN_ANSWERS = 3;

export const topicMasterySchema = z.object({
  topic: z.string(),
  /** Marks awarded as a percentage of marks available on this topic's questions. */
  accuracy: z.number(),
  /** How many questions the number is based on. Shown, always — it is what makes it readable. */
  answered: z.number().int(),
});
export type TopicMastery = z.infer<typeof topicMasterySchema>;

export const pathLessonSchema = z.object({
  lessonId: z.string().uuid(),
  title: z.string(),
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  unitTitle: z.string(),
});
export type PathLesson = z.infer<typeof pathLessonSchema>;

export const learningPathSchema = z.object({
  /** The next lesson in course order that is not finished. Null when the course is complete. */
  next: pathLessonSchema.nullable(),
  /**
   * Lessons left unfinished *behind* where the learner has already reached. Not a reprimand — a
   * course read out of order is a normal way to read one — but the thing most likely to explain a
   * later question they cannot answer.
   */
  skipped: z.array(pathLessonSchema),
  /** Topics where the evidence says they are struggling, weakest first. */
  weakTopics: z.array(topicMasterySchema),
  /** Topics they have shown they know. Shown because a path with only bad news is not a path. */
  strongTopics: z.array(topicMasterySchema),
});
export type LearningPath = z.infer<typeof learningPathSchema>;

/**
 * Mastery per topic, from what was actually answered.
 *
 * Weighted by marks rather than by question count: a five-mark question the learner got wrong is
 * a bigger statement about the topic than a one-mark one, and counting them equally would let a
 * string of easy questions bury a hard failure.
 */
export function topicMastery(rows: { tags: string[]; awarded: number; marks: number }[]): TopicMastery[] {
  const byTopic = new Map<string, { awarded: number; marks: number; answered: number }>();

  for (const row of rows) {
    if (row.marks <= 0) continue;
    for (const tag of row.tags) {
      const entry = byTopic.get(tag) ?? { awarded: 0, marks: 0, answered: 0 };
      // A negative award (negative marking) floors at zero for this purpose: the topic reading
      // is "how much of this did they get", and a below-zero percentage is not that.
      entry.awarded += Math.max(0, row.awarded);
      entry.marks += row.marks;
      entry.answered += 1;
      byTopic.set(tag, entry);
    }
  }

  return [...byTopic.entries()]
    .filter(([, entry]) => entry.answered >= MASTERY_MIN_ANSWERS)
    .map(([topic, entry]) => ({
      topic,
      accuracy: Math.round((entry.awarded / entry.marks) * 100),
      answered: entry.answered,
    }))
    .sort((a, b) => a.accuracy - b.accuracy);
}

/** Below this a topic is worth revising; above the strong threshold it is worth saying so. */
export const WEAK_BELOW = 60;
export const STRONG_AT = 80;

export function splitMastery(all: TopicMastery[]): { weak: TopicMastery[]; strong: TopicMastery[] } {
  return {
    weak: all.filter((topic) => topic.accuracy < WEAK_BELOW).slice(0, 5),
    strong: all
      .filter((topic) => topic.accuracy >= STRONG_AT)
      .slice(-5)
      .reverse(),
  };
}

/**
 * The next lesson, and the ones skipped past.
 *
 * `lessons` arrives in course order. "Skipped" means unfinished *and* behind the furthest lesson
 * the learner has finished — an unfinished lesson ahead of that point is simply the rest of the
 * course, and calling it skipped would make every learner look like they were behind.
 */
export function nextAndSkipped<T extends { lessonId: string }>(
  lessons: T[],
  completed: Set<string>,
): { next: T | null; skipped: T[] } {
  let furthest = -1;
  lessons.forEach((lesson, index) => {
    if (completed.has(lesson.lessonId)) furthest = index;
  });

  const next = lessons.find((lesson) => !completed.has(lesson.lessonId)) ?? null;
  const skipped = lessons.filter((lesson, index) => index < furthest && !completed.has(lesson.lessonId));
  return { next, skipped };
}
