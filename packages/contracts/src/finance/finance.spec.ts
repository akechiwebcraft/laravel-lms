import { describe, it, expect } from 'vitest';
import {
  createInvoiceSchema,
  invoiceNumber,
  invoiceStatusFor,
  invoiceTotalMinor,
  outstandingMinor,
  invoiceTotals,
  discountAmountMinor,
  couponBlocker,
  ageingBucketFor,
} from './finance.schema';

/**
 * Money arithmetic, in integer minor units. Every case here is one a bookkeeper would check:
 * what is owed, what a refund does to it, and what the invoice then says it is.
 */

describe('invoiceTotalMinor', () => {
  it('sums lines by quantity', () => {
    expect(
      invoiceTotalMinor([
        { amountMinor: 50_000, quantity: 2 },
        { amountMinor: 1_500, quantity: 1 },
      ]),
    ).toBe(101_500);
  });

  it('handles a credit line without turning into a float', () => {
    expect(
      invoiceTotalMinor([
        { amountMinor: 50_000, quantity: 1 },
        { amountMinor: -5_000, quantity: 1 },
      ]),
    ).toBe(45_000);
  });
});

describe('outstandingMinor', () => {
  it('is what is left after payments', () => {
    expect(outstandingMinor(100_000, 40_000, 0)).toBe(60_000);
    expect(outstandingMinor(100_000, 100_000, 0)).toBe(0);
  });

  it('puts a refund back on the balance — returned money is not paid money', () => {
    expect(outstandingMinor(100_000, 100_000, 30_000)).toBe(30_000);
  });

  it('never goes below zero, however much was overpaid', () => {
    expect(outstandingMinor(100_000, 150_000, 0)).toBe(0);
  });
});

describe('invoiceStatusFor', () => {
  const base = {
    totalMinor: 100_000,
    paidMinor: 0,
    refundedMinor: 0,
    dueAt: null,
    now: new Date('2026-08-01'),
  };

  it('follows the money once an invoice is issued', () => {
    expect(invoiceStatusFor({ ...base, current: 'ISSUED' })).toBe('ISSUED');
    expect(invoiceStatusFor({ ...base, current: 'ISSUED', paidMinor: 40_000 })).toBe('PART_PAID');
    expect(invoiceStatusFor({ ...base, current: 'ISSUED', paidMinor: 100_000 })).toBe('PAID');
  });

  it('reopens a paid invoice that has been refunded', () => {
    expect(invoiceStatusFor({ ...base, current: 'PAID', paidMinor: 100_000, refundedMinor: 100_000 })).toBe(
      'PART_PAID',
    );
  });

  it('goes overdue only while nothing has been paid', () => {
    const overdue = { ...base, dueAt: new Date('2026-07-01'), now: new Date('2026-08-01') };
    expect(invoiceStatusFor({ ...overdue, current: 'ISSUED' })).toBe('OVERDUE');
    // Part-paid says more than overdue does: somebody is paying.
    expect(invoiceStatusFor({ ...overdue, current: 'ISSUED', paidMinor: 10_000 })).toBe('PART_PAID');
  });

  it('leaves the two states a person chose alone', () => {
    expect(invoiceStatusFor({ ...base, current: 'VOID', paidMinor: 100_000 })).toBe('VOID');
    expect(invoiceStatusFor({ ...base, current: 'DRAFT' })).toBe('DRAFT');
  });
});

describe('invoiceNumber', () => {
  it('is padded, sequential and readable down a phone line', () => {
    expect(invoiceNumber(2026, 42)).toBe('INV-2026-000042');
    expect(invoiceNumber(2026, 1_000_000)).toBe('INV-2026-1000000');
  });
});

describe('createInvoiceSchema', () => {
  const base = { userId: '11111111-1111-4111-8111-111111111111' };

  it('requires at least one line — an invoice with no lines has no total', () => {
    expect(createInvoiceSchema.safeParse({ ...base, lines: [] }).success).toBe(false);
  });

  it('takes amounts as integers only', () => {
    expect(
      createInvoiceSchema.safeParse({ ...base, lines: [{ description: 'Tuition', amountMinor: 500.5 }] })
        .success,
    ).toBe(false);
    expect(
      createInvoiceSchema.safeParse({ ...base, lines: [{ description: 'Tuition', amountMinor: 50_000 }] })
        .success,
    ).toBe(true);
  });
});

/**
 * FR-FIN-2. Two properties matter more than any single figure: discounts come off *before* tax,
 * and an invoice-level discount is split across lines without losing a minor unit.
 */
describe('invoiceTotals', () => {
  const line = (amountMinor: number, taxBasisPoints = 0, quantity = 1) => ({
    amountMinor,
    quantity,
    taxBasisPoints,
  });

  it('taxes each line at its own rate', () => {
    // Tuition exempt, materials at 18%.
    const totals = invoiceTotals([line(100_000), line(10_000, 1800)], []);
    expect(totals.subtotalMinor).toBe(110_000);
    expect(totals.taxMinor).toBe(1_800);
    expect(totals.totalMinor).toBe(111_800);
  });

  it('takes the discount off before tax, not after', () => {
    const totals = invoiceTotals([line(100_000, 1800)], [{ amountMinor: 10_000 }]);
    expect(totals.taxableMinor).toBe(90_000);
    // 18% of 90,000, not of 100,000 — taxing the undiscounted amount overcharges the learner.
    expect(totals.taxMinor).toBe(16_200);
    expect(totals.totalMinor).toBe(106_200);
  });

  it('spreads an invoice-level discount in proportion, and loses nothing to rounding', () => {
    // Three lines that do not divide evenly: 1 + 1 + 1 against a discount of 100.
    const totals = invoiceTotals([line(1), line(1), line(1)], [{ amountMinor: 100 }]);
    // Capped at the subtotal — a discount never makes an invoice negative.
    expect(totals.discountMinor).toBe(3);
    expect(totals.lines.reduce((sum, entry) => sum + entry.discountMinor, 0)).toBe(3);

    const awkward = invoiceTotals([line(333), line(333), line(334)], [{ amountMinor: 100 }]);
    expect(awkward.lines.reduce((sum, entry) => sum + entry.discountMinor, 0)).toBe(100);
    // The remainder goes to the largest line rather than evaporating.
    expect(awkward.lines[2]?.discountMinor).toBeGreaterThanOrEqual(awkward.lines[0]?.discountMinor ?? 0);
  });

  it('does not let a discount cut the tax on a line it should not have touched', () => {
    // Half exempt, half standard-rated: a discount that all landed on the exempt line would
    // leave the tax untouched, and one that all landed on the taxed line would wipe it out.
    const totals = invoiceTotals([line(50_000), line(50_000, 2000)], [{ amountMinor: 20_000 }]);
    expect(totals.lines[0]?.discountMinor).toBe(10_000);
    expect(totals.lines[1]?.discountMinor).toBe(10_000);
    expect(totals.taxMinor).toBe(8_000);
  });

  it('is the plain sum when there is neither tax nor discount', () => {
    const totals = invoiceTotals([line(2_500, 0, 4)], []);
    expect(totals.totalMinor).toBe(10_000);
    expect(totals.discountMinor).toBe(0);
    expect(totals.taxMinor).toBe(0);
  });
});

describe('discountAmountMinor', () => {
  it('takes a percentage or a fixed amount, and never more than the bill', () => {
    expect(discountAmountMinor({ percentOff: 25 }, 100_000)).toBe(25_000);
    expect(discountAmountMinor({ amountOffMinor: 5_000 }, 100_000)).toBe(5_000);
    expect(discountAmountMinor({ amountOffMinor: 500_000 }, 100_000)).toBe(100_000);
  });

  it('is nothing when the rule says nothing', () => {
    expect(discountAmountMinor({}, 100_000)).toBe(0);
  });
});

describe('couponBlocker', () => {
  const base = {
    isActive: true,
    startsAt: null,
    endsAt: null,
    maxRedemptions: null,
    redeemedCount: 0,
    currency: 'INR',
  };
  const now = new Date('2026-07-27T00:00:00.000Z');

  it('lets a live coupon through', () => {
    expect(couponBlocker(base, 'INR', now)).toBeNull();
  });

  it('names the reason it cannot be used', () => {
    expect(couponBlocker({ ...base, isActive: false }, 'INR', now)).toMatch(/no longer active/);
    expect(couponBlocker({ ...base, endsAt: new Date('2026-07-01') }, 'INR', now)).toMatch(/expired/);
    expect(couponBlocker({ ...base, startsAt: new Date('2026-08-01') }, 'INR', now)).toMatch(/not valid yet/);
    expect(couponBlocker({ ...base, maxRedemptions: 5, redeemedCount: 5 }, 'INR', now)).toMatch(
      /fully redeemed/,
    );
  });

  it('refuses a coupon in another currency rather than converting it at some invented rate', () => {
    expect(couponBlocker(base, 'USD', now)).toMatch(/different currency/);
  });
});

// FR-FIN-5.
describe('ageingBucketFor', () => {
  const now = new Date('2026-07-27T12:00:00.000Z');

  it('buckets by days past the due date', () => {
    expect(ageingBucketFor(new Date('2026-07-28'), now)).toBe('CURRENT');
    expect(ageingBucketFor(new Date('2026-07-20'), now)).toBe('DAYS_1_30');
    expect(ageingBucketFor(new Date('2026-06-20'), now)).toBe('DAYS_31_60');
    expect(ageingBucketFor(new Date('2026-05-20'), now)).toBe('DAYS_61_90');
    expect(ageingBucketFor(new Date('2026-01-20'), now)).toBe('DAYS_90_PLUS');
  });

  it('treats an invoice with no due date as current — nothing has been missed', () => {
    expect(ageingBucketFor(null, now)).toBe('CURRENT');
  });
});
