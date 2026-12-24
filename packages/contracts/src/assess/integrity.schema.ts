import { z } from 'zod';

/**
 * Attempt integrity signals (E28).
 *
 * What this is not, first, because the word "proctoring" carries a lot of freight: there is no
 * camera here, no face matching, and nothing that decides anybody cheated. It is a log of things
 * a cooperating browser can honestly observe — the window lost focus, text was pasted, full
 * screen was left — surfaced to a **human marker** as signals to weigh.
 *
 * The rules that follow from that, and are enforced rather than merely intended:
 *
 *  1. **Nothing is automatic.** No event ends a sitting, voids an attempt or changes a mark.
 *  2. **The client is the source.** A dropped connection and a switched tab look the same from
 *     here, so this is evidence of what one browser reported, never proof of what a person did.
 *     The screen says so in as many words.
 *  3. **Volume is the signal, not any single event.** One blur is somebody's phone ringing.
 */

export const attemptEventKindSchema = z.enum([
  'BLURRED',
  'FOCUSED',
  'PASTED',
  'COPIED',
  'FULLSCREEN_EXITED',
  'RESUMED',
]);
export type AttemptEventKind = z.infer<typeof attemptEventKindSchema>;

/** One batch may carry this many events. A client reporting more is looping, not observing. */
export const MAX_EVENTS_PER_BATCH = 50;

export const reportAttemptEventsSchema = z.object({
  events: z
    .array(
      z.object({
        kind: attemptEventKindSchema,
        occurredAt: z.string().datetime(),
      }),
    )
    .min(1)
    .max(MAX_EVENTS_PER_BATCH),
});
export type ReportAttemptEventsDto = z.infer<typeof reportAttemptEventsSchema>;

export const attemptIntegritySchema = z.object({
  attemptId: z.string().uuid(),
  /** Counts per kind. A marker reads the shape of a sitting, not a list of a hundred blurs. */
  counts: z.record(attemptEventKindSchema, z.number().int().nonnegative()),
  /** How long the window was away, in seconds, summed across every blur that was returned from. */
  awaySeconds: z.number().int().nonnegative(),
  first: z.string().datetime().nullable(),
  last: z.string().datetime().nullable(),
  total: z.number().int().nonnegative(),
});
export type AttemptIntegrity = z.infer<typeof attemptIntegritySchema>;

/**
 * Summarise a sitting's events.
 *
 * `awaySeconds` pairs each BLURRED with the next FOCUSED. A blur that never comes back — the
 * candidate closed the tab, or the sitting ended — contributes **nothing** rather than counting
 * to the end of time: the honest reading of "they left and did not return" is the submission
 * time, which the attempt already records.
 */
export function summariseIntegrity(
  attemptId: string,
  events: { kind: AttemptEventKind; occurredAt: string }[],
): AttemptIntegrity {
  const ordered = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const counts: Partial<Record<AttemptEventKind, number>> = {};
  let awayMs = 0;
  let blurredAt: number | null = null;

  for (const event of ordered) {
    counts[event.kind] = (counts[event.kind] ?? 0) + 1;
    const at = new Date(event.occurredAt).getTime();
    if (event.kind === 'BLURRED') blurredAt = at;
    if (event.kind === 'FOCUSED' && blurredAt !== null) {
      awayMs += Math.max(0, at - blurredAt);
      blurredAt = null;
    }
  }

  return {
    attemptId,
    counts,
    awaySeconds: Math.round(awayMs / 1000),
    first: ordered[0]?.occurredAt ?? null,
    last: ordered[ordered.length - 1]?.occurredAt ?? null,
    total: ordered.length,
  };
}
