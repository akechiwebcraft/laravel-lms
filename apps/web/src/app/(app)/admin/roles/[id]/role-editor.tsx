'use client';

import { useMemo, useState } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { PermissionCatalog, RoleAssignment, RoleSummary } from '@akechi/contracts';
import { Button, controlClass, useCan } from '@akechi/ui';
import {
  buildMatrix,
  diffPermissions,
  moduleKeys,
  moduleLabel,
  toggleKey,
  toggleModule,
} from '../../../../../lib/permission-matrix';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * The permission matrix.
 *
 * Three decisions worth stating:
 *
 * 1. **The diff is shown before the save.** `PATCH /authz/roles/:id` replaces the entire
 *    grant set, so a stale tab that submits its own idea of the list silently revokes
 *    anything added elsewhere. "Adds 2, removes 1" is the difference between an informed
 *    save and an accident.
 * 2. **A system role renders read-only.** The API refuses to modify one; a disabled matrix
 *    is honest, an enabled one that 403s on save is not.
 * 3. **Search filters what is shown, never what is counted.** A module-level "grant all"
 *    while a filter is active applies to the whole module — see `buildMatrix`, where that
 *    rule is unit-tested, because the alternative silently drops grants nobody can see.
 */
export function RoleEditor({
  role,
  catalog,
  assignments,
}: {
  role: RoleSummary;
  catalog: PermissionCatalog;
  assignments: RoleAssignment[];
}) {
  const t = useTranslations('roles');
  const { refresh } = useRefresh();
  const { can } = useCan();

  const original = useMemo(() => role.permissions.map((p) => p.permissionKey), [role.permissions]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(original));
  const [query, setQuery] = useState('');
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const readOnly = role.isSystem || !can('authz.role.update');
  const matrix = useMemo(() => buildMatrix(catalog, selected, query), [catalog, selected, query]);
  const diff = useMemo(() => diffPermissions(original, selected), [original, selected]);
  const detailsChanged = name !== role.name || description !== (role.description ?? '');

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch(`/api/authz/roles/${role.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          description: description || undefined,
          permissions: [...selected],
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setSaved(true);
      // Grants are re-resolved from the permission version, so anyone holding this role
      // sees the change within a minute without signing out.
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="role-editor-heading" className="mx-auto w-full max-w-4xl">
      <nav aria-label={t('breadcrumb')} className="mb-3 text-sm">
        <Link href="/admin/roles" className="text-brand-600 underline">
          {t('title')}
        </Link>
        <span className="mx-1.5 text-fg-muted">/</span>
        <span className="text-fg-muted">{role.name}</span>
      </nav>

      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="role-editor-heading" className="text-xl font-semibold text-fg">
            {role.name}
          </h1>
          {role.isSystem && (
            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-caption text-fg-muted">
              {t('systemRole')}
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-fg-muted">
          <code>{role.key}</code>
          {' · '}
          {t('permissionCount', { count: selected.size })}
          {' · '}
          {t('holderCount', { count: role._count.assignments })}
        </p>
        {role.isSystem && <p className="mt-2 text-sm text-fg-muted">{t('systemRoleHint')}</p>}
      </header>

      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}
      {saved && !diff.changed && !detailsChanged && (
        <p role="status" className="mb-4 text-sm text-fg">
          {t('savedNotice')}
        </p>
      )}

      {!readOnly && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="role-name" className="block text-sm font-medium text-fg">
              {t('nameLabel')}
            </label>
            <input
              id="role-name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              className={controlClass('md', 'w-full')}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="role-description" className="block text-sm font-medium text-fg">
              {t('descriptionLabel')}
            </label>
            <input
              id="role-description"
              value={description}
              maxLength={300}
              onChange={(e) => setDescription(e.target.value)}
              className={controlClass('md', 'w-full')}
            />
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:max-w-xs">
          <label htmlFor="permission-search" className="mb-1.5 block text-sm font-medium text-fg">
            {t('searchLabel')}
          </label>
          <input
            id="permission-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className={controlClass('md', 'w-full')}
          />
        </div>
        <p className="text-sm text-fg-muted">{t('catalogTotal', { count: catalog.total })}</p>
      </div>

      {matrix.length === 0 ? (
        <p className="rounded-lg border border-border px-4 py-6 text-center text-sm text-fg-muted">
          {t('noPermissionMatch', { query })}
        </p>
      ) : (
        <ul className="space-y-3" data-testid="permission-matrix">
          {matrix.map((group) => (
            <li key={group.module} className="rounded-lg border border-border bg-surface">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
                <h2 className="text-sm font-semibold text-fg">{moduleLabel(group.module)}</h2>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-fg-muted">
                    {t('moduleSelected', {
                      selected: group.selectedCount,
                      total: (catalog.modules[group.module] ?? []).length,
                    })}
                  </span>
                  {!readOnly && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
                      <input
                        type="checkbox"
                        checked={group.all}
                        ref={(el) => {
                          // Tri-state: "some" is neither checked nor unchecked, and only the
                          // DOM can express that.
                          if (el) el.indeterminate = group.some;
                        }}
                        onChange={(e) =>
                          setSelected((prev) =>
                            toggleModule(prev, moduleKeys(catalog, group.module), e.target.checked),
                          )
                        }
                        className="h-4 w-4 rounded border-border accent-brand"
                      />
                      {t('selectAll')}
                    </label>
                  )}
                </div>
              </div>

              <ul className="divide-y divide-border">
                {group.permissions.map((permission) => (
                  <li key={permission.key} className="px-4 py-2.5">
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selected.has(permission.key)}
                        disabled={readOnly}
                        onChange={() => setSelected((prev) => toggleKey(prev, permission.key))}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-brand disabled:opacity-50"
                      />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <code className="text-sm text-fg">{permission.key}</code>
                          {permission.sensitive && (
                            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-caption text-fg-muted">
                              {t('sensitive')}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-fg-muted">{permission.description}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        <div className="sticky bottom-0 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-bg py-4">
          <p className="text-sm text-fg-muted" role="status">
            {diff.changed
              ? t('pendingChanges', { added: diff.added.length, removed: diff.removed.length })
              : detailsChanged
                ? t('pendingDetails')
                : t('noChanges')}
          </p>
          <div className="flex gap-2">
            <Button onClick={() => void save()} disabled={busy || (!diff.changed && !detailsChanged)}>
              {busy ? t('saving') : t('saveChanges')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setSelected(new Set(original));
                setName(role.name);
                setDescription(role.description ?? '');
                setError(null);
              }}
              disabled={busy || (!diff.changed && !detailsChanged)}
            >
              {t('discard')}
            </Button>
          </div>
        </div>
      )}

      {assignments.length > 0 && (
        <section aria-labelledby="holders-heading" className="mt-8">
          <h2 id="holders-heading" className="text-sm font-semibold text-fg">
            {t('holdersTitle', { count: assignments.length })}
          </h2>
          <ul className="mt-2 space-y-1.5">
            {assignments.map((a) => (
              <li key={a.id} className="text-sm text-fg-muted">
                <Link href={`/admin/users/${a.user.id}` as Route} className="text-brand-600 underline">
                  {a.user.name}
                </Link>{' '}
                <span className="text-xs">({a.user.email})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
