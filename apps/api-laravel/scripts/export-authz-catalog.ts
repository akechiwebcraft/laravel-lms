/**
 * Writes database/seeders/data/authz-catalog.json from packages/authz — the permission catalog
 * and the system role templates, with every wildcard grant already expanded to concrete keys.
 *
 * The catalog's source of truth stays the TypeScript file; the Laravel seeder reads this
 * snapshot so it needs no Node at seed time. Rerun from the repository root after any change
 * to packages/authz:
 *
 *   npx tsx apps/api-laravel/scripts/export-authz-catalog.ts
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PERMISSIONS, ROLE_TEMPLATES } from '../../../packages/authz/src/index';

// The same wildcard expansion the original NestJS seed applied.
function expandGrants(grants: string[]): string[] {
  const keys = new Set<string>();
  for (const grant of grants) {
    if (grant === '*') {
      PERMISSIONS.forEach((p) => keys.add(p.key));
      continue;
    }
    const prefix = grant.endsWith('.*') ? grant.slice(0, -2) : null;
    for (const p of PERMISSIONS) {
      if (prefix ? p.key === prefix || p.key.startsWith(`${prefix}.`) : p.key === grant) {
        keys.add(p.key);
      }
    }
  }
  return [...keys];
}

const snapshot = {
  generatedFrom: 'packages/authz/src/catalog.ts',
  permissions: PERMISSIONS.map((p) => ({
    key: p.key,
    module: p.module,
    resource: p.resource,
    action: p.action,
    description: p.description,
    isSystem: p.isSystem,
    sensitive: p.sensitive ?? false,
  })),
  roles: ROLE_TEMPLATES.map((t) => ({
    key: t.key,
    name: t.name,
    description: t.description,
    permissions: expandGrants(t.grants),
  })),
};

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'database', 'seeders', 'data', 'authz-catalog.json');
writeFileSync(out, `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`${snapshot.permissions.length} permissions, ${snapshot.roles.length} roles → ${out}`);
