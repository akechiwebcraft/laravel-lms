import { z } from 'zod';
import { emailSchema } from '../auth/auth.schema';
import { toCsv } from '../common/csv';

/**
 * Contracts for the administration surfaces: the role editor, the access screens, the
 * audit log and the people directory.
 *
 * These are read shapes plus the small write DTOs the BFF forwards. They live together
 * because they are consumed together — every access screen shows a member, their roles,
 * their overrides and what those add up to.
 */

// ---- People directory ----

/**
 * Deliberately thin. There is no user-profile module yet, and this exists so a screen can
 * *name* a person rather than ask an administrator to paste a UUID.
 */
export const memberSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: emailSchema,
  /** The platform account's status — shared across every institute this person belongs to. */
  status: z.string(),
  joinedAt: z.string().datetime(),
  /**
   * This institute's own relationship with the person, which is the only one it may change.
   * Distinct from `status` above on purpose: suspending someone here must not lock them out of
   * a different school, and collapsing the two into one field is how that would happen.
   */
  membershipStatus: z.enum(['ACTIVE', 'SUSPENDED']),
});

export const memberListSchema = z.object({
  items: z.array(memberSchema),
  total: z.number().int(),
  limit: z.number().int(),
});

// ---- Permission catalog ----

export const permissionDefinitionSchema = z.object({
  key: z.string(),
  description: z.string(),
  /** Sensitive keys read personal data; the editor marks them so a reviewer can see it. */
  sensitive: z.boolean().optional(),
  system: z.boolean().optional(),
});

export const permissionCatalogSchema = z.object({
  modules: z.record(z.string(), z.array(permissionDefinitionSchema)),
  total: z.number().int(),
});

// ---- Roles ----

export const roleSummarySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable(),
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** System roles are seeded and cannot be edited or deleted — the editor renders read-only. */
  isSystem: z.boolean(),
  createdAt: z.string().datetime(),
  deletedAt: z.string().datetime().nullable(),
  permissions: z.array(z.object({ permissionKey: z.string() })),
  _count: z.object({ assignments: z.number().int() }),
});

export const createRoleDtoSchema = z.object({
  key: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case words separated by hyphens'),
  name: z.string().min(2).max(120),
  description: z.string().max(300).optional(),
  permissions: z.array(z.string()).default([]),
});

export const updateRoleDtoSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(300).optional(),
  permissions: z.array(z.string()).optional(),
});

// ---- Assignments, overrides, delegations ----

export const roleAssignmentSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  roleId: z.string().uuid(),
  scopeType: z.string(),
  scopeId: z.string().uuid().nullable(),
  expiresAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  role: z.object({ id: z.string().uuid(), key: z.string(), name: z.string() }),
  user: z.object({ id: z.string().uuid(), email: emailSchema, name: z.string() }),
});

export const overrideEffectSchema = z.enum(['ALLOW', 'DENY']);

export const permissionOverrideSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  permissionKey: z.string(),
  effect: overrideEffectSchema,
  reason: z.string().nullable(),
  scopeType: z.string(),
  scopeId: z.string().uuid().nullable(),
  expiresAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const delegationSchema = z.object({
  id: z.string().uuid(),
  delegatorId: z.string().uuid(),
  delegateId: z.string().uuid(),
  reason: z.string().nullable(),
  endsAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

/**
 * What one person can actually do, and why.
 *
 * `effectiveGrants` is the resolved set — roles plus ALLOW overrides plus anything a live
 * delegation lends — with `effectiveDenies` already subtracted, because DENY wins. The
 * assignments and overrides come back alongside it so a reviewer can see the derivation
 * rather than a bare list.
 */
export const accessReviewSchema = z.object({
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
  roles: z.array(z.string()),
  effectiveGrants: z.array(z.string()),
  effectiveDenies: z.array(z.string()),
  scopedGrants: z.record(z.string(), z.array(z.string())).optional(),
  version: z.number().int(),
  assignments: z.array(roleAssignmentSchema),
  overrides: z.array(permissionOverrideSchema),
});

// ---- Audit ----

export const auditLogEntrySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable(),
  actorId: z.string().uuid().nullable(),
  impersonatedBy: z.string().uuid().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().uuid().nullable(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  correlationId: z.string().nullable(),
  prevHash: z.string().nullable(),
  hash: z.string(),
  createdAt: z.string().datetime(),
});

export const auditLogPageSchema = z.object({
  items: z.array(auditLogEntrySchema),
  nextCursor: z.string().uuid().nullable(),
});

export const listAuditLogsQuerySchema = z.object({
  actorId: z.string().uuid().optional(),
  entityType: z.string().optional(),
  entityId: z.string().uuid().optional(),
  cursor: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

/** `brokenAt` names the first row whose hash does not follow from its predecessor. */
export const auditChainVerificationSchema = z.object({
  valid: z.boolean(),
  verified: z.number().int(),
  brokenAt: z.string().uuid().optional(),
});

// ---- Restore from an audit entry (`audit.log.restore`) ----

/**
 * One field a restore would put back.
 *
 * `current` is what the record says now, `restored` what the audit entry recorded. `changed`
 * is the honest summary: a preview whose fields are all unchanged means the record is already
 * in that state, which is worth saying rather than performing a no-op write.
 */
export const restorableFieldSchema = z.object({
  field: z.string(),
  current: z.unknown().nullable(),
  restored: z.unknown().nullable(),
  changed: z.boolean(),
});

/**
 * What a restore would do (GET) or did (POST).
 *
 * Restores read the entry's **`after`** — the handler's own response, a real projection of the
 * record at that instant. `before` is the *request body* the interceptor captured as intent, not
 * a prior state, so restoring from it would put back something that was never true.
 */
export const restorePreviewSchema = z.object({
  auditLogId: z.string().uuid(),
  entityType: z.string(),
  entityId: z.string().uuid(),
  /** How the record names itself now — a title, so the operator knows what they are about to change. */
  label: z.string(),
  action: z.string(),
  recordedAt: z.string().datetime(),
  fields: z.array(restorableFieldSchema),
  changedCount: z.number().int(),
  /** The live row is soft-deleted; applying the restore brings it back. */
  deleted: z.boolean(),
  /** False on a preview, true once written. */
  applied: z.boolean(),
});

// ---- Invitations ----

export const invitationSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  email: emailSchema,
  roleKey: z.string(),
  invitedBy: z.string().uuid(),
  expiresAt: z.string().datetime(),
  acceptedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const createInvitationDtoSchema = z.object({
  email: emailSchema,
  roleKey: z.string().min(1).max(80),
});

// ---- Branches ----

export const branchSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string(),
  code: z.string(),
  timezone: z.string().nullable(),
  createdAt: z.string().datetime(),
  deletedAt: z.string().datetime().nullable(),
});

export const createBranchDtoSchema = z.object({
  name: z.string().min(1).max(120),
  code: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[A-Z0-9_-]+$/i, 'Letters, digits, hyphen and underscore only'),
  timezone: z.string().optional(),
});

export type Member = z.infer<typeof memberSchema>;
export type MemberList = z.infer<typeof memberListSchema>;
export type PermissionDefinition = z.infer<typeof permissionDefinitionSchema>;
export type PermissionCatalog = z.infer<typeof permissionCatalogSchema>;
export type RoleSummary = z.infer<typeof roleSummarySchema>;
export type CreateRoleDto = z.infer<typeof createRoleDtoSchema>;
export type UpdateRoleDto = z.infer<typeof updateRoleDtoSchema>;
export type RoleAssignment = z.infer<typeof roleAssignmentSchema>;
export type OverrideEffect = z.infer<typeof overrideEffectSchema>;
export type PermissionOverride = z.infer<typeof permissionOverrideSchema>;
export type Delegation = z.infer<typeof delegationSchema>;
export type AccessReview = z.infer<typeof accessReviewSchema>;
export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;
export type AuditLogPage = z.infer<typeof auditLogPageSchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
export type AuditChainVerification = z.infer<typeof auditChainVerificationSchema>;
export type RestorableField = z.infer<typeof restorableFieldSchema>;
export type RestorePreview = z.infer<typeof restorePreviewSchema>;
export type Invitation = z.infer<typeof invitationSchema>;
export type CreateInvitationDto = z.infer<typeof createInvitationDtoSchema>;
export type Branch = z.infer<typeof branchSchema>;
export type CreateBranchDto = z.infer<typeof createBranchDtoSchema>;

// ---- People administration (E2) ----

/**
 * Adding a person. There is no `password` field on purpose: creation is by invitation only, so
 * the person sets their own credential and no administrator ever knows it. See
 * `UserService.create` for why the direct-password path was removed rather than half-built.
 */
export const createMemberSchema = z.object({
  email: z.string().email(),
  roleKey: z.string().min(2).max(60),
});

/**
 * What an institute may change about a person.
 *
 * Not the email — that is the account's identity and its login, shared across every institute
 * the person belongs to. Not the platform-level user status either: suspending someone here must
 * not lock them out of a different school.
 */
export const updateMemberSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  membershipStatus: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
});

export const memberSessionSchema = z.object({
  id: z.string().uuid(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.string().datetime(),
  lastSeenAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
});

/** One row's outcome. `skipped` is not a failure — it is "already a member", which is fine. */
export const userImportOutcomeSchema = z.enum(['invited', 'skipped', 'rejected']);

export const userImportResultSchema = z.object({
  total: z.number().int(),
  invited: z.number().int(),
  skipped: z.number().int(),
  rejected: z.number().int(),
  results: z.array(
    z.object({
      line: z.number().int(),
      email: z.string(),
      outcome: userImportOutcomeSchema,
      reason: z.string().optional(),
    }),
  ),
});

export type CreateMemberDto = z.infer<typeof createMemberSchema>;
export type UpdateMemberDto = z.infer<typeof updateMemberSchema>;
export type MemberSession = z.infer<typeof memberSessionSchema>;
export type UserImportOutcome = z.infer<typeof userImportOutcomeSchema>;
export type UserImportResult = z.infer<typeof userImportResultSchema>;

/** A person, flattened for export. */
export interface UserExportRow {
  name: string;
  email: string;
  status: string;
  joinedAt: string;
}

export function usersToCsv(rows: UserExportRow[]): string {
  return toCsv(
    ['Name', 'Email', 'Status', 'Joined'],
    rows.map((r) => [r.name, r.email, r.status, r.joinedAt]),
  );
}

/**
 * Parse an import file: `email,roleKey` with an optional header row.
 *
 * A pure function, so the row rules are unit-testable without a database — and they are the part
 * that decides whether an operator's 400-line file is usable or a mystery. Deliberately strict
 * about *shape* and permissive about *presentation*: it accepts a header or none, any column
 * order it can recognise, blank lines, and surrounding whitespace, because a spreadsheet export
 * has all of those and rejecting the file over them helps nobody.
 *
 * Errors are collected per line rather than thrown, so one malformed row never costs the rest.
 */
export function parseUserImportCsv(csv: string): {
  rows: { line: number; email: string; roleKey: string }[];
  errors: { line: number; email?: string; reason: string }[];
} {
  const rows: { line: number; email: string; roleKey: string }[] = [];
  const errors: { line: number; email?: string; reason: string }[] = [];
  const seen = new Set<string>();

  const lines = csv.split(/\r?\n/);
  let emailIndex = 0;
  let roleIndex = 1;
  let start = 0;

  // Header detection: if the first row names the columns, use its order. A file whose columns are
  // swapped is otherwise silently imported with roles as emails.
  const first = (lines[0] ?? '').toLowerCase();
  if (first.includes('email')) {
    const cells = first.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    emailIndex = cells.findIndex((c) => c.includes('email'));
    const roleAt = cells.findIndex((c) => c.includes('role'));
    roleIndex = roleAt === -1 ? (emailIndex === 0 ? 1 : 0) : roleAt;
    start = 1;
  }

  for (let i = start; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const line = i + 1;
    if (!raw.trim()) continue; // blank lines are not errors

    const cells = raw.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const email = (cells[emailIndex] ?? '').toLowerCase();
    const roleKey = cells[roleIndex] ?? '';

    if (!email) {
      errors.push({ line, reason: 'No email address in this row' });
      continue;
    }
    // Same shape rule as `z.string().email()` in spirit, applied here so the caller gets a line
    // number instead of one exception for the whole file.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push({ line, email, reason: 'That is not a valid email address' });
      continue;
    }
    if (!roleKey) {
      errors.push({ line, email, reason: 'No role in this row' });
      continue;
    }
    if (seen.has(email)) {
      // A duplicate inside one file is a mistake worth reporting, not something to silently
      // collapse: the operator probably has two different roles intended for the same person.
      errors.push({ line, email, reason: 'This email appears earlier in the file' });
      continue;
    }

    seen.add(email);
    rows.push({ line, email, roleKey });
  }

  return { rows, errors };
}
