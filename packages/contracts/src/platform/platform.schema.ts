import { z } from 'zod';
import { cursorPaginationSchema } from '../common/envelope';

/**
 * Platform operations (E23): feature flags, API keys, webhooks, the job console and the status
 * page.
 *
 * The thread running through all five is that an operator has to be able to see what the system
 * is really doing. So every number on these screens comes from a row somebody can go and count,
 * and nothing here is a simulated dashboard — the observability pages this product refuses to
 * fake (docs/13 rule 4) stay refused; what is added is the state we genuinely hold.
 */

// ---- feature flags ----

/**
 * A flag is a **platform** fact — the code either has the branch or it does not — so the
 * definition is global and only the answer is per-tenant.
 */
export const featureFlagSchema = z.object({
  key: z.string(),
  description: z.string(),
  /** What every institute gets unless overridden. */
  defaultEnabled: z.boolean(),
  /** The answer for *this* institute, after any override. */
  enabled: z.boolean(),
  /** Null when this institute has no override and is simply following the default. */
  overridden: z.boolean(),
  reason: z.string().nullable(),
});
export type FeatureFlag = z.infer<typeof featureFlagSchema>;

export const featureFlagListSchema = z.object({ items: z.array(featureFlagSchema) });
export type FeatureFlagList = z.infer<typeof featureFlagListSchema>;

export const setFlagOverrideSchema = z.object({
  /** Null clears the override, putting the institute back on the platform default. */
  enabled: z.boolean().nullable(),
  reason: z.string().trim().max(300).nullish(),
});
export type SetFlagOverrideDto = z.infer<typeof setFlagOverrideSchema>;

// ---- API keys ----

export const apiKeySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  /** The readable few characters that let a person match a key in this list to one in a config. */
  prefix: z.string(),
  scopes: z.array(z.string()),
  lastUsedAt: z.string().datetime().nullable(),
  expiresAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type ApiKey = z.infer<typeof apiKeySchema>;

export const apiKeyListSchema = z.object({ items: z.array(apiKeySchema) });
export type ApiKeyList = z.infer<typeof apiKeyListSchema>;

/**
 * The one and only time the secret exists outside a hash. The response says so, and the screen
 * says so — a key the user assumes they can look up later is a key they will not write down.
 */
export const createdApiKeySchema = apiKeySchema.extend({ token: z.string() });
export type CreatedApiKey = z.infer<typeof createdApiKeySchema>;

export const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(120),
  /**
   * Permission keys the key may exercise. Checked against the creator's own grants: a key that
   * outlived its owner's authority would be a privilege escalation with an audit trail pointing
   * at the wrong person.
   */
  scopes: z.array(z.string().min(1)).min(1).max(50),
  expiresAt: z.string().datetime().nullish(),
});
export type CreateApiKeyDto = z.infer<typeof createApiKeySchema>;

// ---- webhooks ----

export const webhookEndpointSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  url: z.string(),
  events: z.array(z.string()),
  isActive: z.boolean(),
  createdAt: z.string().datetime(),
  /** Counts over the recent delivery history, so a broken endpoint is visible in the list. */
  pending: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});
export type WebhookEndpoint = z.infer<typeof webhookEndpointSchema>;

export const webhookEndpointListSchema = z.object({ items: z.array(webhookEndpointSchema) });
export type WebhookEndpointList = z.infer<typeof webhookEndpointListSchema>;

/** Shown once, like an API key: a receiver that cannot verify the signature is not secured by it. */
export const createdWebhookSchema = webhookEndpointSchema.extend({ secret: z.string() });
export type CreatedWebhook = z.infer<typeof createdWebhookSchema>;

export const writeWebhookSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().url().startsWith('http').max(500),
  /** An empty list means the endpoint receives nothing — never "everything". */
  events: z.array(z.string().min(1)).min(1).max(50),
  isActive: z.boolean().default(true),
});
export type WriteWebhookDto = z.infer<typeof writeWebhookSchema>;

export const webhookDeliverySchema = z.object({
  id: z.string().uuid(),
  endpointId: z.string().uuid(),
  event: z.string(),
  status: z.enum(['PENDING', 'DELIVERED', 'FAILED']),
  attempts: z.number().int(),
  lastError: z.string().nullable(),
  responseStatus: z.number().int().nullable(),
  nextAttemptAt: z.string().datetime(),
  deliveredAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type WebhookDelivery = z.infer<typeof webhookDeliverySchema>;

export const webhookDeliveryListSchema = z.object({
  items: z.array(webhookDeliverySchema),
  nextCursor: z.string().nullable(),
});
export type WebhookDeliveryList = z.infer<typeof webhookDeliveryListSchema>;

export const listWebhookDeliveriesQuerySchema = cursorPaginationSchema.extend({
  endpointId: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'DELIVERED', 'FAILED']).optional(),
});
export type ListWebhookDeliveriesQuery = z.infer<typeof listWebhookDeliveriesQuerySchema>;

/**
 * The events an endpoint may subscribe to.
 *
 * A closed list, and short on purpose: every name here is an event this product actually emits.
 * Offering a subscription to something that never fires is the same class of lie as a dashboard
 * of invented numbers — the customer builds an integration and waits for a call that never comes.
 */
export const WEBHOOK_EVENTS = [
  'learn.enrollment.created',
  'crm.lead.assigned',
  'crm.application.decided',
  'placement.application.moved',
  'cms.page.published',
] as const;
export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

/**
 * The signature header a receiver verifies.
 *
 * `t=<unix seconds>,v1=<hex hmac of "t.body">` — the timestamp is inside the signed material, so
 * a captured delivery cannot be replayed a week later with the signature still checking out.
 */
export function signaturePayload(timestamp: number, body: string): string {
  return `${timestamp}.${body}`;
}

export function signatureHeader(timestamp: number, hex: string): string {
  return `t=${timestamp},v1=${hex}`;
}

export const WEBHOOK_MAX_ATTEMPTS = 6;

/**
 * How long to wait before trying again, given how many attempts have already been **made**:
 * 1m, 5m, 25m, ~2h, ~10h, then done.
 *
 * Null once the attempts are spent, which is what marks a delivery FAILED rather than retrying
 * forever against an endpoint that was switched off a month ago. The argument counts attempts
 * made rather than the index of the next one, because that is the number the delivery row holds
 * and a relay that had to remember to subtract one would eventually forget.
 */
export function webhookBackoffMs(attemptsMade: number): number | null {
  if (attemptsMade < 1 || attemptsMade >= WEBHOOK_MAX_ATTEMPTS) return null;
  return 60_000 * Math.pow(5, attemptsMade - 1);
}

// ---- job console ----

export const jobQueueSchema = z.object({
  key: z.string(),
  pending: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** When something last came out of this queue successfully. Null if nothing ever has. */
  lastSuccessAt: z.string().datetime().nullable(),
});
export type JobQueue = z.infer<typeof jobQueueSchema>;

export const jobConsoleSchema = z.object({ queues: z.array(jobQueueSchema) });
export type JobConsole = z.infer<typeof jobConsoleSchema>;

// ---- status page ----

/**
 * The public status page.
 *
 * Deliberately thin: whether the API is answering and whether its database is. It reports no
 * component this process cannot actually check, because a status page that claims a green tick
 * for something it never probed is worse than having no status page at all.
 */
export const platformStatusSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  checkedAt: z.string().datetime(),
  components: z.array(
    z.object({
      key: z.string(),
      status: z.enum(['ok', 'degraded', 'down']),
      /** Round-trip in milliseconds where it was measured. */
      latencyMs: z.number().int().nullable(),
    }),
  ),
});
export type PlatformStatus = z.infer<typeof platformStatusSchema>;
