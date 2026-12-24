import { z } from 'zod';

/**
 * Batch timetable (E8.5) — a batch's weekly class schedule. Each entry is a recurring slot ("Algebra
 * lecture, Mon 09:00–10:30, Room 204"), so the schedule is a weekly template, not dated sessions
 * (dated overrides/cancellations arrive with attendance later). Times are stored as integer minutes
 * from midnight — no time-type or timezone math on a weekly template — and rendered HH:MM.
 *
 * Staff set it per batch (`learn.batch.view`/`update`); an enrolled learner sees the schedule of
 * their own batch for a course (gated by enrolment + membership — see TimetableService).
 */

export const dayOfWeekValues = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
export const dayOfWeekSchema = z.enum(dayOfWeekValues);
export type DayOfWeek = z.infer<typeof dayOfWeekSchema>;

export const MINUTES_PER_DAY = 1440;
export const TIMETABLE_TITLE_MAX = 120;
export const TIMETABLE_LOCATION_MAX = 120;

export const createTimetableEntrySchema = z
  .object({
    title: z.string().trim().min(1, 'Give the class a title').max(TIMETABLE_TITLE_MAX),
    day: dayOfWeekSchema,
    startMinute: z
      .number()
      .int()
      .min(0)
      .max(MINUTES_PER_DAY - 1),
    endMinute: z.number().int().min(1).max(MINUTES_PER_DAY),
    location: z.string().trim().max(TIMETABLE_LOCATION_MAX).nullish(),
  })
  .refine((o) => o.endMinute > o.startMinute, {
    message: 'End time must be after start time',
    path: ['endMinute'],
  });
export type CreateTimetableEntryDto = z.infer<typeof createTimetableEntrySchema>;

export const timetableEntrySchema = z.object({
  id: z.string().uuid(),
  batchId: z.string().uuid(),
  title: z.string(),
  day: dayOfWeekSchema,
  startMinute: z.number().int(),
  endMinute: z.number().int(),
  location: z.string().nullable(),
});
export type TimetableEntry = z.infer<typeof timetableEntrySchema>;

/** A learner's schedule for a course: the timetable of the batch they belong to (empty if none). */
export const learnerScheduleSchema = z.object({
  batchName: z.string().nullable(),
  entries: z.array(timetableEntrySchema),
});
export type LearnerSchedule = z.infer<typeof learnerScheduleSchema>;

/** Minutes-from-midnight → "HH:MM" (24-hour), clamped into a day. */
export function minutesToClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(MINUTES_PER_DAY, Math.floor(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "HH:MM" → minutes-from-midnight, or null if it is not a valid clock time (the `<input type=time>` value). */
export function clockToMinutes(clock: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}
