import { describe, it, expect } from 'vitest';
import { attemptDeadline, isAnswered, remainingSeconds, saveAnswersSchema } from './attempt.schema';

/**
 * The clock arithmetic is the load-bearing part: a candidate is told how long they have left, and
 * the same functions decide when the server stops accepting their work. If the two disagreed, the
 * countdown would be a promise the server does not keep.
 */

const START = new Date('2026-08-01T09:00:00.000Z');

describe('attemptDeadline', () => {
  it('is the time limit from the moment the sitting started', () => {
    expect(attemptDeadline(START, 60, null)?.toISOString()).toBe('2026-08-01T10:00:00.000Z');
  });

  it('never runs past the paper’s own closing time', () => {
    const closes = new Date('2026-08-01T09:10:00.000Z');
    // A paper closing in ten minutes does not grant a sixty-minute sitting.
    expect(attemptDeadline(START, 60, closes)?.toISOString()).toBe('2026-08-01T09:10:00.000Z');
  });

  it('keeps the time limit when the paper closes later', () => {
    const closes = new Date('2026-08-01T18:00:00.000Z');
    expect(attemptDeadline(START, 60, closes)?.toISOString()).toBe('2026-08-01T10:00:00.000Z');
  });

  it('falls back to whichever end exists, and is null when neither does', () => {
    const closes = new Date('2026-08-01T12:00:00.000Z');
    expect(attemptDeadline(START, null, closes)?.toISOString()).toBe('2026-08-01T12:00:00.000Z');
    expect(attemptDeadline(START, null, null)).toBeNull();
  });
});

describe('remainingSeconds', () => {
  it('counts down and floors, so a partial second is not rounded into existence', () => {
    const deadline = new Date('2026-08-01T09:01:30.500Z');
    expect(remainingSeconds(deadline, START)).toBe(90);
  });

  it('is zero once past, never negative — zero is what means "over"', () => {
    const deadline = new Date('2026-08-01T08:00:00.000Z');
    expect(remainingSeconds(deadline, START)).toBe(0);
  });

  it('is null when there is no deadline at all', () => {
    expect(remainingSeconds(null, START)).toBeNull();
  });
});

describe('isAnswered', () => {
  const empty = { selectedOptionIds: [], textAnswer: null, numericAnswer: null };

  it('does not count marking for review, or whitespace, as an answer', () => {
    expect(isAnswered(empty)).toBe(false);
    expect(isAnswered({ ...empty, textAnswer: '   ' })).toBe(false);
  });

  it('counts a chosen option, real text, or a number — including zero', () => {
    expect(isAnswered({ ...empty, selectedOptionIds: ['a'] })).toBe(true);
    expect(isAnswered({ ...empty, textAnswer: 'Paris' })).toBe(true);
    // Zero is a perfectly good numeric answer, and `!value` would have thrown it away.
    expect(isAnswered({ ...empty, numericAnswer: 0 })).toBe(true);
  });
});

describe('saveAnswersSchema', () => {
  const questionId = '11111111-1111-4111-8111-111111111111';

  it('accepts a save that only marks a question for review', () => {
    const parsed = saveAnswersSchema.safeParse({ answers: [{ questionId, markedForReview: true }] });
    expect(parsed.success).toBe(true);
  });

  it('distinguishes clearing an answer from not mentioning it', () => {
    const parsed = saveAnswersSchema.parse({
      answers: [{ questionId, selectedOptionIds: [], textAnswer: null }],
    });
    expect(parsed.answers[0]?.selectedOptionIds).toEqual([]);
    expect(parsed.answers[0]?.textAnswer).toBeNull();
    expect('numericAnswer' in (parsed.answers[0] ?? {})).toBe(false);
  });

  it('refuses an empty batch and an implausibly large one', () => {
    expect(saveAnswersSchema.safeParse({ answers: [] }).success).toBe(false);
    const many = Array.from({ length: 201 }, () => ({ questionId }));
    expect(saveAnswersSchema.safeParse({ answers: many }).success).toBe(false);
  });
});
