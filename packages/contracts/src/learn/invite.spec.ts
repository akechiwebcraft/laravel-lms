import { describe, it, expect } from 'vitest';
import { createInviteCodeSchema, normalizeInviteCode, redeemInviteSchema } from './invite.schema';

describe('createInviteCodeSchema', () => {
  it('accepts an empty payload (unlimited, no expiry)', () => {
    const parsed = createInviteCodeSchema.parse({});
    expect(parsed.maxUses).toBeUndefined();
    expect(parsed.expiresAt).toBeUndefined();
  });

  it('accepts a positive maxUses and an ISO expiry', () => {
    const parsed = createInviteCodeSchema.parse({ maxUses: 30, expiresAt: '2027-01-01T00:00:00.000Z' });
    expect(parsed.maxUses).toBe(30);
  });

  it('rejects a non-positive maxUses and a non-ISO expiry', () => {
    expect(createInviteCodeSchema.safeParse({ maxUses: 0 }).success).toBe(false);
    expect(createInviteCodeSchema.safeParse({ expiresAt: 'next tuesday' }).success).toBe(false);
  });
});

describe('normalizeInviteCode', () => {
  it('uppercases and strips spaces and dashes', () => {
    expect(normalizeInviteCode(' ab-cd ef ')).toBe('ABCDEF');
  });
});

describe('redeemInviteSchema', () => {
  it('normalises the submitted code', () => {
    expect(redeemInviteSchema.parse({ code: ' abcd-2345 ' }).code).toBe('ABCD2345');
  });

  it('rejects a code that is too short', () => {
    expect(redeemInviteSchema.safeParse({ code: 'ab' }).success).toBe(false);
  });
});
