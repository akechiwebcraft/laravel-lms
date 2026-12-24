'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { Invitation } from '@akechi/contracts';
import { Button, controlClass, EmptyState, useCan } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

/**
 * Pending invitations, plus the form that creates one.
 *
 * After sending, the raw acceptance link is shown once. That is deliberate rather than lazy:
 * the API returns the token because `MAIL_DRIVER=log` is the default (so in development no mail
 * leaves the process) and because addresses bounce. The link is single-use and expires in seven
 * days; it is displayed, never stored client-side.
 */
export function InvitationsClient({
  initial,
  roles,
}: {
  initial: Invitation[];
  roles: { key: string; name: string }[];
}) {
  const t = useTranslations('invitations');
  const format = useFormatter();
  const { refresh } = useRefresh();
  const { can } = useCan();

  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState(roles[0]?.key ?? '');
  const [lastLink, setLastLink] = useState<{ email: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const mayCreate = can('identity.invitation.create');
  const mayRevoke = can('identity.invitation.delete');

  async function invite() {
    setBusy('invite');
    setError(null);
    setLastLink(null);
    try {
      const res = await fetch('/api/invitations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), roleKey }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const created = (await res.json()) as { token?: string; data?: { token?: string } };
      const token = created.token ?? created.data?.token;
      if (token) {
        setLastLink({ email: email.trim(), url: `${window.location.origin}/invite/${token}` });
      }
      setEmail('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  async function revoke(invitation: Invitation) {
    setBusy(invitation.id);
    setError(null);
    try {
      const res = await fetch(`/api/invitations/${invitation.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  const inputClass = controlClass('md');

  return (
    <section aria-labelledby="invitations-heading" className="mx-auto w-full max-w-2xl">
      <header className="mb-6">
        <h1 id="invitations-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}

      {lastLink && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-border bg-surface p-4 text-sm"
          data-testid="invitation-link"
        >
          <p className="font-medium text-fg">{t('sent', { email: lastLink.email })}</p>
          <p className="mt-1 text-xs text-fg-muted">{t('sentHint')}</p>
          <code className="mt-2 block break-all rounded bg-surface-muted px-2 py-1.5 text-xs text-fg">
            {lastLink.url}
          </code>
        </div>
      )}

      {mayCreate && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void invite();
          }}
          className="mb-6 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-4"
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <label htmlFor="invite-email" className="block text-sm font-medium text-fg">
              {t('emailLabel')}
            </label>
            <input
              id="invite-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="invite-role" className="block text-sm font-medium text-fg">
              {t('roleLabel')}
            </label>
            <select
              id="invite-role"
              value={roleKey}
              onChange={(e) => setRoleKey(e.target.value)}
              className={inputClass}
            >
              {roles.map((role) => (
                <option key={role.key} value={role.key}>
                  {role.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={busy === 'invite' || !email.trim() || !roleKey}>
            {busy === 'invite' ? t('sending') : t('send')}
          </Button>
        </form>
      )}

      {initial.length === 0 ? (
        <EmptyState
          title={t('empty')}
          description={mayCreate ? t('emptyHint') : t('emptyHintReadOnly')}
          action={{ label: t('backToMembers'), href: '/admin/users' }}
        />
      ) : (
        <ul className="space-y-2" data-testid="invitation-list">
          {initial.map((invitation) => (
            <li
              key={invitation.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-fg">{invitation.email}</p>
                <p className="mt-0.5 text-xs text-fg-muted">
                  <code>{invitation.roleKey}</code>
                  {' · '}
                  {t('expires', {
                    date: format.dateTime(new Date(invitation.expiresAt), { dateStyle: 'medium' }),
                  })}
                </p>
              </div>
              {mayRevoke && (
                <button
                  type="button"
                  onClick={() => void revoke(invitation)}
                  disabled={busy === invitation.id}
                  aria-label={t('revoke', { email: invitation.email })}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
                >
                  <Icon name="Trash2" size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
