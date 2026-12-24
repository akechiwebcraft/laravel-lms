import { describe, it, expect } from 'vitest';
import { assignBatchMemberSchema, createBatchSchema, updateBatchSchema } from './batch.schema';

describe('createBatchSchema', () => {
  it('accepts a name with optional code and capacity', () => {
    const parsed = createBatchSchema.parse({ name: '  Section A  ', code: 'A1', capacity: 30 });
    expect(parsed.name).toBe('Section A'); // trimmed
    expect(parsed.code).toBe('A1');
    expect(parsed.capacity).toBe(30);
  });

  it('rejects an empty name', () => {
    expect(createBatchSchema.safeParse({ name: '   ' }).success).toBe(false);
  });

  it('rejects a zero or negative capacity', () => {
    expect(createBatchSchema.safeParse({ name: 'X', capacity: 0 }).success).toBe(false);
    expect(createBatchSchema.safeParse({ name: 'X', capacity: -5 }).success).toBe(false);
  });

  it('allows an omitted or null code and capacity', () => {
    expect(createBatchSchema.parse({ name: 'X' }).capacity).toBeUndefined();
    expect(createBatchSchema.parse({ name: 'X', code: null, capacity: null }).code).toBeNull();
  });
});

describe('updateBatchSchema', () => {
  it('requires at least one field to change', () => {
    expect(updateBatchSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a single field, including clearing code/capacity to null', () => {
    expect(updateBatchSchema.parse({ status: 'ARCHIVED' }).status).toBe('ARCHIVED');
    expect(updateBatchSchema.parse({ code: null }).code).toBeNull();
  });

  it('rejects an unknown status', () => {
    expect(updateBatchSchema.safeParse({ status: 'PAUSED' }).success).toBe(false);
  });
});

describe('assignBatchMemberSchema', () => {
  it('requires a uuid enrollmentId', () => {
    expect(assignBatchMemberSchema.safeParse({ enrollmentId: 'not-a-uuid' }).success).toBe(false);
    expect(
      assignBatchMemberSchema.safeParse({ enrollmentId: '11111111-1111-1111-1111-111111111111' }).success,
    ).toBe(true);
  });
});
