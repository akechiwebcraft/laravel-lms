import { describe, expect, it } from 'vitest';
import { clockToMinutes, createTimetableEntrySchema, minutesToClock } from './timetable.schema';

describe('createTimetableEntrySchema', () => {
  const base = { title: 'Algebra', day: 'MON' as const, startMinute: 540, endMinute: 630 };

  it('accepts a valid weekly slot', () => {
    const p = createTimetableEntrySchema.parse({ ...base, location: 'Room 204' });
    expect(p.startMinute).toBe(540);
    expect(p.location).toBe('Room 204');
  });

  it('rejects an end at or before the start', () => {
    expect(createTimetableEntrySchema.safeParse({ ...base, endMinute: 540 }).success).toBe(false);
    expect(createTimetableEntrySchema.safeParse({ ...base, startMinute: 700, endMinute: 630 }).success).toBe(
      false,
    );
  });

  it('rejects out-of-range minutes, an unknown day, and an empty title', () => {
    expect(createTimetableEntrySchema.safeParse({ ...base, startMinute: -1 }).success).toBe(false);
    expect(createTimetableEntrySchema.safeParse({ ...base, endMinute: 1441 }).success).toBe(false);
    expect(createTimetableEntrySchema.safeParse({ ...base, day: 'FUNDAY' }).success).toBe(false);
    expect(createTimetableEntrySchema.safeParse({ ...base, title: '   ' }).success).toBe(false);
  });
});

describe('clock helpers', () => {
  it('round-trips minutes ↔ HH:MM', () => {
    expect(minutesToClock(540)).toBe('09:00');
    expect(minutesToClock(630)).toBe('10:30');
    expect(minutesToClock(0)).toBe('00:00');
    expect(clockToMinutes('09:00')).toBe(540);
    expect(clockToMinutes('23:59')).toBe(1439);
  });

  it('rejects malformed or out-of-range clock strings', () => {
    expect(clockToMinutes('24:00')).toBeNull();
    expect(clockToMinutes('9:60')).toBeNull();
    expect(clockToMinutes('nine')).toBeNull();
    expect(clockToMinutes('')).toBeNull();
  });
});
