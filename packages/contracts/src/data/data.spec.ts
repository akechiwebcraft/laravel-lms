import { describe, it, expect } from 'vitest';
import {
  bulkLeadsSchema,
  bulkPermission,
  createExportSchema,
  exportExpiry,
  exportStorageKey,
  writeSavedViewSchema,
} from './data.schema';

const ID = '11111111-1111-4111-8111-111111111111';
const TENANT = '22222222-2222-4222-8222-222222222222';

describe('bulk actions', () => {
  it('borrow the permission of the action they perform, rather than minting a new one', () => {
    expect(bulkPermission('assign')).toBe('crm.lead.assign');
    expect(bulkPermission('move')).toBe('crm.lead.update');
    expect(bulkPermission('delete')).toBe('crm.lead.delete');
  });

  it('refuse an empty selection and cap a huge one', () => {
    expect(bulkLeadsSchema.safeParse({ ids: [], action: { action: 'delete' } }).success).toBe(false);
    expect(
      bulkLeadsSchema.safeParse({
        ids: Array.from({ length: 501 }, () => ID),
        action: { action: 'delete' },
      }).success,
    ).toBe(false);
    expect(bulkLeadsSchema.safeParse({ ids: [ID], action: { action: 'delete' } }).success).toBe(true);
  });

  it('require a stage to move to, and accept a null owner as "unassign"', () => {
    expect(bulkLeadsSchema.safeParse({ ids: [ID], action: { action: 'move' } }).success).toBe(false);
    expect(
      bulkLeadsSchema.safeParse({ ids: [ID], action: { action: 'assign', ownerId: null } }).success,
    ).toBe(true);
  });
});

describe('exports', () => {
  it('refuse an export of no columns — a file of nothing is a failed download, not an export', () => {
    expect(createExportSchema.safeParse({ entity: 'leads', columns: [] }).success).toBe(false);
  });

  it('name the file by tenant and job id, never by anything a user typed', () => {
    // A guessable key is not a permission, but it should not be an invitation either.
    expect(exportStorageKey(TENANT, ID)).toBe(`exports/${TENANT}/${ID}.csv`);
  });

  it('expire a day after they are asked for', () => {
    const from = new Date('2026-07-27T09:00:00.000Z');
    expect(exportExpiry(from).toISOString()).toBe('2026-07-28T09:00:00.000Z');
  });
});

describe('saved views', () => {
  it('hold a query and nothing else', () => {
    const parsed = writeSavedViewSchema.parse({
      entity: 'leads',
      name: 'My overdue follow-ups',
      filters: { overdue: 'true', ownerId: ID },
    });
    expect(parsed.filters).toEqual({ overdue: 'true', ownerId: ID });
    expect(parsed.isShared).toBe(false);
  });
});
