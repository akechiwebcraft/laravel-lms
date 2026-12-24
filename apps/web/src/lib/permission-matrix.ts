import type { PermissionCatalog, PermissionDefinition } from '@akechi/contracts';

/**
 * Pure helpers behind the role editor's permission matrix.
 *
 * They are separated from the component for the usual reason — a matrix over ~120 keys has
 * real logic in it (grouping, filtering, partial module state, diffing against what was
 * saved) and none of that needs React to be tested. See `permission-matrix.spec.ts`.
 */

export interface MatrixModule {
  /** The key's first segment: `course`, `learn`, `authz`, … */
  module: string;
  permissions: PermissionDefinition[];
  /** How many of this module's permissions the role currently grants. */
  selectedCount: number;
  /** True when every permission in the module is granted. */
  all: boolean;
  /** True when some — but not all — are granted. Drives the tri-state module checkbox. */
  some: boolean;
}

/**
 * Group the catalog into modules, in a stable order, annotated with the selection state of
 * the role being edited. Modules are sorted alphabetically rather than by the catalog's
 * declaration order: an editor is something people scan for a name, not read as a narrative.
 */
export function buildMatrix(
  catalog: PermissionCatalog,
  selected: ReadonlySet<string>,
  query = '',
): MatrixModule[] {
  const needle = query.trim().toLowerCase();

  return Object.entries(catalog.modules)
    .map(([module, permissions]) => {
      const visible = needle
        ? permissions.filter(
            (p) =>
              p.key.toLowerCase().includes(needle) ||
              p.description.toLowerCase().includes(needle) ||
              module.toLowerCase().includes(needle),
          )
        : permissions;

      // Counts describe the WHOLE module, not the filtered view: a "select all" that only
      // took the search results would silently drop grants the administrator cannot see.
      const selectedCount = permissions.filter((p) => selected.has(p.key)).length;

      return {
        module,
        permissions: visible,
        selectedCount,
        all: permissions.length > 0 && selectedCount === permissions.length,
        some: selectedCount > 0 && selectedCount < permissions.length,
      };
    })
    .filter((m) => m.permissions.length > 0)
    .sort((a, b) => a.module.localeCompare(b.module));
}

/** Every key in a module, for the module-level toggle. */
export function moduleKeys(catalog: PermissionCatalog, module: string): string[] {
  return (catalog.modules[module] ?? []).map((p) => p.key);
}

/** Add or remove a whole module's keys, leaving the rest of the selection alone. */
export function toggleModule(
  selected: ReadonlySet<string>,
  keys: readonly string[],
  grant: boolean,
): Set<string> {
  const next = new Set(selected);
  for (const key of keys) {
    if (grant) next.add(key);
    else next.delete(key);
  }
  return next;
}

export function toggleKey(selected: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(selected);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export interface PermissionDiff {
  added: string[];
  removed: string[];
  get changed(): boolean;
}

/**
 * What a save would actually change.
 *
 * The editor shows this before writing, because "update role" replaces the entire grant set
 * server-side: a stale tab that re-submits its own idea of the list would quietly revoke
 * anything added elsewhere. Seeing "removes 3" is the difference between an informed save
 * and an accident.
 */
export function diffPermissions(original: readonly string[], selected: ReadonlySet<string>): PermissionDiff {
  const before = new Set(original);
  const added = [...selected].filter((k) => !before.has(k)).sort();
  const removed = [...before].filter((k) => !selected.has(k)).sort();
  return {
    added,
    removed,
    get changed() {
      return added.length > 0 || removed.length > 0;
    },
  };
}

/** `authz.role.create` → `Authz`. Display only; the key itself is never translated. */
export function moduleLabel(module: string): string {
  return module.charAt(0).toUpperCase() + module.slice(1);
}
