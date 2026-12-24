import { describe, expect, it } from 'vitest';
import { reportAttemptEventsSchema, summariseIntegrity } from './integrity.schema';

const ATTEMPT = '11111111-1111-4111-8111-111111111111';

describe('summarising a sitting', () => {
  it('counts each kind and pairs a blur with the return that follows it', () => {
    const summary = summariseIntegrity(ATTEMPT, [
      { kind: 'BLURRED', occurredAt: '2026-07-28T10:00:00.000Z' },
      { kind: 'FOCUSED', occurredAt: '2026-07-28T10:00:30.000Z' },
      { kind: 'PASTED', occurredAt: '2026-07-28T10:01:00.000Z' },
    ]);
    expect(summary.counts.BLURRED).toBe(1);
    expect(summary.counts.PASTED).toBe(1);
    expect(summary.awaySeconds).toBe(30);
    expect(summary.total).toBe(3);
  });

  it('does not count a blur that never came back as time away forever', () => {
    // They closed the tab, or the sitting ended. The honest reading of "left and did not return"
    // is the submission time, which the attempt already records.
    const summary = summariseIntegrity(ATTEMPT, [
      { kind: 'BLURRED', occurredAt: '2026-07-28T10:00:00.000Z' },
    ]);
    expect(summary.awaySeconds).toBe(0);
    expect(summary.counts.BLURRED).toBe(1);
  });

  it('sums several absences rather than only the last', () => {
    const summary = summariseIntegrity(ATTEMPT, [
      { kind: 'BLURRED', occurredAt: '2026-07-28T10:00:00.000Z' },
      { kind: 'FOCUSED', occurredAt: '2026-07-28T10:00:10.000Z' },
      { kind: 'BLURRED', occurredAt: '2026-07-28T10:05:00.000Z' },
      { kind: 'FOCUSED', occurredAt: '2026-07-28T10:05:20.000Z' },
    ]);
    expect(summary.awaySeconds).toBe(30);
  });

  it('reads events that arrived out of order, because a batched client can send them so', () => {
    const summary = summariseIntegrity(ATTEMPT, [
      { kind: 'FOCUSED', occurredAt: '2026-07-28T10:00:30.000Z' },
      { kind: 'BLURRED', occurredAt: '2026-07-28T10:00:00.000Z' },
    ]);
    expect(summary.awaySeconds).toBe(30);
    expect(summary.first).toBe('2026-07-28T10:00:00.000Z');
  });

  it('is empty rather than wrong for a sitting nothing was reported on', () => {
    const summary = summariseIntegrity(ATTEMPT, []);
    expect(summary).toMatchObject({ total: 0, awaySeconds: 0, first: null, last: null });
  });
});

describe('reporting events', () => {
  it('refuses an empty batch and a batch that is looping rather than observing', () => {
    expect(reportAttemptEventsSchema.safeParse({ events: [] }).success).toBe(false);

    const many = Array.from({ length: 60 }, () => ({
      kind: 'BLURRED' as const,
      occurredAt: '2026-07-28T10:00:00.000Z',
    }));
    expect(reportAttemptEventsSchema.safeParse({ events: many }).success).toBe(false);
  });

  it('refuses a kind the contract does not know', () => {
    expect(
      reportAttemptEventsSchema.safeParse({
        events: [{ kind: 'SCREENSHOT', occurredAt: '2026-07-28T10:00:00.000Z' }],
      }).success,
    ).toBe(false);
  });
});
