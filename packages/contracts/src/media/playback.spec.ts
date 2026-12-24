import { describe, expect, it } from 'vitest';
import { MAX_PLAYBACK_SECONDS, MIN_RESUME_SECONDS, savePlaybackSchema } from './playback.schema';

describe('savePlaybackSchema', () => {
  it('accepts a whole-second position at or after zero', () => {
    expect(savePlaybackSchema.parse({ positionSeconds: 0 }).positionSeconds).toBe(0);
    expect(savePlaybackSchema.parse({ positionSeconds: 125 }).positionSeconds).toBe(125);
  });

  it('rejects a negative, fractional, or out-of-range position', () => {
    expect(savePlaybackSchema.safeParse({ positionSeconds: -1 }).success).toBe(false);
    expect(savePlaybackSchema.safeParse({ positionSeconds: 1.5 }).success).toBe(false);
    expect(savePlaybackSchema.safeParse({ positionSeconds: MAX_PLAYBACK_SECONDS + 1 }).success).toBe(false);
  });

  it('keeps the resume threshold below the cap (a sane window to offer a resume)', () => {
    expect(MIN_RESUME_SECONDS).toBeGreaterThan(0);
    expect(MIN_RESUME_SECONDS).toBeLessThan(MAX_PLAYBACK_SECONDS);
  });
});
