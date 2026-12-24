import { z } from 'zod';

/**
 * Domain events.
 *
 * Every mutation emits one; audit and notification are subscribers rather than
 * concerns sprinkled through service code. These schemas are also the wire format if
 * a module is ever extracted behind a broker — the contract does not change, only the
 * transport (docs/03-ARCHITECTURE.md §2).
 */

export const eventEnvelopeSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  occurredAt: z.string().datetime(),
  tenantId: z.string().uuid().nullable(),
  actorId: z.string().uuid().nullable(),
  correlationId: z.string(),
  payload: z.unknown(),
});

export type EventEnvelope<T = unknown> = Omit<z.infer<typeof eventEnvelopeSchema>, 'payload'> & {
  payload: T;
};

/** Event names are `<module>.<entity>.<past-tense-verb>` and are never renamed. */
export const EVENTS = {
  TENANT_CREATED: 'tenant.tenant.created',
  TENANT_SUSPENDED: 'tenant.tenant.suspended',
  TENANT_RESUMED: 'tenant.tenant.resumed',
  TENANT_BRANDING_UPDATED: 'tenant.branding.updated',
  TENANT_DOMAIN_VERIFIED: 'tenant.domain.verified',

  USER_INVITED: 'identity.user.invited',
  USER_ACTIVATED: 'identity.user.activated',
  USER_SIGNED_IN: 'identity.user.signed_in',
  USER_SIGN_IN_FAILED: 'identity.user.sign_in_failed',
  USER_DEACTIVATED: 'identity.user.deactivated',
  SESSION_REVOKED: 'identity.session.revoked',
  IMPERSONATION_STARTED: 'identity.impersonation.started',
  IMPERSONATION_ENDED: 'identity.impersonation.ended',

  ROLE_CREATED: 'authz.role.created',
  ROLE_UPDATED: 'authz.role.updated',
  ROLE_ASSIGNED: 'authz.role.assigned',
  ROLE_UNASSIGNED: 'authz.role.unassigned',
  PERMISSION_OVERRIDDEN: 'authz.override.created',

  COURSE_CREATED: 'course.course.created',
  COURSE_DUPLICATED: 'course.course.duplicated',
  COURSE_VERSION_RESTORED: 'course.course.version_restored',
  COURSE_SUBMITTED: 'course.course.submitted',
  COURSE_APPROVED: 'course.course.approved',
  COURSE_PUBLISHED: 'course.course.published',

  ENROLLMENT_CREATED: 'learn.enrollment.created',
  QA_ANSWERED: 'learn.qa.answered',
  BATCH_ASSIGNED: 'learn.batch.assigned',
  BATCH_TRANSFERRED: 'learn.batch.transferred',
  WAITLIST_PROMOTED: 'learn.waitlist.promoted',

  LEAD_ASSIGNED: 'crm.lead.assigned',
  FOLLOW_UP_ASSIGNED: 'crm.task.assigned',

  LEAVE_REQUESTED: 'hr.leave.requested',
  LEAVE_APPROVED: 'hr.leave.approved',
  LEAVE_REJECTED: 'hr.leave.rejected',

  MEDIA_UPLOADED: 'content.media.uploaded',
  MEDIA_READY: 'content.media.ready',
  MEDIA_FAILED: 'content.media.failed',
} as const;

export type EventName = (typeof EVENTS)[keyof typeof EVENTS];

export const tenantCreatedSchema = z.object({
  tenantId: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  planKey: z.string(),
  ownerEmail: z.string().email(),
});

export const userSignedInSchema = z.object({
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
  sessionId: z.string().uuid(),
  method: z.enum(['password', 'google', 'microsoft', 'github', 'otp', 'sso', 'magic_link']),
  ip: z.string().nullable(),
});

export const signInFailedSchema = z.object({
  email: z.string(),
  reason: z.enum(['unknown_user', 'bad_password', 'locked', 'mfa_failed', 'inactive']),
  ip: z.string().nullable(),
  /** Set once lockout triggers, so security alerting can act on it. */
  lockedUntil: z.string().datetime().nullable(),
});

export const roleAssignedSchema = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  roleId: z.string().uuid(),
  roleKey: z.string(),
  scopeType: z.string(),
  scopeId: z.string().uuid().nullable(),
  grantedBy: z.string().uuid(),
});

export const mediaReadySchema = z.object({
  tenantId: z.string().uuid(),
  mediaAssetId: z.string().uuid(),
  durationSeconds: z.number().int().nonnegative(),
  renditions: z.array(z.string()),
  hasCaptions: z.boolean(),
});

/** Registry so a subscriber can validate a payload it did not define. */
export const EVENT_SCHEMAS = {
  [EVENTS.TENANT_CREATED]: tenantCreatedSchema,
  [EVENTS.USER_SIGNED_IN]: userSignedInSchema,
  [EVENTS.USER_SIGN_IN_FAILED]: signInFailedSchema,
  [EVENTS.ROLE_ASSIGNED]: roleAssignedSchema,
  [EVENTS.MEDIA_READY]: mediaReadySchema,
} as const;

export type TenantCreated = z.infer<typeof tenantCreatedSchema>;
export type UserSignedIn = z.infer<typeof userSignedInSchema>;
export type SignInFailed = z.infer<typeof signInFailedSchema>;
export type RoleAssigned = z.infer<typeof roleAssignedSchema>;
export type MediaReady = z.infer<typeof mediaReadySchema>;
