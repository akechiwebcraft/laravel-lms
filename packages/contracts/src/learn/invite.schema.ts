import { z } from 'zod';

/**
 * Course invite codes (E8.3) — self-enrolment. A teacher or admin generates a shareable code for
 * a published course; a learner redeems it to enrol themselves, without an admin having to add
 * them by email (E8.1). A code can carry an optional use limit and expiry.
 *
 * The code string is generated server-side (never client-supplied on create) and is unambiguous
 * (no O/0/I/1) so it is easy to read aloud or type.
 */

export const inviteStatusSchema = z.enum(['ACTIVE', 'REVOKED']);
export type InviteStatus = z.infer<typeof inviteStatusSchema>;

export const createInviteCodeSchema = z.object({
  /** null/undefined = unlimited uses. */
  maxUses: z.number().int().positive().max(100_000).nullish(),
  /** ISO datetime; null/undefined = never expires. */
  expiresAt: z.string().datetime().nullish(),
});
export type CreateInviteCodeDto = z.infer<typeof createInviteCodeSchema>;

export const inviteCodeSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  code: z.string(),
  maxUses: z.number().int().positive().nullable(),
  uses: z.number().int().nonnegative(),
  expiresAt: z.string().nullable(),
  status: inviteStatusSchema,
  createdAt: z.string(),
});
export type InviteCode = z.infer<typeof inviteCodeSchema>;

/** The alphabet used for generated codes — no ambiguous characters. */
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;

/** Normalise user-typed input to the canonical form the server stores (upper, no spaces/dashes). */
export function normalizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

export const redeemInviteSchema = z.object({
  code: z.string().trim().min(4, 'Enter your invite code').max(32).transform(normalizeInviteCode),
});
export type RedeemInviteDto = z.infer<typeof redeemInviteSchema>;
