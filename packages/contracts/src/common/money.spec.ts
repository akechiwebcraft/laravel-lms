import { describe, expect, it } from 'vitest';
import { add, allocate, fromMajor, money, multiply, subtract, toMajor } from './money';

describe('money', () => {
  it('converts major to minor units', () => {
    expect(fromMajor(1000, 'INR')).toEqual({ amountMinor: 100000, currency: 'INR' });
  });

  it('respects currencies without 100 minor units', () => {
    expect(fromMajor(1, 'KWD')).toEqual({ amountMinor: 1000, currency: 'KWD' });
    expect(fromMajor(500, 'JPY')).toEqual({ amountMinor: 500, currency: 'JPY' });
  });

  it('round-trips through major units', () => {
    expect(toMajor(money(123456, 'INR'))).toBe(1234.56);
  });

  it('adds and subtracts', () => {
    expect(add(money(100, 'INR'), money(250, 'INR'))).toEqual({ amountMinor: 350, currency: 'INR' });
    expect(subtract(money(500, 'INR'), money(150, 'INR'))).toEqual({ amountMinor: 350, currency: 'INR' });
  });

  it('refuses to combine currencies without a rate', () => {
    expect(() => add(money(100, 'INR'), money(100, 'USD'))).toThrow(/exchange rate/);
  });

  it('rounds multiplication to whole minor units', () => {
    // 18% GST on ₹99.99
    expect(multiply(money(9999, 'INR'), 0.18)).toEqual({ amountMinor: 1800, currency: 'INR' });
  });

  describe('allocate', () => {
    it('loses nothing when splitting unevenly', () => {
      const parts = allocate(money(100000, 'INR'), 3);
      expect(parts.map((p) => p.amountMinor)).toEqual([33334, 33333, 33333]);
      expect(parts.reduce((sum, p) => sum + p.amountMinor, 0)).toBe(100000);
    });

    it('splits evenly when it divides cleanly', () => {
      expect(allocate(money(1200, 'INR'), 4).map((p) => p.amountMinor)).toEqual([300, 300, 300, 300]);
    });

    it('handles a single part', () => {
      expect(allocate(money(999, 'INR'), 1)).toEqual([{ amountMinor: 999, currency: 'INR' }]);
    });

    it('rejects a non-positive part count', () => {
      expect(() => allocate(money(100, 'INR'), 0)).toThrow();
    });
  });
});
