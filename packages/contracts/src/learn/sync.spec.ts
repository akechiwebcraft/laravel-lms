import { describe, expect, it } from 'vitest';
import {
  MAX_SYNC_EVENTS,
  progressEventSchema,
  progressEventTarget,
  syncProgressSchema,
  syncProgressResultSchema,
} from './sync.schema';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const lesson = (over: Record<string, unknown> = {}) => ({
  kind: 'lesson',
  eventId: uuid(1),
  occurredAt: '2026-07-26T10:00:00.000Z',
  lessonId: uuid(2),
  completed: true,
  ...over,
});
const position = (over: Record<string, unknown> = {}) => ({
  kind: 'position',
  eventId: uuid(3),
  occurredAt: '2026-07-26T10:00:00.000Z',
  mediaId: uuid(4),
  positionSeconds: 42,
  ...over,
});

describe('progressEventSchema', () => {
  it('accepts both event kinds', () => {
    expect(progressEventSchema.parse(lesson()).kind).toBe('lesson');
    expect(progressEventSchema.parse(position()).kind).toBe('position');
  });

  it('requires a client-minted event id and a real timestamp', () => {
    expect(progressEventSchema.safeParse(lesson({ eventId: 'not-a-uuid' })).success).toBe(false);
    expect(progressEventSchema.safeParse(lesson({ occurredAt: 'yesterday' })).success).toBe(false);
  });

  it('rejects a negative or fractional position', () => {
    expect(progressEventSchema.safeParse(position({ positionSeconds: -1 })).success).toBe(false);
    expect(progressEventSchema.safeParse(position({ positionSeconds: 1.5 })).success).toBe(false);
  });

  it('will not let an unknown kind through the union', () => {
    expect(progressEventSchema.safeParse({ ...lesson(), kind: 'quiz' }).success).toBe(false);
  });
});

describe('syncProgressSchema', () => {
  it('rejects an empty batch and one over the cap', () => {
    expect(syncProgressSchema.safeParse({ events: [] }).success).toBe(false);
    const over = Array.from({ length: MAX_SYNC_EVENTS + 1 }, (_, i) => lesson({ eventId: uuid(100 + i) }));
    expect(syncProgressSchema.safeParse({ events: over }).success).toBe(false);
  });

  it('accepts a full batch at the cap', () => {
    const full = Array.from({ length: MAX_SYNC_EVENTS }, (_, i) => lesson({ eventId: uuid(100 + i) }));
    expect(syncProgressSchema.parse({ events: full }).events).toHaveLength(MAX_SYNC_EVENTS);
  });
});

describe('progressEventTarget', () => {
  it('collapses two writes to the same lesson onto one key', () => {
    const a = progressEventSchema.parse(lesson({ eventId: uuid(5), completed: true }));
    const b = progressEventSchema.parse(lesson({ eventId: uuid(6), completed: false }));
    expect(progressEventTarget(a)).toBe(progressEventTarget(b));
  });

  it('keeps a lesson and a video apart even if the ids collide', () => {
    const a = progressEventSchema.parse(lesson({ lessonId: uuid(9) }));
    const b = progressEventSchema.parse(position({ mediaId: uuid(9) }));
    expect(progressEventTarget(a)).not.toBe(progressEventTarget(b));
  });
});

describe('syncProgressResultSchema', () => {
  it('reports an outcome per event with the counts alongside', () => {
    const parsed = syncProgressResultSchema.parse({
      results: [
        { eventId: uuid(1), outcome: 'applied', reason: null },
        { eventId: uuid(2), outcome: 'rejected', reason: 'Lesson not found' },
      ],
      applied: 1,
      superseded: 0,
      rejected: 1,
    });
    expect(parsed.results).toHaveLength(2);
  });

  it('rejects an outcome outside the three terminal states', () => {
    const bad = {
      results: [{ eventId: uuid(1), outcome: 'retry', reason: null }],
      applied: 0,
      superseded: 0,
      rejected: 0,
    };
    expect(syncProgressResultSchema.safeParse(bad).success).toBe(false);
  });
});
