'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import type { Member, MemberSession } from '@akechi/contracts';
import { Button, controlClass, useCan } from '@akechi/ui';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

const inputClass = controlClass('md');

/**
 * One person's record and their devices (E2).
 *
 * What an institute may change is narrow on purpose, and the panel shows exactly that boundary:
 * the name and the *membership* status are editable; the email address is not, because it is the
 * account's identity and its login, shared with every other institute the person belongs to.
 * Rendering it as text rather than a disabled input says so without needing a tooltip.
 *
 * "Remove" ends the membership, not the account — the button says so, because "delete user" would
 * promise something else entirely, and destroying a person is an erasure (E4) with its own trail.
 */
export function MemberProfile({
  member,
  sessions,
  isSelf,
}: {
  member: Member;
  sessions: MemberSession[] | null;
  isSelf: boolean;
}) {
  const t = useTranslations('access');
  const format = useFormatter();
  const router = useRouter();
  const { refresh, refreshing } = useRefresh();
  const { can } = useCan();

  const [name, setName] = useState(member.name);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [confirmingImpersonate, setConfirmingImpersonate] = useState(false);

  const mayUpdate = can('identity.user.update');
  const mayDelete = can('identity.user.delete');
  const mayRevokeSession = can('identity.session.delete');
  const suspended = member.membershipStatus !== 'ACTIVE';

  async function send(path: string, init: RequestInit, key: string, noteKey?: string) {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      const res = await fetch(path, init);
      if (!res.ok) throw new Error(await problemMessage(res));
      if (noteKey) setNote(t(noteKey as 'savedProfile'));
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  /**
   * Named handlers rather than inline `async` ones: `no-misused-promises` rejects handing a
   * promise-returning function straight to `onClick`, because a rejection there is unhandled.
   */
  async function removeMember() {
    const ok = await send(`/api/users/${member.id}`, { method: 'DELETE' }, 'remove');
    if (ok) router.push('/admin/users');
  }

  async function startImpersonation() {
    setBusy('impersonate');
    setError(null);
    try {
      const res = await fetch('/api/users/impersonate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: member.id }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      // A full navigation, not a router push: the session cookie has just been replaced, and every
      // cached server-rendered page in this tab belongs to the previous identity.
      window.location.href = '/dashboard';
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm text-fg">
          {note}
        </p>
      )}

      <section aria-labelledby="profile-heading" className="rounded-lg border border-border bg-surface p-4">
        <h2 id="profile-heading" className="text-sm font-semibold text-fg">
          {t('profileTitle')}
        </h2>

        {/* The email is the account's identity across institutes — shown, never edited here. */}
        <p className="mt-1 text-sm text-fg-muted">{t('emailFixed', { email: member.email })}</p>

        {mayUpdate ? (
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(
                `/api/users/${member.id}`,
                {
                  method: 'PATCH',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ name }),
                },
                'name',
                'savedProfile',
              );
            }}
          >
            <div className="min-w-48 flex-1 space-y-1">
              <label htmlFor="member-name" className="block text-sm font-medium text-fg">
                {t('nameLabel')}
              </label>
              <input
                id="member-name"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>
            <Button type="submit" disabled={busy === 'name' || refreshing}>
              {busy === 'name' ? t('saving') : t('save')}
            </Button>
          </form>
        ) : (
          <p className="mt-3 text-sm text-fg">{member.name}</p>
        )}

        <p className="mt-3 text-sm text-fg-muted">
          {t('membershipStatus', {
            status: t(`memberStatus_${member.membershipStatus}` as 'memberStatus_ACTIVE'),
          })}
        </p>

        {mayUpdate && !isSelf && (
          <Button
            className="mt-2"
            variant="secondary"
            disabled={busy === 'status' || refreshing}
            onClick={() =>
              void send(
                `/api/users/${member.id}`,
                {
                  method: 'PATCH',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ membershipStatus: suspended ? 'ACTIVE' : 'SUSPENDED' }),
                },
                'status',
                'savedProfile',
              )
            }
          >
            {busy === 'status' ? t('saving') : suspended ? t('reactivate') : t('suspendMember')}
          </Button>
        )}
        {isSelf && <p className="mt-2 text-xs text-fg-muted">{t('cannotChangeSelf')}</p>}
      </section>

      {/* ---- Impersonation ---- */}
      {can('identity.user.impersonate') && !isSelf && member.membershipStatus === 'ACTIVE' && (
        <section
          aria-labelledby="impersonate-heading"
          className="rounded-lg border border-border bg-surface p-4"
        >
          <h2 id="impersonate-heading" className="text-sm font-semibold text-fg">
            {t('impersonateTitle')}
          </h2>
          {/* Both consequences stated before the click: the admin's own session ends, and every
              action is recorded against both people. Neither is a surprise worth discovering. */}
          <p className="mt-1 text-sm text-fg-muted">{t('impersonateExplain')}</p>

          {confirmingImpersonate ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="danger"
                disabled={busy === 'impersonate'}
                onClick={() => void startImpersonation()}
              >
                {busy === 'impersonate' ? t('starting') : t('confirmImpersonate')}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmingImpersonate(false)}>
                {t('cancel')}
              </Button>
            </div>
          ) : (
            <Button className="mt-3" variant="secondary" onClick={() => setConfirmingImpersonate(true)}>
              {t('impersonate', { name: member.name })}
            </Button>
          )}
        </section>
      )}

      {/* ---- Devices ---- */}
      {sessions && (
        <section
          aria-labelledby="sessions-heading"
          className="rounded-lg border border-border bg-surface p-4"
        >
          <h2 id="sessions-heading" className="text-sm font-semibold text-fg">
            {t('sessionsTitle')}
          </h2>
          <p className="mt-1 text-sm text-fg-muted">{t('sessionsSubtitle')}</p>

          {sessions.length === 0 ? (
            <p className="mt-3 text-sm text-fg-muted">{t('sessionsNone')}</p>
          ) : (
            <ul data-testid="member-sessions" className="mt-3 space-y-2">
              {sessions.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate text-fg">{s.userAgent ?? t('unknownDevice')}</p>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      {t('sessionSeen', {
                        ip: s.ip ?? '—',
                        date: format.dateTime(new Date(s.lastSeenAt), {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }),
                      })}
                    </p>
                  </div>
                  {mayRevokeSession && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy === `session:${s.id}`}
                      aria-label={t('revokeSessionOn', { device: s.userAgent ?? t('unknownDevice') })}
                      onClick={() =>
                        void send(
                          `/api/users/${member.id}/sessions/${s.id}`,
                          { method: 'DELETE' },
                          `session:${s.id}`,
                        )
                      }
                    >
                      {t('revokeSession')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ---- Removal, last and separated: it is the one action here that cannot be undone
              from this screen. ---- */}
      {mayDelete && !isSelf && (
        <section aria-labelledby="remove-heading" className="rounded-lg border border-border bg-surface p-4">
          <h2 id="remove-heading" className="text-sm font-semibold text-fg">
            {t('removeTitle')}
          </h2>
          <p className="mt-1 text-sm text-fg-muted">{t('removeExplain')}</p>

          {confirmingRemove ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="danger"
                disabled={busy === 'remove' || refreshing}
                onClick={() => void removeMember()}
              >
                {busy === 'remove' ? t('removing') : t('confirmRemove')}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmingRemove(false)}>
                {t('cancel')}
              </Button>
            </div>
          ) : (
            <Button className="mt-3" variant="secondary" onClick={() => setConfirmingRemove(true)}>
              {t('removeFromInstitute')}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
