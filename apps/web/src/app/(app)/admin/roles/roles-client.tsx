'use client';

import { useState } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { RoleSummary } from '@akechi/contracts';
import { Button, controlClass, EmptyState, useCan } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

interface Template {
  key: string;
  name: string;
  description: string;
  grants: number;
}

/**
 * The roles list.
 *
 * Two ways in, deliberately: **from a template** (the six shapes in `@akechi/authz`, which is
 * what a new institute wants) and **from empty** (which is what a real customer wants three
 * months later). A system role renders as read-only — the API refuses to modify or delete
 * one, so offering the control would be offering a 403.
 */
export function RolesClient({ initial, templates }: { initial: RoleSummary[]; templates: Template[] }) {
  const t = useTranslations('roles');
  const router = useRouter();
  const { refresh, refreshing } = useRefresh();
  const { can } = useCan();
  const [roles, setRoles] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const mayCreate = can('authz.role.create');
  const mayDelete = can('authz.role.delete');

  async function send(url: string, init: RequestInit, onDone: () => void) {
    setError(null);
    try {
      const res = await fetch(url, init);
      if (!res.ok) throw new Error(await problemMessage(res));
      onDone();
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  async function createFromTemplate(templateKey: string) {
    setBusy(`template:${templateKey}`);
    await send(
      '/api/authz/roles/from-template',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ templateKey }),
      },
      () => undefined,
    );
  }

  async function remove(role: RoleSummary) {
    setBusy(`delete:${role.id}`);
    await send(`/api/authz/roles/${role.id}`, { method: 'DELETE' }, () => {
      setRoles((prev) => prev.filter((r) => r.id !== role.id));
    });
  }

  return (
    <section aria-labelledby="roles-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="roles-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        {mayCreate && (
          <Button onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
            {t('newRole')}
          </Button>
        )}
      </header>

      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}

      {creating && mayCreate && (
        <CreateRoleForm
          onCancel={() => setCreating(false)}
          onCreated={(id) => router.push(`/admin/roles/${id}` as Route)}
          setError={setError}
        />
      )}

      {roles.length === 0 ? (
        <EmptyState
          title={t('empty')}
          description={mayCreate ? t('emptyHint') : t('emptyHintReadOnly')}
          // `action` is required by design (rule 14). A reader who cannot create a role still
          // gets a way out rather than a dead end.
          action={
            mayCreate
              ? { label: t('newRole'), onClick: () => setCreating(true) }
              : { label: t('backToAdmin'), href: '/admin' }
          }
        />
      ) : (
        <ul className="space-y-2" data-testid="role-list">
          {roles.map((role) => (
            <li
              key={role.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/admin/roles/${role.id}` as Route}
                    className="truncate font-medium text-fg hover:text-brand"
                  >
                    {role.name}
                  </Link>
                  {role.isSystem && (
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-caption text-fg-muted">
                      {t('systemRole')}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-fg-muted">
                  <code>{role.key}</code>
                  {' · '}
                  {t('permissionCount', { count: role.permissions.length })}
                  {' · '}
                  {t('holderCount', { count: role._count.assignments })}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href={`/admin/roles/${role.id}` as Route}
                  className="text-sm font-medium text-brand-600 hover:underline"
                >
                  {role.isSystem ? t('view') : t('edit')}
                </Link>
                {mayDelete && !role.isSystem && (
                  <button
                    type="button"
                    onClick={() => void remove(role)}
                    disabled={busy === `delete:${role.id || refreshing}`}
                    aria-label={t('deleteRole', { name: role.name })}
                    className="inline-flex h-8 w-8 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
                  >
                    <Icon name="Trash2" size={16} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {mayCreate && templates.length > 0 && (
        <section aria-labelledby="templates-heading" className="mt-8">
          <h2 id="templates-heading" className="text-sm font-semibold text-fg">
            {t('templatesTitle')}
          </h2>
          <p className="mt-1 text-sm text-fg-muted">{t('templatesSubtitle')}</p>
          <ul className="mt-3 space-y-2">
            {templates.map((tpl) => (
              <li
                key={tpl.key}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-fg">{tpl.name}</p>
                  <p className="mt-0.5 text-xs text-fg-muted">{tpl.description}</p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => void createFromTemplate(tpl.key)}
                  disabled={busy === `template:${tpl.key || refreshing}`}
                >
                  {busy === `template:${tpl.key}` ? t('creating') : t('useTemplate')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

/** A blank role: key, name, no permissions. The editor is where grants are chosen. */
function CreateRoleForm({
  onCancel,
  onCreated,
  setError,
}: {
  onCancel: () => void;
  onCreated: (roleId: string) => void;
  setError: (message: string | null) => void;
}) {
  const t = useTranslations('roles');
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  /** `Course Designer` → `course-designer`; the administrator can still override it. */
  function suggestKey(value: string): string {
    return value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  const [keyTouched, setKeyTouched] = useState(false);
  const effectiveKey = keyTouched ? key : suggestKey(name);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/authz/roles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: effectiveKey, name, permissions: [] }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const created = (await res.json()) as { data?: { id: string }; id?: string };
      const id = created.data?.id ?? created.id;
      if (id) onCreated(id);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  const inputClass = controlClass('md');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="mb-6 rounded-lg border border-border bg-surface p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="role-name" className="block text-sm font-medium text-fg">
            {t('nameLabel')}
          </label>
          <input
            id="role-name"
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="role-key" className="block text-sm font-medium text-fg">
            {t('keyLabel')}
          </label>
          <input
            id="role-key"
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={80}
            value={effectiveKey}
            onChange={(e) => {
              setKeyTouched(true);
              setKey(e.target.value);
            }}
            aria-describedby="role-key-hint"
            className={inputClass}
          />
          <p id="role-key-hint" className="text-xs text-fg-muted">
            {t('keyHint')}
          </p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button type="submit" disabled={busy || name.length < 2}>
          {busy ? t('creating') : t('createRole')}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
