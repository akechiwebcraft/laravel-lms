import { z } from 'zod';
import { toCsv } from '../common/csv';

/**
 * Compliance contracts (E4): retention policies, legal holds and data-subject requests.
 *
 * All three were catalogued permissions (`audit.compliance.view`, `audit.compliance.manage`)
 * with no table, no route and no screen behind them.
 */

/**
 * What a retention policy can cover.
 *
 * A closed list of things this product stores and knows how to delete without breaking a
 * foreign key. It is not "every table": a retention policy that claims coverage the code
 * cannot deliver is a compliance promise that fails at the worst possible moment.
 */
export const retentionSubjectSchema = z.enum([
  'AUDIT_LOG',
  'SESSION',
  'NOTIFICATION',
  'NOTIFICATION_DELIVERY',
]);

/** Human labels are the UI's job (i18n); this is the machine list. */
export const RETENTION_SUBJECTS = retentionSubjectSchema.options;

export const retentionPolicySchema = z.object({
  id: z.string().uuid(),
  subject: retentionSubjectSchema,
  /**
   * At least one day. Zero is refused rather than treated as "delete immediately": a policy
   * that empties a table the instant a row lands is indistinguishable from a defect, and the
   * person configuring it would discover the difference far too late.
   *
   * The ceiling is ten years — long enough for every statutory period this product plausibly
   * meets, and short enough that a typo in a text field cannot mean "forever".
   */
  retainDays: z.number().int().min(1).max(3650),
  lastRunAt: z.string().datetime().nullable(),
  lastDeletedCount: z.number().int().nullable(),
  updatedAt: z.string().datetime(),
});

export const upsertRetentionPolicySchema = retentionPolicySchema.pick({
  subject: true,
  retainDays: true,
});

export const legalHoldSchema = z.object({
  id: z.string().uuid(),
  entityType: z.string().nullable(),
  entityId: z.string().uuid().nullable(),
  reason: z.string(),
  placedBy: z.string().uuid().nullable(),
  placedAt: z.string().datetime(),
  releasedAt: z.string().datetime().nullable(),
  releaseReason: z.string().nullable(),
});

/**
 * A hold with no stated reason cannot be safely released — the next person has no way to know
 * whether the obligation still applies — so the reason is required, not optional.
 */
export const createLegalHoldSchema = z.object({
  entityType: z.string().min(1).max(60).optional(),
  entityId: z.string().uuid().optional(),
  reason: z.string().min(10).max(1000),
});

export const releaseLegalHoldSchema = z.object({
  releaseReason: z.string().min(10).max(1000),
});

export const dsrKindSchema = z.enum(['ACCESS', 'ERASURE']);
export const dsrStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'COMPLETED', 'FAILED']);

export const dsrRequestSchema = z.object({
  id: z.string().uuid(),
  kind: dsrKindSchema,
  subjectUserId: z.string().uuid(),
  subjectEmail: z.string(),
  status: dsrStatusSchema,
  requestedBy: z.string().uuid().nullable(),
  requestedAt: z.string().datetime(),
  decidedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  notes: z.string().nullable(),
});

/** Raised against a person by email — the identifier a data subject actually gives you. */
export const createDsrRequestSchema = z.object({
  kind: dsrKindSchema,
  email: z.string().email(),
  notes: z.string().max(2000).optional(),
});

/**
 * Approving an erasure is irreversible, so the decision carries a note either way: approvals
 * record the basis, rejections record the grounds a regulator may later ask about.
 */
export const decideDsrRequestSchema = z.object({
  approve: z.boolean(),
  notes: z.string().min(3).max(2000),
});

/** What an export contains. Assembled per-request; never stored. */
export const dsrExportSchema = z.object({
  generatedAt: z.string().datetime(),
  subject: z.object({
    userId: z.string().uuid(),
    email: z.string(),
    name: z.string(),
    locale: z.string().nullable(),
    createdAt: z.string().datetime(),
  }),
  memberships: z.array(
    z.object({ tenantId: z.string().uuid(), joinedAt: z.string().datetime(), status: z.string() }),
  ),
  enrollments: z.array(
    z.object({ courseId: z.string().uuid(), status: z.string(), enrolledAt: z.string().datetime() }),
  ),
  notes: z.array(
    z.object({ lessonId: z.string().uuid(), body: z.string(), createdAt: z.string().datetime() }),
  ),
  questions: z.array(
    z.object({ lessonId: z.string().uuid(), body: z.string(), createdAt: z.string().datetime() }),
  ),
  /**
   * What the export deliberately omits, and why — named in the document itself so the person
   * handing it to a data subject does not have to guess whether something is missing or absent.
   */
  omitted: z.array(z.object({ what: z.string(), reason: z.string() })),
});

export type RetentionSubject = z.infer<typeof retentionSubjectSchema>;
export type RetentionPolicy = z.infer<typeof retentionPolicySchema>;
export type UpsertRetentionPolicyDto = z.infer<typeof upsertRetentionPolicySchema>;
export type LegalHold = z.infer<typeof legalHoldSchema>;
export type CreateLegalHoldDto = z.infer<typeof createLegalHoldSchema>;
export type ReleaseLegalHoldDto = z.infer<typeof releaseLegalHoldSchema>;
export type DsrKind = z.infer<typeof dsrKindSchema>;
export type DsrStatus = z.infer<typeof dsrStatusSchema>;
export type DsrRequest = z.infer<typeof dsrRequestSchema>;
export type CreateDsrRequestDto = z.infer<typeof createDsrRequestSchema>;
export type DecideDsrRequestDto = z.infer<typeof decideDsrRequestSchema>;
export type DsrExport = z.infer<typeof dsrExportSchema>;

/** One audit row, flattened for an export. Assembled by the API from its own rows. */
export interface AuditExportRow {
  createdAt: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ip: string | null;
  correlationId: string | null;
  hash: string;
}

/**
 * The audit log as CSV (`audit.log.export`).
 *
 * `before`/`after` are deliberately **not** columns. They are arbitrarily deep JSON, and
 * flattening them into a cell produces something no spreadsheet can read and no auditor can
 * verify — the per-entry diff view is where those belong. The `hash` is included instead, so an
 * exported extract can be checked against the chain it came from.
 */
export function auditLogsToCsv(rows: AuditExportRow[]): string {
  return toCsv(
    ['When', 'Actor', 'Action', 'Entity type', 'Entity id', 'IP', 'Correlation id', 'Hash'],
    rows.map((r) => [
      r.createdAt,
      r.actorId ?? '',
      r.action,
      r.entityType,
      r.entityId ?? '',
      r.ip ?? '',
      r.correlationId ?? '',
      r.hash,
    ]),
  );
}
