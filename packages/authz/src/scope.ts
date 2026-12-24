/**
 * Scopes turn "Teacher" into "teacher of *these* courses".
 *
 * A role assignment carries a scope type and an id; the repository layer converts
 * that into a row predicate. Nothing hand-writes a scope filter per query — that is
 * how a leak gets shipped. See docs/06-RBAC.md §1.3.
 */

export const SCOPE_TYPES = [
  'GLOBAL',
  'ORG',
  'TENANT',
  'BRANCH',
  'DEPARTMENT',
  'COURSE',
  'BATCH',
  'RECORD',
] as const;

export type ScopeType = (typeof SCOPE_TYPES)[number];

/** Broadest first. A grant at a broader scope also applies at narrower ones. */
const BREADTH: Record<ScopeType, number> = {
  GLOBAL: 0,
  ORG: 1,
  TENANT: 2,
  BRANCH: 3,
  DEPARTMENT: 4,
  COURSE: 5,
  BATCH: 6,
  RECORD: 7,
};

export interface ScopedGrant {
  permissionKey: string;
  scopeType: ScopeType;
  /** null for GLOBAL/TENANT-wide grants. */
  scopeId: string | null;
}

/** Nearest (narrowest) scope wins when the same permission is granted twice. */
export function nearest(grants: readonly ScopedGrant[]): ScopedGrant | undefined {
  return [...grants].sort((a, b) => BREADTH[b.scopeType] - BREADTH[a.scopeType])[0];
}

export function isBroaderOrEqual(a: ScopeType, b: ScopeType): boolean {
  return BREADTH[a] <= BREADTH[b];
}

/**
 * The row predicate a repository must apply for a set of scoped grants.
 * `null` means unrestricted within the tenant; an empty array means "no rows".
 */
export interface ScopePredicate {
  branchIds: string[] | null;
  departmentIds: string[] | null;
  courseIds: string[] | null;
  batchIds: string[] | null;
  recordIds: string[] | null;
}

export const UNRESTRICTED: ScopePredicate = {
  branchIds: null,
  departmentIds: null,
  courseIds: null,
  batchIds: null,
  recordIds: null,
};

export function buildScopePredicate(grants: readonly ScopedGrant[]): ScopePredicate {
  // A tenant-wide (or broader) grant makes narrower ones redundant.
  if (grants.some((g) => isBroaderOrEqual(g.scopeType, 'TENANT'))) return UNRESTRICTED;

  const bucket = (type: ScopeType): string[] | null => {
    const ids = grants.filter((g) => g.scopeType === type && g.scopeId).map((g) => g.scopeId as string);
    return ids.length > 0 ? Array.from(new Set(ids)) : null;
  };

  const predicate: ScopePredicate = {
    branchIds: bucket('BRANCH'),
    departmentIds: bucket('DEPARTMENT'),
    courseIds: bucket('COURSE'),
    batchIds: bucket('BATCH'),
    recordIds: bucket('RECORD'),
  };

  // No grant at any scope means no rows — deny by default, loudly.
  const anyScope = Object.values(predicate).some((v) => v !== null);
  return anyScope ? predicate : { ...UNRESTRICTED, recordIds: [] };
}
