'use client';

import { useMemo, useState } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import type { AccessReview, Delegation, Member, RoleSummary } from '@akechi/contracts';
import { Button, controlClass, useCan } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

const inputClass = controlClass('md');

/**
 * Everything about one person's authority, and every control gated on the specific permission
 * that backs it — `authz.assignment.create` for granting a role, `authz.override.create` for a
 * single-permission exception, and so on. A reader without those sees the same facts and no
 * buttons, which is the whole point of splitting those keys in the catalog.
 */
export function MemberAccess({
  member,
  review,
  roles,
  delegations,
}: {
  member: Member;
  review: AccessReview | null;
  roles: RoleSummary[];
  delegations: Delegation[];
}) {
  const t = useTranslations('access');
  const format = useFormatter();
  const { refresh } = useRefresh();
  const { can } = useCan();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const assignments = review?.assignments ?? [];
  const overrides = review?.overrides ?? [];
  const heldRoleIds = useMemo(() => new Set(assignments.map((a) => a.roleId)), [assignments]);
  const assignableRoles = roles.filter((r) => !heldRoleIds.has(r.id) && !r.deletedAt);

  async function send(url: string, init: RequestInit, key: string) {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(url, init);
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <div>
        <nav aria-label={t('breadcrumb')} className="mb-3 text-sm">
          <Link href="/admin/users" className="text-brand-600 underline">
            {t('members')}
          </Link>
          <span className="mx-1.5 text-fg-muted">/</span>
          <span className="text-fg-muted">{member.name}</span>
        </nav>
        <h1 className="text-xl font-semibold text-fg">{member.name}</h1>
        <p className="mt-1 text-sm text-fg-muted">
          {member.email}
          {' · '}
          {t('joined', { date: format.dateTime(new Date(member.joinedAt), { dateStyle: 'medium' }) })}
        </p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {/* ---- Roles ---- */}
      <section aria-labelledby="roles-heading">
        <h2 id="roles-heading" className="text-sm font-semibold text-fg">
          {t('rolesTitle')}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">{t('rolesSubtitle')}</p>

        {assignments.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-fg-muted">
            {t('noRoles')}
          </p>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="assignment-list">
            {assignments.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <Link
                    href={`/admin/roles/${a.roleId}` as Route}
                    className="font-medium text-fg hover:text-brand"
                  >
                    {a.role.name}
                  </Link>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    <code>{a.role.key}</code>
                    {' · '}
                    {t('scope', { scope: a.scopeType })}
                    {a.expiresAt
                      ? ` · ${t('expires', {
                          date: format.dateTime(new Date(a.expiresAt), { dateStyle: 'medium' }),
                        })}`
                      : ''}
                  </p>
                </div>
                {can('authz.assignment.delete') && (
                  <button
                    type="button"
                    onClick={() => void send(`/api/authz/assignments/${a.id}`, { method: 'DELETE' }, a.id)}
                    disabled={busy === a.id}
                    aria-label={t('removeRole', { name: a.role.name })}
                    className="inline-flex h-8 w-8 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
                  >
                    <Icon name="Trash2" size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {can('authz.assignment.create') && assignableRoles.length > 0 && (
          <AssignRoleForm
            roles={assignableRoles}
            userId={member.id}
            busy={busy === 'assign'}
            onSubmit={(body) =>
              send(
                '/api/authz/assignments',
                {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify(body),
                },
                'assign',
              )
            }
          />
        )}
      </section>

      {/* ---- Overrides ---- */}
      <section aria-labelledby="overrides-heading">
        <h2 id="overrides-heading" className="text-sm font-semibold text-fg">
          {t('overridesTitle')}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">{t('overridesSubtitle')}</p>

        {overrides.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-fg-muted">
            {t('noOverrides')}
          </p>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="override-list">
            {overrides.map((o) => (
              <li
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <code className="text-sm text-fg">{o.permissionKey}</code>
                    <span
                      className={
                        o.effect === 'DENY'
                          ? 'rounded bg-surface-muted px-1.5 py-0.5 text-caption text-danger'
                          : 'rounded bg-surface-muted px-1.5 py-0.5 text-caption text-fg-muted'
                      }
                    >
                      {o.effect === 'DENY' ? t('deny') : t('allow')}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {o.reason ?? t('noReason')}
                    {o.expiresAt
                      ? ` · ${t('expires', {
                          date: format.dateTime(new Date(o.expiresAt), { dateStyle: 'medium' }),
                        })}`
                      : ''}
                  </p>
                </div>
                {can('authz.override.delete') && (
                  <button
                    type="button"
                    onClick={() => void send(`/api/authz/overrides/${o.id}`, { method: 'DELETE' }, o.id)}
                    disabled={busy === o.id}
                    aria-label={t('removeOverride', { key: o.permissionKey })}
                    className="inline-flex h-8 w-8 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
                  >
                    <Icon name="Trash2" size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {can('authz.override.create') && (
          <OverrideForm
            userId={member.id}
            busy={busy === 'override'}
            onSubmit={(body) =>
              send(
                '/api/authz/overrides',
                {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify(body),
                },
                'override',
              )
            }
          />
        )}
      </section>

      {/* ---- Delegations ---- */}
      <section aria-labelledby="delegations-heading">
        <h2 id="delegations-heading" className="text-sm font-semibold text-fg">
          {t('delegationsTitle')}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">{t('delegationsSubtitle')}</p>

        {delegations.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-fg-muted">
            {t('noDelegations')}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {delegations.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
              >
                <div className="min-w-0 text-sm">
                  <p className="text-fg">{d.delegatorId === member.id ? t('lendsTo') : t('borrowsFrom')}</p>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {t('until', {
                      date: format.dateTime(new Date(d.endsAt), { dateStyle: 'medium' }),
                    })}
                    {d.reason ? ` · ${d.reason}` : ''}
                  </p>
                </div>
                {can('authz.delegation.create') && (
                  <button
                    type="button"
                    onClick={() => void send(`/api/authz/delegations/${d.id}`, { method: 'DELETE' }, d.id)}
                    disabled={busy === d.id}
                    aria-label={t('revokeDelegation')}
                    className="inline-flex h-8 w-8 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
                  >
                    <Icon name="Trash2" size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---- Access review ---- */}
      <section aria-labelledby="review-heading">
        <h2 id="review-heading" className="text-sm font-semibold text-fg">
          {t('reviewTitle')}
        </h2>
        {review === null ? (
          <p className="mt-1 text-sm text-fg-muted">{t('reviewUnavailable')}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-fg-muted">
              {t('reviewSubtitle', { count: review.effectiveGrants.length, version: review.version })}
            </p>

            {review.effectiveDenies.length > 0 && (
              <div className="mt-3 rounded-lg border border-border bg-surface p-4">
                <h3 className="text-sm font-medium text-fg">{t('deniesTitle')}</h3>
                <p className="mt-1 text-xs text-fg-muted">{t('deniesHint')}</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {review.effectiveDenies.map((key) => (
                    <li key={key}>
                      <code className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-danger">
                        {key}
                      </code>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <details className="mt-3 rounded-lg border border-border bg-surface">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-fg">
                {t('showEffective', { count: review.effectiveGrants.length })}
              </summary>
              <ul
                className="flex flex-wrap gap-1.5 border-t border-border px-4 py-3"
                data-testid="effective-grants"
              >
                {review.effectiveGrants.length === 0 ? (
                  <li className="text-sm text-fg-muted">{t('noGrants')}</li>
                ) : (
                  review.effectiveGrants.map((key) => (
                    <li key={key}>
                      <code className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">{key}</code>
                    </li>
                  ))
                )}
              </ul>
            </details>
          </>
        )}
      </section>
    </div>
  );
}

function AssignRoleForm({
  roles,
  userId,
  busy,
  onSubmit,
}: {
  roles: RoleSummary[];
  userId: string;
  busy: boolean;
  onSubmit: (body: { userId: string; roleId: string; expiresAt?: string }) => Promise<void>;
}) {
  const t = useTranslations('access');
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '');
  const [expiresAt, setExpiresAt] = useState('');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!roleId) return;
        void onSubmit({
          userId,
          roleId,
          // A date input gives a day; the API wants an instant. End of that day, so "expires
          // on the 5th" means the 5th still works.
          ...(expiresAt ? { expiresAt: new Date(`${expiresAt}T23:59:59.000Z`).toISOString() } : {}),
        });
      }}
      className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-4"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <label htmlFor="assign-role" className="block text-sm font-medium text-fg">
          {t('assignRoleLabel')}
        </label>
        <select
          id="assign-role"
          value={roleId}
          onChange={(e) => setRoleId(e.target.value)}
          className={inputClass}
        >
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="assign-expiry" className="block text-sm font-medium text-fg">
          {t('expiryLabel')}
        </label>
        <input
          id="assign-expiry"
          type="date"
          value={expiresAt}
          onChange={(e) => setExpiresAt(e.target.value)}
          className={inputClass}
        />
      </div>
      <Button type="submit" disabled={busy || !roleId}>
        {busy ? t('assigning') : t('assign')}
      </Button>
    </form>
  );
}

function OverrideForm({
  userId,
  busy,
  onSubmit,
}: {
  userId: string;
  busy: boolean;
  onSubmit: (body: {
    userId: string;
    permissionKey: string;
    effect: 'ALLOW' | 'DENY';
    reason?: string;
  }) => Promise<void>;
}) {
  const t = useTranslations('access');
  const [permissionKey, setPermissionKey] = useState('');
  const [effect, setEffect] = useState<'ALLOW' | 'DENY'>('ALLOW');
  const [reason, setReason] = useState('');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit({
          userId,
          permissionKey: permissionKey.trim(),
          effect,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        });
        setPermissionKey('');
        setReason('');
      }}
      className="mt-3 space-y-3 rounded-lg border border-border bg-surface p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="override-key" className="block text-sm font-medium text-fg">
            {t('overrideKeyLabel')}
          </label>
          <input
            id="override-key"
            required
            minLength={5}
            value={permissionKey}
            onChange={(e) => setPermissionKey(e.target.value)}
            placeholder="course.course.publish"
            aria-describedby="override-key-hint"
            className={inputClass}
          />
          <p id="override-key-hint" className="text-xs text-fg-muted">
            {t('overrideKeyHint')}
          </p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="override-effect" className="block text-sm font-medium text-fg">
            {t('effectLabel')}
          </label>
          <select
            id="override-effect"
            value={effect}
            onChange={(e) => setEffect(e.target.value as 'ALLOW' | 'DENY')}
            className={inputClass}
          >
            <option value="ALLOW">{t('allow')}</option>
            <option value="DENY">{t('deny')}</option>
          </select>
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="override-reason" className="block text-sm font-medium text-fg">
          {t('reasonLabel')}
        </label>
        <input
          id="override-reason"
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={inputClass}
        />
      </div>
      <Button type="submit" disabled={busy || permissionKey.trim().length < 5}>
        {busy ? t('adding') : t('addOverride')}
      </Button>
    </form>
  );
}
