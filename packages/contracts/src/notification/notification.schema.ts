import { z } from 'zod';
import { cursorPaginationSchema } from '../common/envelope';

/**
 * In-app notification contracts (E11.1).
 *
 * A notification is one message for one recipient — the API only ever serves the
 * authenticated user's own inbox, so there is no cross-user shape here. `kind` is
 * the domain-event name that produced it (`learn.qa.answered`, `learn.enrollment.created`, …)
 * so later slices (preferences, channels, digests) can filter on it without a schema
 * change; `link` is an in-app path the client may navigate to.
 */

/**
 * Template inputs for a notification (E11.7). Values are plain strings — the pieces
 * a message interpolates (a course title, a batch name, an answer excerpt), never
 * pre-composed sentences. Storing these instead of English prose is what lets the
 * in-app inbox render in the reader's live locale and lets copy edits reach old rows.
 */
export const notificationParamsSchema = z.record(z.string()).nullable();
export type NotificationParams = Record<string, string>;

/**
 * The parameters each kind's template expects. Producers and the message catalogs
 * (API-side for email, next-intl for in-app) are checked against this one map, so a
 * template can never reference a value the producer does not send.
 */
export interface NotificationParamsByKind {
  'learn.enrollment.created': { courseTitle: string };
  'learn.qa.answered': { excerpt: string };
  'learn.batch.assigned': { batchName: string; courseTitle: string };
  'learn.batch.transferred': { batchName: string; courseTitle: string };
  'learn.waitlist.promoted': { batchName: string; courseTitle: string };
  'crm.lead.assigned': { leadName: string };
  'crm.task.assigned': { leadName: string; title: string };
  // HR (E25). Approved and rejected are separate kinds rather than one carrying the outcome as a
  // parameter: a param is interpolated verbatim, so "approved" would arrive in English no matter
  // what locale the reader has chosen — and the two messages want different words anyway.
  'hr.leave.requested': { staffName: string; dates: string; days: string };
  'hr.leave.approved': { dates: string; days: string };
  'hr.leave.rejected': { dates: string; days: string };
}

export const notificationSchema = z.object({
  id: z.string().uuid(),
  kind: z.string(),
  /**
   * The rendered snapshot in the recipient's locale at write time. Kept as the
   * FALLBACK: clients re-render from `kind` + `params` (E11.7) so copy fixes and
   * locale switches apply to old rows, but a row written before templates existed —
   * or one whose kind the client has no template for — still reads correctly.
   */
  title: z.string(),
  body: z.string().nullable(),
  /** Structured template inputs; null on pre-E11.7 rows. */
  params: notificationParamsSchema,
  link: z.string().nullable(),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type Notification = z.infer<typeof notificationSchema>;

/** Inbox reads are cursor-paginated (docs/04 §7: newest first, keyset not offset). */
export const listNotificationsQuerySchema = cursorPaginationSchema.extend({
  /** `true` narrows to unread only — the bell dropdown's default view is everything. */
  unread: z.coerce.boolean().optional(),
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: z.string().nullable(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

export const unreadCountSchema = z.object({ unread: z.number().int().nonnegative() });
export type UnreadCount = z.infer<typeof unreadCountSchema>;

/**
 * Unread-count query (E11.9, ADR 0012).
 *
 * With `waitFor`, the request becomes a **long-poll**: "tell me when the count is no longer
 * this". The server holds it until the count differs or a bounded timeout expires, then
 * answers with the current count either way — so the response shape never changes and a
 * timed-out wait is indistinguishable from a plain read. That is what lets the transport be
 * swapped for `LISTEN`/`NOTIFY` later without the client noticing.
 */
export const unreadCountQuerySchema = z.object({
  waitFor: z.coerce.number().int().nonnegative().optional(),
});
export type UnreadCountQuery = z.infer<typeof unreadCountQuerySchema>;

// ---- Preferences (E11.3) ----

/** Channels that actually deliver today. New channels join with their adapters. */
export const notificationChannelSchema = z.enum(['IN_APP', 'EMAIL']);
export type NotificationChannel = z.infer<typeof notificationChannelSchema>;

/**
 * The kinds a user can tune, one per producer. This list drives the settings UI
 * (labels come from i18n keyed by the kind) and bounds what PUT accepts — an
 * unknown kind is a validation error, not a silent dead row.
 */
export const NOTIFIABLE_KINDS = [
  'learn.enrollment.created',
  'learn.qa.answered',
  'learn.batch.assigned',
  'learn.batch.transferred',
  'learn.waitlist.promoted',
  // Admissions (E19). Both go to a counsellor — a real account — which is why they are in-app
  // notifications at all: an applicant has no account until conversion, so nothing here can be
  // used to message a stranger.
  'crm.lead.assigned',
  'crm.task.assigned',
  // HR (E25). Leave is the one thing in this product where a delayed message costs somebody a
  // train ticket, so both directions of the conversation are notifiable.
  'hr.leave.requested',
  'hr.leave.approved',
  'hr.leave.rejected',
] as const;
export const notifiableKindSchema = z.enum(NOTIFIABLE_KINDS);
export type NotifiableKind = z.infer<typeof notifiableKindSchema>;

/** Effective matrix — every kind × channel with defaults applied (missing row = enabled). */
export const notificationPreferenceSchema = z.object({
  kind: notifiableKindSchema,
  channels: z.record(notificationChannelSchema, z.boolean()),
});
export type NotificationPreference = z.infer<typeof notificationPreferenceSchema>;

/**
 * Email cadence (E11.8). A digest is not a channel — it is *when* the email channel
 * fires. Modelling it as a third channel would have forced a per-kind digest toggle,
 * which is a question no one asks: people want less email, not a different opt-out
 * matrix. IMMEDIATE is the default and the behaviour every earlier slice shipped.
 */
export const digestFrequencySchema = z.enum(['IMMEDIATE', 'DAILY', 'WEEKLY']);
export type DigestFrequency = z.infer<typeof digestFrequencySchema>;

export const notificationDigestSchema = z.object({
  frequency: digestFrequencySchema,
  /** When the last digest email was composed; null until the first one goes out. */
  lastSentAt: z.string().datetime().nullable(),
});
export type NotificationDigestSetting = z.infer<typeof notificationDigestSchema>;

export const notificationPreferencesSchema = z.object({
  preferences: z.array(notificationPreferenceSchema),
  /**
   * The cadence applies to whatever the matrix above leaves enabled on EMAIL: muting a
   * kind mutes it everywhere, and the digest only ever carries what would have been
   * emailed anyway.
   */
  digest: notificationDigestSchema,
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export const updateNotificationDigestSchema = z.object({
  frequency: digestFrequencySchema,
});
export type UpdateNotificationDigestDto = z.infer<typeof updateNotificationDigestSchema>;

export const updateNotificationPreferenceSchema = z.object({
  kind: notifiableKindSchema,
  channel: notificationChannelSchema,
  enabled: z.boolean(),
});
export type UpdateNotificationPreferenceDto = z.infer<typeof updateNotificationPreferenceSchema>;

// ---- Delivery log (E11.6) ----

/** Lifecycle of one outbox row: PENDING until the relay sends it or exhausts retries. */
export const deliveryStatusSchema = z.enum(['PENDING', 'SENT', 'FAILED']);
export type DeliveryStatus = z.infer<typeof deliveryStatusSchema>;

/**
 * One `notification_deliveries` row as the admin sees it — the fully-resolved
 * message plus its delivery lifecycle. Admin-only (`notification.delivery.view`):
 * `to` is a recipient email and `body` is message content.
 */
export const notificationDeliverySchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  kind: z.string(),
  channel: notificationChannelSchema,
  status: deliveryStatusSchema,
  to: z.string(),
  subject: z.string(),
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  nextAttemptAt: z.string().datetime(),
  sentAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type NotificationDelivery = z.infer<typeof notificationDeliverySchema>;

export const listNotificationDeliveriesQuerySchema = cursorPaginationSchema.extend({
  status: deliveryStatusSchema.optional(),
});
export type ListNotificationDeliveriesQuery = z.infer<typeof listNotificationDeliveriesQuerySchema>;

export const notificationDeliveryListSchema = z.object({
  items: z.array(notificationDeliverySchema),
  nextCursor: z.string().nullable(),
});
export type NotificationDeliveryList = z.infer<typeof notificationDeliveryListSchema>;
