import { z } from 'zod';

/**
 * Playback position (E7.5 / E9) — "resume where you left off" for a hosted video.
 *
 * A learner's position in each video is saved as they watch (throttled) and offered back as a
 * resume point next time. It is per-enrolment telemetry, not authored content, so it is scoped to
 * the learner's enrolment and never soft-deleted. The 24h cap mirrors chapters — a defence against
 * a runaway value, not a real duration.
 */
export const MAX_PLAYBACK_SECONDS = 24 * 60 * 60;

export const savePlaybackSchema = z.object({
  positionSeconds: z.number().int('Use a whole number of seconds').min(0).max(MAX_PLAYBACK_SECONDS),
});
export type SavePlaybackDto = z.infer<typeof savePlaybackSchema>;

export const playbackSchema = z.object({
  mediaAssetId: z.string().uuid(),
  positionSeconds: z.number().int(),
});
export type Playback = z.infer<typeof playbackSchema>;

/**
 * How far into a video a saved position must be before we bother offering a resume — a couple of
 * seconds in is not worth a "Resume" prompt, and it keeps the very start clean.
 */
export const MIN_RESUME_SECONDS = 5;
