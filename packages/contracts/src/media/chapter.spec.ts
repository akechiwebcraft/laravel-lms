import { describe, expect, it } from 'vitest';
import { createChapterSchema, formatChapterTime, MAX_CHAPTER_SECONDS, parseTimecode } from './chapter.schema';

describe('parseTimecode', () => {
  it('parses seconds, m:ss and h:mm:ss', () => {
    expect(parseTimecode('90')).toBe(90);
    expect(parseTimecode('1:30')).toBe(90);
    expect(parseTimecode('1:02:03')).toBe(3723);
    expect(parseTimecode('0:00')).toBe(0);
  });

  it('rejects nonsense, out-of-range parts, and overly large values', () => {
    expect(parseTimecode('')).toBeNull();
    expect(parseTimecode('abc')).toBeNull();
    expect(parseTimecode('1:60')).toBeNull(); // 60 seconds is not a valid timecode part
    expect(parseTimecode('1:2:3:4')).toBeNull();
    expect(parseTimecode(String(MAX_CHAPTER_SECONDS + 1))).toBeNull();
  });
});

describe('formatChapterTime', () => {
  it('renders m:ss under an hour and h:mm:ss past it', () => {
    expect(formatChapterTime(0)).toBe('0:00');
    expect(formatChapterTime(90)).toBe('1:30');
    expect(formatChapterTime(3723)).toBe('1:02:03');
  });

  it('round-trips with parseTimecode', () => {
    for (const s of [0, 5, 65, 600, 3661]) {
      expect(parseTimecode(formatChapterTime(s))).toBe(s);
    }
  });
});

describe('createChapterSchema', () => {
  it('accepts a title and a whole-second offset', () => {
    expect(createChapterSchema.parse({ title: '  Intro  ', startSeconds: 30 })).toEqual({
      title: 'Intro',
      startSeconds: 30,
    });
  });

  it('rejects an empty title, a negative or fractional offset, and an out-of-range offset', () => {
    expect(createChapterSchema.safeParse({ title: '', startSeconds: 0 }).success).toBe(false);
    expect(createChapterSchema.safeParse({ title: 'x', startSeconds: -1 }).success).toBe(false);
    expect(createChapterSchema.safeParse({ title: 'x', startSeconds: 1.5 }).success).toBe(false);
    expect(createChapterSchema.safeParse({ title: 'x', startSeconds: MAX_CHAPTER_SECONDS + 1 }).success).toBe(
      false,
    );
  });
});
