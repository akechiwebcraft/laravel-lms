import { describe, it, expect } from 'vitest';
import { toE164Phone, phoneSchema, registerSchema } from './auth.schema';

describe('toE164Phone', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['98765 43210', '+919876543210'],
    ['098765-43210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['(+91) 98765.43210', '+919876543210'],
    ['+447911123456', '+447911123456'],
    ['  6123456789  ', '+916123456789'],
  ])('normalises %j to %j', (input, expected) => {
    expect(toE164Phone(input)).toBe(expected);
  });

  it.each([
    '',
    'abcdefghij',
    '12345',
    '5876543210', // Indian mobiles start 6–9
    '98765432101', // 11 digits without a + code
    '+0123456789', // country codes never start with 0
    '+1234567', // too short for E.164
    '+1234567890123456', // too long for E.164
    '98765abc10',
  ])('rejects %j', (input) => {
    expect(toE164Phone(input)).toBeNull();
  });
});

describe('phoneSchema', () => {
  it('outputs the normalised number', () => {
    expect(phoneSchema.parse('98765 43210')).toBe('+919876543210');
  });

  it('fails with a readable message', () => {
    const result = phoneSchema.safeParse('12345');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/valid mobile number/);
  });
});

describe('registerSchema', () => {
  const base = { email: 'a@b.co', password: 'securepassword12', name: 'Asha', roleKey: 'student' };

  it('requires a phone', () => {
    expect(registerSchema.safeParse(base).success).toBe(false);
  });

  it('accepts and normalises a phone', () => {
    expect(registerSchema.parse({ ...base, phone: '9876543210' }).phone).toBe('+919876543210');
  });
});
