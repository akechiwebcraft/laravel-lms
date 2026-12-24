import { z } from 'zod';

/**
 * Money is an integer count of minor units plus an explicit ISO-4217 code.
 *
 * Floats cannot represent 0.1 exactly, so `0.1 + 0.2 !== 0.3`, and a fee ledger that
 * drifts by a paisa per transaction is a reconciliation problem that surfaces months
 * later. An amount without a currency is not an amount — a tenant in India and one in
 * the UAE both say "1000" and mean different things.
 */

export const currencySchema = z
  .string()
  .length(3)
  .regex(/^[A-Z]{3}$/, 'Currency must be an ISO-4217 code such as INR');

export const moneySchema = z.object({
  amountMinor: z.number().int(),
  currency: currencySchema,
});

export type Money = z.infer<typeof moneySchema>;

/** Minor units per major unit. Not every currency is 100. */
const MINOR_UNITS: Record<string, number> = {
  INR: 100,
  USD: 100,
  EUR: 100,
  GBP: 100,
  AED: 100,
  JPY: 1, // no subunit in practice
  KWD: 1000,
  BHD: 1000,
  OMR: 1000,
};

export function minorUnitsFor(currency: string): number {
  return MINOR_UNITS[currency] ?? 100;
}

export function money(amountMinor: number, currency: string): Money {
  return { amountMinor: Math.round(amountMinor), currency };
}

export function fromMajor(amount: number, currency: string): Money {
  return { amountMinor: Math.round(amount * minorUnitsFor(currency)), currency };
}

export function toMajor(value: Money): number {
  return value.amountMinor / minorUnitsFor(value.currency);
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    // Silently coercing here would invent an exchange rate. Rates belong in a rates
    // table with a timestamp, never implied by an arithmetic helper.
    throw new Error(`Cannot combine ${a.currency} and ${b.currency} without an explicit exchange rate`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { amountMinor: a.amountMinor + b.amountMinor, currency: a.currency };
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { amountMinor: a.amountMinor - b.amountMinor, currency: a.currency };
}

export function multiply(value: Money, factor: number): Money {
  return { amountMinor: Math.round(value.amountMinor * factor), currency: value.currency };
}

/**
 * Split an amount into n parts with no lost or invented units — the remainder is
 * distributed one minor unit at a time. Used for fee installments: three ways on
 * ₹1000.00 yields 333.34 / 333.33 / 333.33, not three lots of 333.33 and a missing paisa.
 */
export function allocate(value: Money, parts: number): Money[] {
  if (parts < 1) throw new Error('Cannot allocate into fewer than one part');
  const base = Math.floor(value.amountMinor / parts);
  const remainder = value.amountMinor - base * parts;
  return Array.from({ length: parts }, (_, index) => ({
    amountMinor: base + (index < remainder ? 1 : 0),
    currency: value.currency,
  }));
}

export function format(value: Money, locale = 'en-IN'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: value.currency }).format(
    toMajor(value),
  );
}
