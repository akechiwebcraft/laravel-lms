import { z } from 'zod';
import { reportFilterSchema } from '../analytics/report.schema';

/**
 * Bulk actions, exports and saved views (E24).
 *
 * Three things that every list screen wants and that nothing should implement twice. The design
 * rule they share: **a bulk action, an export and a view all borrow their authority from
 * somewhere else.** Selecting fifty enquiries and reassigning them is fifty reassignments, so it
 * needs `crm.lead.assign` and nothing new. Exporting enrolments is reading enrolments, so it
 * needs `learn.enrollment.view` on top of `data.export.create`. A view holds a query, never rows,
 * so sharing one discloses the question and not the answer.
 */

// ---- saved views ----

export const savedViewSchema = z.object({
  id: z.string().uuid(),
  entity: z.string(),
  name: z.string(),
  /** The screen's own filters, as the query string it was showing. Never rows. */
  filters: z.record(z.string()),
  isShared: z.boolean(),
  isDefault: z.boolean(),
  ownerId: z.string().uuid(),
  isOwn: z.boolean(),
  createdAt: z.string().datetime(),
});
export type SavedView = z.infer<typeof savedViewSchema>;

export const savedViewListSchema = z.object({ items: z.array(savedViewSchema) });
export type SavedViewList = z.infer<typeof savedViewListSchema>;

export const writeSavedViewSchema = z.object({
  entity: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(80),
  filters: z.record(z.string().max(200)).default({}),
  isShared: z.boolean().default(false),
  /** One default per person per screen; the service clears any previous one. */
  isDefault: z.boolean().default(false),
});
export type WriteSavedViewDto = z.infer<typeof writeSavedViewSchema>;

// ---- exports ----

export const exportJobStatusSchema = z.enum(['PENDING', 'RUNNING', 'READY', 'FAILED', 'EXPIRED']);
export type ExportJobStatus = z.infer<typeof exportJobStatusSchema>;

export const exportJobSchema = z.object({
  id: z.string().uuid(),
  entity: z.string(),
  status: exportJobStatusSchema,
  filename: z.string(),
  rowCount: z.number().int().nullable(),
  error: z.string().nullable(),
  /** The file stops existing on its own; a spreadsheet of personal data should not linger. */
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
});
export type ExportJob = z.infer<typeof exportJobSchema>;

export const exportJobListSchema = z.object({ items: z.array(exportJobSchema) });
export type ExportJobList = z.infer<typeof exportJobListSchema>;

export const createExportSchema = z.object({
  /** A REPORT_ENTITIES key — the same closed registry the report builder uses. */
  entity: z.string().min(1),
  columns: z.array(z.string().min(1)).min(1).max(30),
  filters: z.array(reportFilterSchema).max(10).default([]),
});
export type CreateExportDto = z.infer<typeof createExportSchema>;

/** How long a produced file stays downloadable. */
export const EXPORT_TTL_HOURS = 24;

export function exportExpiry(from: Date): Date {
  return new Date(from.getTime() + EXPORT_TTL_HOURS * 60 * 60 * 1000);
}

/**
 * The storage key for an export.
 *
 * Tenant-prefixed and uuid-named: the prefix keeps one institute's files in their own place, and
 * the uuid means the key cannot be guessed from the report's name — a download URL is not a
 * permission, but it should not be an invitation either.
 */
export function exportStorageKey(tenantId: string, jobId: string): string {
  return `exports/${tenantId}/${jobId}.csv`;
}

// ---- bulk actions ----

/**
 * The actions a selection can be put through, and the permission each one borrows.
 *
 * A bulk action is the authority of the actions it performs (the E12.2 precedent: applying a
 * generated outline needs all three create keys, not a new "apply" key). So there is no
 * `crm.lead.bulk` — reassigning fifty enquiries is `crm.lead.assign`, fifty times.
 */
export const bulkLeadActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('assign'), ownerId: z.string().uuid().nullable() }),
  z.object({
    action: z.literal('move'),
    stageId: z.string().uuid(),
    lostReason: z.string().max(500).nullish(),
  }),
  z.object({ action: z.literal('delete') }),
]);
export type BulkLeadAction = z.infer<typeof bulkLeadActionSchema>;

export const bulkLeadsSchema = z.object({
  /** A cap, because a selection of ten thousand is a report, not an action. */
  ids: z.array(z.string().uuid()).min(1).max(500),
  action: bulkLeadActionSchema,
});
export type BulkLeadsDto = z.infer<typeof bulkLeadsSchema>;

export const bulkResultSchema = z.object({
  /** Per row, because one bad id must never cost the other 499 (the import-report rule). */
  succeeded: z.number().int().nonnegative(),
  failed: z.array(z.object({ id: z.string(), reason: z.string() })),
});
export type BulkResult = z.infer<typeof bulkResultSchema>;

/** The permission a bulk action borrows. Exported so the UI gates the control on the same key. */
export function bulkPermission(action: BulkLeadAction['action']): string {
  switch (action) {
    case 'assign':
      return 'crm.lead.assign';
    case 'move':
      return 'crm.lead.update';
    case 'delete':
      return 'crm.lead.delete';
  }
}
