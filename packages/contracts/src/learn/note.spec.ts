import { describe, it, expect } from 'vitest';
import { createNoteSchema, formatTimestamp, updateNoteSchema } from './note.schema';

describe('createNoteSchema', () => {
  it('trims the body and accepts an optional timestamp', () => {
    const parsed = createNoteSchema.parse({ body: '  hello  ', timestampSeconds: 42 });
    expect(parsed.body).toBe('hello');
    expect(parsed.timestampSeconds).toBe(42);
  });

  it('rejects an empty body', () => {
    expect(createNoteSchema.safeParse({ body: '   ' }).success).toBe(false);
  });

  it('rejects a negative or fractional timestamp', () => {
    expect(createNoteSchema.safeParse({ body: 'x', timestampSeconds: -1 }).success).toBe(false);
    expect(createNoteSchema.safeParse({ body: 'x', timestampSeconds: 1.5 }).success).toBe(false);
  });

  it('allows a null or omitted timestamp', () => {
    expect(createNoteSchema.parse({ body: 'x' }).timestampSeconds).toBeUndefined();
    expect(createNoteSchema.parse({ body: 'x', timestampSeconds: null }).timestampSeconds).toBeNull();
  });
});

describe('updateNoteSchema', () => {
  it('requires at least one field', () => {
    expect(updateNoteSchema.safeParse({}).success).toBe(false);
  });

  it('allows clearing the timestamp to null', () => {
    expect(updateNoteSchema.parse({ timestampSeconds: null }).timestampSeconds).toBeNull();
  });
});

describe('formatTimestamp', () => {
  it('formats under an hour as M:SS', () => {
    expect(formatTimestamp(0)).toBe('0:00');
    expect(formatTimestamp(5)).toBe('0:05');
    expect(formatTimestamp(65)).toBe('1:05');
    expect(formatTimestamp(600)).toBe('10:00');
  });

  it('formats an hour or more as H:MM:SS', () => {
    expect(formatTimestamp(3661)).toBe('1:01:01');
  });

  it('floors fractional seconds and clamps negatives', () => {
    expect(formatTimestamp(9.9)).toBe('0:09');
    expect(formatTimestamp(-5)).toBe('0:00');
  });
});
