/**
 * Permission matching — the single implementation shared by the API guard and the
 * frontend `<Can>` component. There is exactly one dialect: `module.resource.action`.
 *
 * Importing this file in both places is deliberate: a divergence between what the
 * server enforces and what the UI shows is structurally impossible if there is only
 * one matcher. See docs/06-RBAC.md §1.
 */

export type PermissionKey = string; // `${module}.${resource}.${action}`

const PART_COUNT = 3;

export class InvalidPermissionKeyError extends Error {
  constructor(key: string) {
    super(
      `Invalid permission key "${key}". Expected exactly ${PART_COUNT} dot-separated parts ` +
        `in the form module.resource.action (wildcards allowed in grants only).`,
    );
    this.name = 'InvalidPermissionKeyError';
  }
}

/** A required key must be fully specified — no wildcards. Grants may contain them. */
export function assertConcreteKey(key: string): asserts key is PermissionKey {
  const parts = key.split('.');
  if (parts.length !== PART_COUNT || parts.some((p) => p.length === 0 || p === '*')) {
    throw new InvalidPermissionKeyError(key);
  }
}

/**
 * Does `grant` satisfy `required`?
 *
 *   '*'                          matches everything
 *   'course.*'                   matches every course permission
 *   'course.course.*'            matches every action on course.course
 *   'course.course.publish'      matches only itself
 *
 * A wildcard is only meaningful as a whole segment; `cour*.course.view` is not
 * supported and never matches. Partial-segment globs invite exactly the kind of
 * near-miss that makes an authorization system untrustworthy.
 */
export function grantSatisfies(grant: string, required: PermissionKey): boolean {
  if (grant === '*') return true;

  const g = grant.split('.');
  const r = required.split('.');
  if (g.length > r.length) return false;

  for (let i = 0; i < g.length; i += 1) {
    if (g[i] === '*') return true; // trailing wildcard covers the rest
    if (g[i] !== r[i]) return false;
  }

  // Equal length and every segment matched, e.g. grant 'a.b.c' vs required 'a.b.c'.
  // A shorter non-wildcard grant ('course.course') does NOT imply its children —
  // implication must be explicit via '*'.
  return g.length === r.length;
}

/** Does any grant in the set satisfy the required key? */
export function can(grants: readonly string[], required: PermissionKey): boolean {
  assertConcreteKey(required);
  return grants.some((g) => grantSatisfies(g, required));
}

/** Every required key must be satisfied. */
export function canAll(grants: readonly string[], required: readonly PermissionKey[]): boolean {
  return required.every((key) => can(grants, key));
}

/** At least one required key must be satisfied. */
export function canAny(grants: readonly string[], required: readonly PermissionKey[]): boolean {
  return required.some((key) => can(grants, key));
}

/**
 * Resolution with explicit denies. DENY always wins, whatever its specificity —
 * an administrator who revokes something expects it revoked, not out-argued by a
 * more specific ALLOW elsewhere. See docs/06-RBAC.md §1.4.
 */
export function resolve(
  required: PermissionKey,
  grants: readonly string[],
  denies: readonly string[] = [],
): boolean {
  if (denies.some((d) => grantSatisfies(d, required))) return false;
  return can(grants, required);
}

/** Split a key for display/grouping in the role editor. */
export function parseKey(key: PermissionKey): { module: string; resource: string; action: string } {
  assertConcreteKey(key);
  const [module = '', resource = '', action = ''] = key.split('.');
  return { module, resource, action };
}
