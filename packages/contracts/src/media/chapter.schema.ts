import { z } from 'zod';

/**
 * Chapters (E7.4) — named markers on a hosted video's timeline. The learner sees them as a
 * clickable list under the player and jumps straight to a section; the author adds them in the
 * media panel. Scoped to hosted (UPLOAD) VIDEO only: external YouTube/Vimeo videos carry their
 * own chapters on the provider, and seeking a provider iframe is not ours to drive.
 */

export const CHAPTER_TITLE_MAX = 120;
/** A sane upper bound (24h) so a fat-fingered value can't become an absurd timestamp. */
export const MAX_CHAPTER_SECONDS = 24 * 60 * 60;

export const createChapterSchema = z.object({
  title: z.string().trim().min(1, 'Give the chapter a title').max(CHAPTER_TITLE_MAX),
  startSeconds: z.number().int('Use a whole number of seconds').min(0).max(MAX_CHAPTER_SECONDS),
});
export type CreateChapterDto = z.infer<typeof createChapterSchema>;

export const chapterSchema = z.object({
  id: z.string().uuid(),
  mediaAssetId: z.string().uuid(),
  title: z.string(),
  startSeconds: z.number().int(),
  createdAt: z.string(),
});
export type Chapter = z.infer<typeof chapterSchema>;

/** Seconds → `m:ss` (or `h:mm:ss` past an hour) for display next to a chapter title. */
export function formatChapterTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const mm = hrs > 0 ? String(mins).padStart(2, '0') : String(mins);
  return `${hrs > 0 ? `${hrs}:` : ''}${mm}:${String(secs).padStart(2, '0')}`;
}

/**
 * Parse an author-typed timecode (`90`, `1:30`, `1:02:03`) into whole seconds, or null if it
 * isn't one. Pure and shared by the authoring form; the API still validates the parsed number.
 */
export function parseTimecode(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const parts = text.split(':');
  if (parts.length > 3) return null;
  let total = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    total = total * 60 + Number(part);
  }
  // For m:ss / h:mm:ss forms, seconds/minutes must be < 60 to be a real timecode.
  if (parts.length > 1 && parts.slice(1).some((p) => Number(p) >= 60)) return null;
  return total > MAX_CHAPTER_SECONDS ? null : total;
}
