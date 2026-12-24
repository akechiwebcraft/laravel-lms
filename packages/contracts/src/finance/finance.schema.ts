import { z } from 'zod';
import { currencySchema } from '../common/money';

/**
 * Finance (E18) — what a learner owes an institute, and what they have paid.
 *
 * **Money is integer minor units and an explicit currency** (CLAUDE.md rule 8), exactly as course
 * pricing already is. Nothing here is a float, and nothing is derived from a float.
 *
 * **There is no payment gateway in this slice, and no pretence of one.** FR-FIN-3 names Razorpay
 * and Stripe: real integrations, with webhook reconciliation, idempotency keys and per-tenant
 * credentials. What ships is what an institute can actually operate today — an invoice, and a
 * record of a payment somebody took (cash, a bank transfer, a card machine) with its reference.
 * `method` includes `GATEWAY` as a value the adapter will write, but no code path produces it
 * yet, and a "Pay now" button that opened nothing would be the fabricated capability rule 16
 * forbids.
 *
 * A **credit note** is how a refund is recorded, per FR-FIN-4 — reversing a payment row would
 * destroy the record that money once changed hands, which is the one thing accounting cannot lose.
 */

export const invoiceStatusSchema = z.enum(['DRAFT', 'ISSUED', 'PAID', 'PART_PAID', 'VOID', 'OVERDUE']);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

export const paymentMethodSchema = z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'CHEQUE', 'GATEWAY']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const feePlanIntervalSchema = z.enum(['ONE_OFF', 'MONTHLY', 'TERM']);
export type FeePlanInterval = z.infer<typeof feePlanIntervalSchema>;

export const createFeePlanSchema = z.object({
  name: z.string().min(3).max(160),
  description: z.string().max(2_000).nullish(),
  courseId: z.string().uuid().nullish(),
  /** Integer minor units — paise for INR. */
  amountMinor: z.number().int().min(0),
  currency: currencySchema.default('INR'),
  interval: feePlanIntervalSchema.default('ONE_OFF'),
  /** How many instalments the total is split into. 1 means paid in full. */
  installments: z.number().int().min(1).max(60).default(1),
});

export const updateFeePlanSchema = createFeePlanSchema.partial();

export const createInvoiceSchema = z.object({
  userId: z.string().uuid(),
  feePlanId: z.string().uuid().nullish(),
  courseId: z.string().uuid().nullish(),
  /** Lines are the invoice: the total is their sum, never a number typed twice. */
  lines: z
    .array(
      z.object({
        description: z.string().min(1).max(300),
        amountMinor: z.number().int(),
        quantity: z.number().int().min(1).max(1_000).default(1),
        /** Which rate this line is taxed at (FR-FIN-2). Null is untaxed, not zero-rated-by-default. */
        taxRateId: z.string().uuid().nullish(),
      }),
    )
    .min(1)
    .max(50),
  currency: currencySchema.default('INR'),
  dueAt: z.string().datetime().nullish(),
  notes: z.string().max(2_000).nullish(),
});

export const recordPaymentSchema = z.object({
  amountMinor: z.number().int().min(1),
  method: paymentMethodSchema,
  /** The receipt number, transaction id or cheque number — whatever proves it happened. */
  reference: z.string().max(200).nullish(),
  paidAt: z.string().datetime().nullish(),
  note: z.string().max(1_000).nullish(),
});

export const refundSchema = z.object({
  amountMinor: z.number().int().min(1),
  reason: z.string().min(3).max(500),
});

// ---- tax, coupons and scholarships (FR-FIN-2) ----

export const discountKindSchema = z.enum(['COUPON', 'SCHOLARSHIP', 'MANUAL']);
export type DiscountKind = z.infer<typeof discountKindSchema>;

export const taxRateSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  /** Basis points: 1800 = 18%. Integers all the way down, as money is. */
  basisPoints: z.number().int(),
  registration: z.string().nullable(),
  isArchived: z.boolean(),
});

export const taxRateListSchema = z.object({ items: z.array(taxRateSchema) });

export const writeTaxRateSchema = z.object({
  name: z.string().min(1).max(120),
  basisPoints: z.number().int().min(0).max(10_000),
  registration: z.string().max(60).nullish(),
  isArchived: z.boolean().default(false),
});

/**
 * A discount is a percentage **or** a fixed amount. Both at once has no defensible reading — is it
 * 10% then ₹500, or ₹500 then 10%? — so the shape refuses it rather than picking an order.
 */
const discountValue = {
  percentOff: z.number().int().min(1).max(100).nullish(),
  amountOffMinor: z.number().int().min(1).nullish(),
};

function refineDiscountValue(
  value: { percentOff?: number | null; amountOffMinor?: number | null },
  ctx: z.RefinementCtx,
) {
  const hasPercent = value.percentOff != null;
  const hasAmount = value.amountOffMinor != null;
  if (hasPercent === hasAmount) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['percentOff'],
      message: 'Set either a percentage or a fixed amount, not both and not neither',
    });
  }
}

export const writeCouponSchema = z
  .object({
    code: z.string().min(3).max(40),
    description: z.string().max(500).nullish(),
    ...discountValue,
    currency: currencySchema.default('INR'),
    startsAt: z.string().datetime().nullish(),
    endsAt: z.string().datetime().nullish(),
    maxRedemptions: z.number().int().min(1).max(1_000_000).nullish(),
    isActive: z.boolean().default(true),
  })
  .superRefine(refineDiscountValue);

export const couponSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  description: z.string().nullable(),
  percentOff: z.number().int().nullable(),
  amountOffMinor: z.number().int().nullable(),
  currency: z.string(),
  startsAt: z.string().datetime().nullable(),
  endsAt: z.string().datetime().nullable(),
  maxRedemptions: z.number().int().nullable(),
  redeemedCount: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string().datetime(),
});

export const couponListSchema = z.object({ items: z.array(couponSchema) });

export const writeScholarshipSchema = z
  .object({
    userId: z.string().uuid(),
    name: z.string().min(1).max(160),
    ...discountValue,
    currency: currencySchema.default('INR'),
    courseId: z.string().uuid().nullish(),
    startsAt: z.string().datetime().nullish(),
    endsAt: z.string().datetime().nullish(),
    note: z.string().max(1_000).nullish(),
    isActive: z.boolean().default(true),
  })
  .superRefine(refineDiscountValue);

export const scholarshipSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  learnerName: z.string().nullable(),
  name: z.string(),
  percentOff: z.number().int().nullable(),
  amountOffMinor: z.number().int().nullable(),
  currency: z.string(),
  courseId: z.string().uuid().nullable(),
  courseTitle: z.string().nullable(),
  startsAt: z.string().datetime().nullable(),
  endsAt: z.string().datetime().nullable(),
  note: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: z.string().datetime(),
});

export const scholarshipListSchema = z.object({ items: z.array(scholarshipSchema) });

/**
 * Putting a discount on an invoice. One of three things: a coupon code the learner produced, a
 * scholarship already granted to them, or a one-off the clerk is taking on their own authority —
 * which needs a label, because an unexplained deduction is what an audit asks about first.
 */
export const applyDiscountSchema = z.union([
  z.object({ kind: z.literal('COUPON'), code: z.string().min(1).max(40) }),
  z.object({ kind: z.literal('SCHOLARSHIP'), scholarshipId: z.string().uuid() }),
  z.object({
    kind: z.literal('MANUAL'),
    label: z.string().min(3).max(160),
    amountMinor: z.number().int().min(1),
  }),
]);

export const invoiceDiscountSchema = z.object({
  id: z.string().uuid(),
  kind: discountKindSchema,
  label: z.string(),
  amountMinor: z.number().int(),
  createdAt: z.string().datetime(),
});

// ---- responses ----

export const feePlanSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  courseId: z.string().uuid().nullable(),
  courseTitle: z.string().nullable(),
  amountMinor: z.number().int(),
  currency: z.string(),
  interval: feePlanIntervalSchema,
  installments: z.number().int(),
  createdAt: z.string().datetime(),
});

export const invoiceLineSchema = z.object({
  id: z.string().uuid(),
  description: z.string(),
  amountMinor: z.number().int(),
  quantity: z.number().int(),
  lineTotalMinor: z.number().int(),
  /** The rate's name and basis points as they were when the line was written, never re-read. */
  taxRateName: z.string().nullable(),
  taxBasisPoints: z.number().int(),
  /** This line's share of the invoice discount, and the tax charged after it came off. */
  discountMinor: z.number().int(),
  taxMinor: z.number().int(),
});

export const paymentSchema = z.object({
  id: z.string().uuid(),
  amountMinor: z.number().int(),
  method: paymentMethodSchema,
  reference: z.string().nullable(),
  paidAt: z.string().datetime(),
  note: z.string().nullable(),
});

export const creditNoteSchema = z.object({
  id: z.string().uuid(),
  amountMinor: z.number().int(),
  reason: z.string(),
  issuedAt: z.string().datetime(),
});

export const invoiceSchema = z.object({
  id: z.string().uuid(),
  /** Sequential per institute — an invoice number that skips is a question from an auditor. */
  number: z.string(),
  userId: z.string().uuid(),
  learnerName: z.string().nullable(),
  courseId: z.string().uuid().nullable(),
  courseTitle: z.string().nullable(),
  status: invoiceStatusSchema,
  currency: z.string(),
  /** The lines before anything is taken off or added on. */
  subtotalMinor: z.number().int(),
  /** Everything taken off — coupons, scholarships and one-offs together. */
  discountMinor: z.number().int(),
  /** What tax was charged on: the subtotal after discounts. */
  taxableMinor: z.number().int(),
  taxMinor: z.number().int(),
  /** `subtotal − discount + tax`. Still the sum of the lines, with the rules applied. */
  totalMinor: z.number().int(),
  paidMinor: z.number().int(),
  refundedMinor: z.number().int(),
  /** What is still owed: total − paid + refunded, never below zero. */
  dueMinor: z.number().int(),
  issuedAt: z.string().datetime().nullable(),
  dueAt: z.string().datetime().nullable(),
  notes: z.string().nullable(),
  lines: z.array(invoiceLineSchema),
  discounts: z.array(invoiceDiscountSchema),
  payments: z.array(paymentSchema),
  creditNotes: z.array(creditNoteSchema),
  createdAt: z.string().datetime(),
});

export const invoiceListSchema = z.object({
  items: z.array(invoiceSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  /** Totals over the *filtered* set, so a collections figure always matches what is on screen. */
  summary: z.object({
    billedMinor: z.number().int(),
    collectedMinor: z.number().int(),
    outstandingMinor: z.number().int(),
  }),
});

// ---- reports (FR-FIN-5) ----

/**
 * Ageing buckets, in days past the due date. The boundaries are the ones every ledger uses, and
 * they are fixed rather than configurable because a "60–90" that meant something different at each
 * institute would make the number unreadable to the accountant reading it.
 */
export const AGEING_BUCKETS = [
  { key: 'CURRENT', from: null, to: 0 },
  { key: 'DAYS_1_30', from: 1, to: 30 },
  { key: 'DAYS_31_60', from: 31, to: 60 },
  { key: 'DAYS_61_90', from: 61, to: 90 },
  { key: 'DAYS_90_PLUS', from: 91, to: null },
] as const;

export const ageingBucketSchema = z.enum([
  'CURRENT',
  'DAYS_1_30',
  'DAYS_31_60',
  'DAYS_61_90',
  'DAYS_90_PLUS',
]);
export type AgeingBucket = z.infer<typeof ageingBucketSchema>;

export const ageingRowSchema = z.object({
  userId: z.string().uuid(),
  learnerName: z.string().nullable(),
  /** Owed per bucket, in minor units. Zeroes are kept so the columns line up down the page. */
  buckets: z.record(ageingBucketSchema, z.number().int()),
  outstandingMinor: z.number().int(),
  /** The oldest unpaid invoice's age in days — what a collections call leads with. */
  oldestDays: z.number().int().nullable(),
});

export const collectionsReportSchema = z.object({
  currency: z.string(),
  from: z.string().datetime().nullable(),
  to: z.string().datetime().nullable(),
  /** Money billed, collected and refunded in the window; outstanding is *as at now*, not billed. */
  billedMinor: z.number().int(),
  collectedMinor: z.number().int(),
  refundedMinor: z.number().int(),
  outstandingMinor: z.number().int(),
  /** Collected, split by how the money arrived — the reconciliation a bursar does each week. */
  byMethod: z.array(
    z.object({ method: paymentMethodSchema, amountMinor: z.number().int(), count: z.number().int() }),
  ),
  /** Billed and outstanding per course, for "which programme is not paying". */
  byCourse: z.array(
    z.object({
      courseId: z.string().uuid().nullable(),
      courseTitle: z.string().nullable(),
      billedMinor: z.number().int(),
      collectedMinor: z.number().int(),
      outstandingMinor: z.number().int(),
    }),
  ),
  /** Tax charged in the window, by rate — the summary a return is filed from. */
  taxByRate: z.array(
    z.object({ name: z.string(), basisPoints: z.number().int(), taxMinor: z.number().int() }),
  ),
  ageing: z.object({
    totals: z.record(ageingBucketSchema, z.number().int()),
    rows: z.array(ageingRowSchema),
  }),
});

export const collectionsQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  courseId: z.string().uuid().optional(),
});

export type AgeingRow = z.infer<typeof ageingRowSchema>;
export type CollectionsReport = z.infer<typeof collectionsReportSchema>;
export type CollectionsQuery = z.infer<typeof collectionsQuerySchema>;

/** Which bucket an overdue balance falls in. Not yet due is `CURRENT`, whatever the sign of the gap. */
export function ageingBucketFor(dueAt: Date | null, now: Date): AgeingBucket {
  if (!dueAt) return 'CURRENT';
  const days = Math.floor((now.getTime() - dueAt.getTime()) / 86_400_000);
  if (days <= 0) return 'CURRENT';
  if (days <= 30) return 'DAYS_1_30';
  if (days <= 60) return 'DAYS_31_60';
  if (days <= 90) return 'DAYS_61_90';
  return 'DAYS_90_PLUS';
}

export const listInvoicesQuerySchema = z.object({
  status: invoiceStatusSchema.optional(),
  userId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type FeePlan = z.infer<typeof feePlanSchema>;
export type Invoice = z.infer<typeof invoiceSchema>;
export type InvoiceList = z.infer<typeof invoiceListSchema>;
export type Payment = z.infer<typeof paymentSchema>;
export type CreateFeePlanDto = z.infer<typeof createFeePlanSchema>;
export type UpdateFeePlanDto = z.infer<typeof updateFeePlanSchema>;
export type CreateInvoiceDto = z.infer<typeof createInvoiceSchema>;
export type RecordPaymentDto = z.infer<typeof recordPaymentSchema>;
export type RefundDto = z.infer<typeof refundSchema>;
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;
export type TaxRate = z.infer<typeof taxRateSchema>;
export type TaxRateList = z.infer<typeof taxRateListSchema>;
export type WriteTaxRateDto = z.infer<typeof writeTaxRateSchema>;
export type Coupon = z.infer<typeof couponSchema>;
export type CouponList = z.infer<typeof couponListSchema>;
export type WriteCouponDto = z.infer<typeof writeCouponSchema>;
export type Scholarship = z.infer<typeof scholarshipSchema>;
export type ScholarshipList = z.infer<typeof scholarshipListSchema>;
export type WriteScholarshipDto = z.infer<typeof writeScholarshipSchema>;
export type ApplyDiscountDto = z.infer<typeof applyDiscountSchema>;
export type InvoiceDiscount = z.infer<typeof invoiceDiscountSchema>;

// ---- the arithmetic, shared so the screen and the API never disagree ----

/** The total of an invoice: the sum of its lines. Never stored separately from them. */
export function invoiceTotalMinor(lines: { amountMinor: number; quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + line.amountMinor * line.quantity, 0);
}

export interface InvoiceTotals {
  subtotalMinor: number;
  discountMinor: number;
  taxableMinor: number;
  taxMinor: number;
  totalMinor: number;
  lines: { lineTotalMinor: number; discountMinor: number; taxMinor: number }[];
}

/**
 * The whole of an invoice's arithmetic (FR-FIN-2), in one place because every part of it depends
 * on the order the others run in.
 *
 * **Discounts come off before tax.** A discount shown on an invoice reduces the taxable value —
 * that is what GST and VAT both say, and taxing the undiscounted amount would overcharge the
 * learner and overstate what the institute owes the revenue.
 *
 * **An invoice-level discount is spread across the lines in proportion to their value**, because
 * lines can be taxed at different rates and a discount that all landed on the zero-rated line
 * would quietly cut the tax. The proportional split is done in integers, and **the rounding
 * remainder is given to the largest line**, so the parts add up to the whole exactly. A split that
 * loses a paisa is a ledger that does not balance.
 *
 * **A discount never exceeds the subtotal.** Anything beyond it is dropped rather than turned into
 * a negative invoice, which is a credit note's job and not this function's.
 */
export function invoiceTotals(
  lines: readonly { amountMinor: number; quantity: number; taxBasisPoints: number }[],
  discounts: readonly { amountMinor: number }[],
): InvoiceTotals {
  const lineTotals = lines.map((line) => line.amountMinor * line.quantity);
  const subtotalMinor = lineTotals.reduce((sum, total) => sum + total, 0);

  const asked = discounts.reduce((sum, discount) => sum + discount.amountMinor, 0);
  const discountMinor = Math.max(0, Math.min(asked, subtotalMinor));

  const shares = allocate(discountMinor, lineTotals);
  const perLine = lineTotals.map((total, index) => {
    const share = shares[index] ?? 0;
    const net = total - share;
    // Rounded half-up per line rather than once on the whole: the line is what a tax authority
    // reads, and a total that disagreed with the sum of its lines is the first thing they query.
    const taxMinor = Math.round((net * (lines[index]?.taxBasisPoints ?? 0)) / 10_000);
    return { lineTotalMinor: total, discountMinor: share, taxMinor };
  });

  const taxableMinor = subtotalMinor - discountMinor;
  const taxMinor = perLine.reduce((sum, line) => sum + line.taxMinor, 0);
  return {
    subtotalMinor,
    discountMinor,
    taxableMinor,
    taxMinor,
    totalMinor: taxableMinor + taxMinor,
    lines: perLine,
  };
}

/**
 * Split `amount` across `weights` in proportion, in integers, with the remainder going to the
 * heaviest weight. Every part is a whole minor unit and the parts sum to `amount` exactly.
 */
function allocate(amount: number, weights: readonly number[]): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (amount === 0 || total <= 0) return weights.map(() => 0);

  const shares = weights.map((weight) => Math.floor((amount * weight) / total));
  const assigned = shares.reduce((sum, share) => sum + share, 0);
  let remainder = amount - assigned;

  // Hand the leftover units out largest-line-first, one at a time. With N lines the remainder is
  // always less than N, so this terminates in one pass over the order.
  const order = weights
    .map((weight, index) => ({ weight, index }))
    .sort((a, b) => b.weight - a.weight)
    .map((entry) => entry.index);
  for (const index of order) {
    if (remainder <= 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    remainder -= 1;
  }
  return shares;
}

/**
 * What a coupon or scholarship comes to against a given subtotal. A percentage is rounded
 * half-up; a fixed amount is capped at the subtotal, because no discount makes an invoice
 * negative.
 */
export function discountAmountMinor(
  rule: { percentOff?: number | null; amountOffMinor?: number | null },
  subtotalMinor: number,
): number {
  if (rule.percentOff != null)
    return Math.min(subtotalMinor, Math.round((subtotalMinor * rule.percentOff) / 100));
  if (rule.amountOffMinor != null) return Math.min(subtotalMinor, rule.amountOffMinor);
  return 0;
}

/**
 * Why a coupon cannot be used right now — null means it can. Redemption limits and dates are both
 * checked here so the screen and the API give the same answer for the same reason.
 */
export function couponBlocker(
  coupon: {
    isActive: boolean;
    startsAt: Date | null;
    endsAt: Date | null;
    maxRedemptions: number | null;
    redeemedCount: number;
    currency: string;
  },
  invoiceCurrency: string,
  now: Date,
): string | null {
  if (!coupon.isActive) return 'That coupon is no longer active';
  if (coupon.startsAt && now < coupon.startsAt) return 'That coupon is not valid yet';
  if (coupon.endsAt && now > coupon.endsAt) return 'That coupon has expired';
  if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
    return 'That coupon has been fully redeemed';
  }
  // A fixed-amount coupon in another currency is not convertible, and converting it silently at
  // some rate nobody chose is exactly the kind of arithmetic rule 8 exists to prevent.
  if (coupon.currency !== invoiceCurrency) return 'That coupon is for a different currency';
  return null;
}

/**
 * What is still owed. Refunds add back to the balance: money returned is money no longer paid,
 * and an invoice that stayed PAID after a full refund would misstate both the ledger and the
 * learner's account.
 */
export function outstandingMinor(totalMinor: number, paidMinor: number, refundedMinor: number): number {
  return Math.max(0, totalMinor - paidMinor + refundedMinor);
}

/**
 * The status an invoice's money implies. VOID and DRAFT are decisions a person made, so they are
 * left alone; everything else follows from the arithmetic and cannot drift from it.
 */
export function invoiceStatusFor(input: {
  current: InvoiceStatus;
  totalMinor: number;
  paidMinor: number;
  refundedMinor: number;
  dueAt: Date | null;
  now: Date;
}): InvoiceStatus {
  if (input.current === 'DRAFT' || input.current === 'VOID') return input.current;
  const due = outstandingMinor(input.totalMinor, input.paidMinor, input.refundedMinor);
  if (due === 0 && input.totalMinor > 0) return 'PAID';
  if (input.paidMinor > 0 && due > 0) return 'PART_PAID';
  if (input.dueAt && input.now > input.dueAt) return 'OVERDUE';
  return 'ISSUED';
}

/** `INV-2026-000042` — sequential per institute per year, and readable down a phone line. */
export function invoiceNumber(year: number, sequence: number): string {
  return `INV-${year}-${String(sequence).padStart(6, '0')}`;
}
