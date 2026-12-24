import { z } from 'zod';
import { MAX_PLAYBACK_SECONDS } from '../media/playback.schema';

/**
 * Offline progress replay (E9.8, FR-LRN-8). A learner on a bad connection keeps marking lessons
 * complete and keeps watching video; those writes queue in the browser and are replayed here in
 * one batch when the connection returns.
 *
 * Three properties make the replay safe, and each one is a deliberate shape below:
 *
 * **Ordered.** Every event carries the `occurredAt` of the moment the learner acted, not the
 * moment it reached the server. The server sorts by it, so a queue flushed out of order still
 * converges on what the learner actually did last.
 *
 * **Idempotent.** `eventId` is minted by the client when the action happens, so the same event
 * replayed twice is recognisably the same event. Combined with last-write-wins against the row's
 * own `updatedAt`, replaying an entire batch a second time is a no-op.
 *
 * **Terminal per event.** The response reports an outcome for *every* event the request carried.
 * A client clears each reported event from its queue whatever the outcome — that is what stops a
 * permanently invalid event (a lesson deleted while offline) from wedging the queue forever. Only
 * events with no reported outcome, i.e. a request that never arrived, stay queued.
 */

/** A batch is capped so a long-offline queue arrives in several bounded requests, not one huge one. */
export const MAX_SYNC_EVENTS = 100;

/**
 * How far into the future an event's `occurredAt` may be before it is refused. A client clock set
 * days ahead would otherwise win every last-write-wins comparison for as long as it stayed wrong,
 * pinning the row against every later, correct write.
 */
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

const base = {
  /** Client-minted at the moment of the action; the idempotency key for this event. */
  eventId: z.string().uuid(),
  /** When the learner acted, ISO-8601 — the ordering and last-write-wins key. */
  occurredAt: z.string().datetime(),
};

/** "I marked this lesson complete (or un-complete) at this time." */
export const lessonProgressEventSchema = z.object({
  ...base,
  kind: z.literal('lesson'),
  lessonId: z.string().uuid(),
  completed: z.boolean(),
});

/** "I had watched this far into this video at this time." */
export const playbackPositionEventSchema = z.object({
  ...base,
  kind: z.literal('position'),
  mediaId: z.string().uuid(),
  positionSeconds: z.number().int().min(0).max(MAX_PLAYBACK_SECONDS),
});

export const progressEventSchema = z.discriminatedUnion('kind', [
  lessonProgressEventSchema,
  playbackPositionEventSchema,
]);
export type ProgressEvent = z.infer<typeof progressEventSchema>;
export type LessonProgressEvent = z.infer<typeof lessonProgressEventSchema>;
export type PlaybackPositionEvent = z.infer<typeof playbackPositionEventSchema>;

export const syncProgressSchema = z.object({
  events: z.array(progressEventSchema).min(1).max(MAX_SYNC_EVENTS),
});
export type SyncProgressDto = z.infer<typeof syncProgressSchema>;

/**
 * What happened to one event.
 *
 * - `applied` — written.
 * - `superseded` — deliberately not written, because something newer already stands: a later event
 *   in the same batch for the same target, or a server row updated after the event happened. This
 *   is a success, not a failure; the learner's newest intent is what survives.
 * - `rejected` — will never apply: the lesson is gone, the enrolment ended, the clock was wrong.
 *   `reason` says which, for the log and for support.
 *
 * All three are terminal. The client drops the event either way.
 */
export const syncOutcomeSchema = z.enum(['applied', 'superseded', 'rejected']);
export type SyncOutcome = z.infer<typeof syncOutcomeSchema>;

export const syncEventResultSchema = z.object({
  eventId: z.string().uuid(),
  outcome: syncOutcomeSchema,
  reason: z.string().nullable(),
});
export type SyncEventResult = z.infer<typeof syncEventResultSchema>;

export const syncProgressResultSchema = z.object({
  results: z.array(syncEventResultSchema),
  applied: z.number().int().nonnegative(),
  superseded: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
});
export type SyncProgressResult = z.infer<typeof syncProgressResultSchema>;

/**
 * The target an event writes to. Two events sharing a key are the same learner intent expressed
 * twice, so only the latest of them is worth writing — the earlier ones are `superseded`.
 * Exported because the client collapses its queue with the same rule before sending.
 */
export function progressEventTarget(event: ProgressEvent): string {
  return event.kind === 'lesson' ? `lesson:${event.lessonId}` : `position:${event.mediaId}`;
}
