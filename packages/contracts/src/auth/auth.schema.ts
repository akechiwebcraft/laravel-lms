import { z } from 'zod';

/**
 * Authentication contracts.
 *
 * Note what is absent: no endpoint ever returns a password hash, a raw refresh token
 * or another user's session detail. The response schemas are the enforcement — the
 * API serialises through them.
 */

export const emailSchema = z.string().email().max(254).toLowerCase().trim();

/**
 * Password rules are a floor, not the policy. Per-tenant policy (length, classes,
 * history, expiry) is applied server-side on top of this. Length beats character
 * classes for real-world strength, so the minimum is 12 rather than a symbol maze.
 */
export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(200, 'That is longer than any password needs to be');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
  /** Set by the tenant-resolution middleware, not typed by the user. */
  tenantSlug: z.string().optional(),
});

export const mfaVerifySchema = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$|^[A-Z0-9]{10}$/, 'Enter your 6-digit code or a recovery code'),
});

export const otpRequestSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Enter a phone number in international format'),
});

export const otpVerifySchema = otpRequestSchema.extend({
  code: z.string().regex(/^\d{6}$/),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

/**
 * Accepting an invitation.
 *
 * `name` and `password` are optional because acceptance means two different things: for a
 * new address it signs the person up, and for one that already has an account it only adds
 * the membership — where a *new* password is neither needed nor wanted. The server requires
 * the pair in the first case and ignores it in the second; `hasAccount` on
 * `invitationPreviewSchema` is how the form knows which it is looking at.
 */
export const acceptInvitationSchema = z.object({
  token: z.string().min(20),
  name: z.string().min(2).max(120).optional(),
  password: passwordSchema.optional(),
});

/**
 * What an invitation link may reveal before anyone has authenticated: enough to show who
 * is inviting you where, and nothing the recipient of the email did not already hold.
 */
export const invitationPreviewSchema = z.object({
  email: emailSchema,
  tenantName: z.string(),
  roleKey: z.string(),
  expiresAt: z.string().datetime(),
  /** The address already has an account, so acceptance only adds the membership. */
  hasAccount: z.boolean(),
});

/** Default country for a number typed without a `+` code: the product's home market. */
const DEFAULT_COUNTRY_CODE = '+91';

/**
 * Normalise what a person types into E.164 (`+919876543210`), or null when it is not a number.
 *
 * Spaces, dashes, dots and brackets are dropped. A 10-digit Indian mobile (starts 6–9), optionally
 * prefixed with 0 or 91, gets `+91`; anything else must already carry its own `+` country code.
 * Every number is stored in this one shape so the unique index on `users.phone` really means
 * "one account per number" — `98765 43210` and `+91 98765-43210` are the same phone.
 */
export function toE164Phone(input: string): string | null {
  const compact = input.trim().replace(/[\s\-().]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  const indian = compact.match(/^(?:0|91)?([6-9]\d{9})$/);
  if (indian) return `${DEFAULT_COUNTRY_CODE}${indian[1]}`;
  return null;
}

/** A phone number as typed, validated and normalised to E.164 by `toE164Phone`. */
export const phoneSchema = z
  .string()
  .max(32, 'Enter a valid mobile number')
  .transform((value, ctx) => {
    const normalized = toE164Phone(value);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid mobile number — 10 digits, or with your country code like +44…',
      });
      return z.NEVER;
    }
    return normalized;
  });

/**
 * Public self-service sign-up (FR-IDN-1). `roleKey` is one of the tenant's own
 * self-registerable roles — the API re-validates it server-side against the tenant's
 * role catalog, since the client's list is a convenience, never the authority.
 */
export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().min(2).max(120),
  phone: phoneSchema,
  roleKey: z.string().min(1).max(80),
});

export const registerableRoleSchema = z.object({ key: z.string(), name: z.string() });

/** The roles a public sign-up form on this tenant's site may offer. */
export const registerableRolesSchema = z.object({ roles: z.array(registerableRoleSchema) });

export const oauthProviderSchema = z.enum(['google', 'microsoft', 'github']);

/** Only providers with credentials configured are offered on the sign-in page. */
export const oauthProvidersSchema = z.object({ providers: z.array(oauthProviderSchema) });

/** The session user. Display data only — authorization never reads this client-side. */
export const sessionUserSchema = z.object({
  id: z.string().uuid(),
  email: emailSchema,
  name: z.string(),
  avatarUrl: z.string().url().nullable(),
  locale: z.string(),
  mfaEnabled: z.boolean(),
});

export const membershipSchema = z.object({
  tenantId: z.string().uuid(),
  tenantName: z.string(),
  tenantSlug: z.string(),
  roles: z.array(z.string()),
});

export const meSchema = z.object({
  /** `me` adds the phone number for the profile page; login's session user stays as it was. */
  user: sessionUserSchema.extend({ phone: z.string().nullable() }),
  tenantId: z.string().uuid(),
  memberships: z.array(membershipSchema),
  /**
   * Effective permission keys for UI gating only. The server re-checks every call —
   * an attacker editing this array in memory gains a prettier menu, nothing more.
   */
  permissions: z.array(z.string()),
  permissionVersion: z.number().int(),
});

/**
 * Login can end in three states, and the client must handle all three. Modelling it
 * as a union stops "success without tokens" being representable.
 */
export const loginResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('authenticated'), user: sessionUserSchema, tenantId: z.string().uuid() }),
  z.object({ status: z.literal('mfa_required'), challengeId: z.string().uuid() }),
  z.object({ status: z.literal('tenant_selection_required'), memberships: z.array(membershipSchema) }),
]);

export const sessionSchema = z.object({
  id: z.string().uuid(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.string().datetime(),
  lastSeenAt: z.string().datetime(),
  isCurrent: z.boolean(),
});

export type LoginDto = z.infer<typeof loginSchema>;
export type RegisterDto = z.infer<typeof registerSchema>;
export type RegisterableRole = z.infer<typeof registerableRoleSchema>;
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
export type OAuthProviderKey = z.infer<typeof oauthProviderSchema>;
export type LoginResult = z.infer<typeof loginResultSchema>;
export type SessionUser = z.infer<typeof sessionUserSchema>;
export type Membership = z.infer<typeof membershipSchema>;
export type Me = z.infer<typeof meSchema>;
export type UserSession = z.infer<typeof sessionSchema>;
