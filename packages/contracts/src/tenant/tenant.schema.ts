import { z } from 'zod';

/**
 * Tenant contracts. One definition powers API validation, the OpenAPI document, the
 * SDK types and the React form resolver — a shape defined twice is a shape that will
 * disagree with itself (docs/11 §2, step 1).
 */

export const tenantStatusSchema = z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']);

/**
 * The slug becomes a subdomain and appears in URLs, so it is constrained hard and
 * reserved words are refused — `admin.akechi.com` must never belong to a tenant.
 */
const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'admin',
  'app',
  'auth',
  'static',
  'assets',
  'cdn',
  'mail',
  'status',
  'docs',
  'help',
  'support',
  'billing',
  'verify',
  'public',
  'internal',
  'akechi',
]);

export const tenantSlugSchema = z
  .string()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens')
  .refine((slug) => !RESERVED_SLUGS.has(slug), { message: 'This name is reserved' });

export const createTenantSchema = z.object({
  slug: tenantSlugSchema,
  name: z.string().min(2).max(120),
  planKey: z.string().default('starter'),
  locale: z.string().default('en-IN'),
  timezone: z.string().default('Asia/Kolkata'),
  currency: z.string().length(3).default('INR'),
  ownerEmail: z.string().email(),
  ownerName: z.string().min(2).max(120),
});

export const updateTenantSchema = createTenantSchema
  .pick({ name: true, locale: true, timezone: true, currency: true })
  .partial();

export const tenantSchema = z.object({
  id: z.string().uuid(),
  slug: tenantSlugSchema,
  name: z.string(),
  status: tenantStatusSchema,
  planKey: z.string(),
  locale: z.string(),
  timezone: z.string(),
  currency: z.string(),
  isDemo: z.boolean(),
  createdAt: z.string().datetime(),
});

/** Branding is data, not a build — see docs/13 §4.2. */
export const brandingSchema = z.object({
  logoUrl: z.string().url().nullable(),
  faviconUrl: z.string().url().nullable(),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  radius: z.number().int().min(0).max(24),
  loginCopy: z.string().max(300).nullable(),
});

export const updateBrandingSchema = brandingSchema.partial();

export const tenantDomainSchema = z.object({
  id: z.string().uuid(),
  host: z
    .string()
    .min(4)
    .max(253)
    .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, 'Enter a valid hostname'),
  isPrimary: z.boolean(),
  verifiedAt: z.string().datetime().nullable(),
});

export const createTenantDomainSchema = tenantDomainSchema.pick({ host: true }).extend({
  isPrimary: z.boolean().default(false),
});

/**
 * Institute settings that are neither identity (name, slug) nor branding: the values every
 * date, number and price in the product is formatted against.
 *
 * `academicYearStartMonth` is one integer, not a term calendar. Terms, sessions and holiday
 * lists belong to the attendance/gradebook epic; a half-built calendar here would be depth
 * the product does not have.
 */
export const tenantSettingsSchema = z.object({
  locale: z.string().min(2).max(35),
  timezone: z.string().min(1).max(64),
  currency: z
    .string()
    .length(3)
    .regex(/^[A-Z]{3}$/, 'Use a three-letter ISO 4217 code'),
  academicYearStartMonth: z.number().int().min(1).max(12),
});

export const updateTenantSettingsSchema = tenantSettingsSchema.partial();

/** A single metered resource. `limit: null` is unlimited, not "unknown" and not zero. */
export const quotaSchema = z.object({
  used: z.number().int(),
  limit: z.number().int().nullable(),
  /** Convenience for the UI so a bar and a warning cannot disagree about the same numbers. */
  exceeded: z.boolean(),
});

/**
 * Usage is reported, never silently enforced — over-quota blocks creates, not reads.
 *
 * That asymmetry is the whole design: an institute that outgrows its plan keeps working and
 * keeps its data readable, and only the next *addition* is refused. A quota that could make
 * existing content disappear would be a data-loss feature wearing a billing hat.
 */
export const tenantUsageSchema = z.object({
  planKey: z.string(),
  planName: z.string(),
  seats: quotaSchema,
  courses: quotaSchema,
  storageBytes: quotaSchema,
  aiTokens: quotaSchema,
});

export const planSchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  priceMinor: z.number().int(),
  currency: z.string().length(3),
  interval: z.enum(['MONTHLY', 'YEARLY']),
  maxSeats: z.number().int().nullable(),
  maxCourses: z.number().int().nullable(),
  storageBytes: z.number().int().nullable(),
  aiTokensPerMonth: z.number().int().nullable(),
});

/**
 * A lifecycle move, with a reason.
 *
 * The reason is required for the two states that take access away and optional for the two
 * that give it back — the operator answering "why can't we sign in?" is never the one who
 * clicked the button.
 */
export const changeTenantStatusSchema = z
  .object({
    status: tenantStatusSchema,
    reason: z.string().min(3).max(500).optional(),
  })
  .refine((v) => !(v.status === 'SUSPENDED' || v.status === 'ARCHIVED') || !!v.reason, {
    message: 'Say why: this change removes access for everyone in the institute',
    path: ['reason'],
  });

export type TenantStatus = z.infer<typeof tenantStatusSchema>;
export type Tenant = z.infer<typeof tenantSchema>;
export type CreateTenantDto = z.infer<typeof createTenantSchema>;
export type UpdateTenantDto = z.infer<typeof updateTenantSchema>;
export type TenantSettings = z.infer<typeof tenantSettingsSchema>;
export type UpdateTenantSettingsDto = z.infer<typeof updateTenantSettingsSchema>;
export type Branding = z.infer<typeof brandingSchema>;
export type UpdateBrandingDto = z.infer<typeof updateBrandingSchema>;
export type TenantDomain = z.infer<typeof tenantDomainSchema>;
export type Quota = z.infer<typeof quotaSchema>;
export type TenantUsage = z.infer<typeof tenantUsageSchema>;
export type Plan = z.infer<typeof planSchema>;
export type ChangeTenantStatusDto = z.infer<typeof changeTenantStatusSchema>;
