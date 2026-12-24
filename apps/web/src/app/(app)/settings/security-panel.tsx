'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { SessionUser, UserSession } from '@akechi/contracts';
import { Button, controlClass } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const MIN_LENGTH = 12;
const inputClass = controlClass('md');

/**
 * Account security: password, second factor, devices.
 *
 * All three endpoints have existed since E2 with nothing calling them — a user could not
 * change their own password, could not turn on the MFA the login flow already supports, and
 * could not see or end a session. No permission keys are involved: these act on the caller's
 * own account, which the API establishes from the token (`@Authenticated()`, not
 * `@RequirePermission`).
 */
export function SecurityPanel({ user, sessions }: { user: SessionUser; sessions: UserSession[] | null }) {
  const t = useTranslations('security');

  return (
    <section aria-labelledby="security-heading" className="space-y-6">
      <div>
        <h2 id="security-heading" className="text-sm font-semibold text-fg">
          {t('title')}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </div>

      <PasswordForm />
      <MfaPanel enabled={user.mfaEnabled} />
      {sessions && <SessionsPanel sessions={sessions} />}
    </section>
  );
}

function PasswordForm() {
  const t = useTranslations('security');
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirm, setConfirm] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (newPassword !== confirm) {
      setError(t('passwordsDoNotMatch'));
      return;
    }
    setState('busy');
    setError(null);
    try {
      const res = await fetch('/api/account/change-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setState('done');
      setCurrent('');
      setNew('');
      setConfirm('');
    } catch (err) {
      setState('idle');
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="rounded-lg border border-border bg-surface p-4"
    >
      <h3 className="text-sm font-medium text-fg">{t('passwordTitle')}</h3>
      {/* Says what actually happens: the API keeps this session and revokes the others. */}
      <p className="mt-1 text-sm text-fg-muted">{t('passwordHint')}</p>

      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      {state === 'done' && (
        <p role="status" className="mt-3 text-sm text-fg">
          {t('passwordChanged')}
        </p>
      )}

      <div className="mt-3 space-y-3">
        <div className="space-y-1.5">
          <label htmlFor="current-password" className="block text-sm font-medium text-fg">
            {t('currentPassword')}
          </label>
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrent(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="new-password" className="block text-sm font-medium text-fg">
              {t('newPassword')}
            </label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_LENGTH}
              value={newPassword}
              onChange={(e) => setNew(e.target.value)}
              aria-describedby="new-password-hint"
              className={inputClass}
            />
            <p id="new-password-hint" className="text-xs text-fg-muted">
              {t('minLength', { min: MIN_LENGTH })}
            </p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="confirm-new-password" className="block text-sm font-medium text-fg">
              {t('confirmPassword')}
            </label>
            <input
              id="confirm-new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_LENGTH}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        <Button type="submit" disabled={state === 'busy' || newPassword.length < MIN_LENGTH}>
          {state === 'busy' ? t('saving') : t('changePassword')}
        </Button>
      </div>
    </form>
  );
}

/** What `POST /auth/mfa/enrol` returns: the shared secret, its otpauth URI, and the codes. */
interface Enrolment {
  secret: string;
  uri: string;
  recoveryCodes: string[];
}

function MfaPanel({ enabled }: { enabled: boolean }) {
  const t = useTranslations('security');
  const { refresh } = useRefresh();
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/account/mfa/enrol', { method: 'POST' });
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data?: Enrolment } & Enrolment;
      const data = body.data ?? body;
      setEnrolment(data);
      if (data.recoveryCodes) setRecoveryCodes(data.recoveryCodes);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/account/mfa/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setEnrolment(null);
      setCode('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/account/mfa', { method: 'DELETE' });
      if (!res.ok) throw new Error(await problemMessage(res));
      setRecoveryCodes(null);
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <h3 className="text-sm font-medium text-fg">{t('mfaTitle')}</h3>
      <p className="mt-1 text-sm text-fg-muted">{enabled ? t('mfaOn') : t('mfaOff')}</p>

      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}

      {recoveryCodes && (
        <div role="status" className="mt-3 rounded-md border border-border bg-surface-muted p-3">
          <p className="text-sm font-medium text-fg">{t('recoveryCodesTitle')}</p>
          {/* Shown once, on purpose: they are stored hashed, so this is the only moment they
              can be read. Losing them means losing the way back in without support. */}
          <p className="mt-1 text-xs text-fg-muted">{t('recoveryCodesHint')}</p>
          <ul className="mt-2 grid grid-cols-2 gap-1 text-xs" data-testid="recovery-codes">
            {recoveryCodes.map((rc) => (
              <li key={rc}>
                <code className="text-fg">{rc}</code>
              </li>
            ))}
          </ul>
        </div>
      )}

      {enrolment && (
        <div className="mt-3 space-y-3">
          <div>
            <p className="text-sm text-fg">{t('mfaSecretLabel')}</p>
            <code
              className="mt-1 block break-all rounded bg-surface-muted px-2 py-1.5 text-xs text-fg"
              data-testid="mfa-secret"
            >
              {enrolment.secret}
            </code>
            <p className="mt-1 text-xs text-fg-muted">
              {/* No QR code: rendering one needs a canvas library, and a typed secret enrols
                  every authenticator app just as well. */}
              {t('mfaSecretHint')}
            </p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="mfa-code" className="block text-sm font-medium text-fg">
              {t('mfaCodeLabel')}
            </label>
            <input
              id="mfa-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputClass} max-w-[12rem] tracking-[0.3em]`}
            />
          </div>
          <div className="flex gap-2">
            <Button onClick={() => void confirm()} disabled={busy || code.trim().length !== 6}>
              {busy ? t('saving') : t('mfaConfirm')}
            </Button>
            <Button variant="secondary" onClick={() => setEnrolment(null)} disabled={busy}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      )}

      {!enrolment && (
        <div className="mt-3">
          {enabled ? (
            <Button variant="secondary" onClick={() => void disable()} disabled={busy}>
              {busy ? t('saving') : t('mfaDisable')}
            </Button>
          ) : (
            <Button onClick={() => void start()} disabled={busy}>
              {busy ? t('saving') : t('mfaEnable')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function SessionsPanel({ sessions }: { sessions: UserSession[] }) {
  const t = useTranslations('security');
  const format = useFormatter();
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revoke(id: string) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/account/sessions/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  async function signOutEverywhere() {
    setBusy('all');
    try {
      await fetch('/api/auth/logout-all', { method: 'POST' });
    } finally {
      // The cookie is gone either way, so the only correct destination is the login page.
      window.location.assign('/login');
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <h3 className="text-sm font-medium text-fg">{t('sessionsTitle')}</h3>
      <p className="mt-1 text-sm text-fg-muted">
        {t('sessionsSubtitle')}
        {/* The API returns the 50 most recently active; saying so beats a list that looks
            complete and is not. */}
        {sessions.length >= 50 ? ` ${t('sessionsCapped')}` : ''}
      </p>

      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}

      <ul className="mt-3 space-y-2" data-testid="session-list">
        {sessions.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p className="truncate text-fg">
                {session.userAgent ?? t('unknownDevice')}
                {session.isCurrent && (
                  <span className="ms-2 rounded bg-surface-muted px-1.5 py-0.5 text-caption text-fg-muted">
                    {t('thisDevice')}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-fg-muted">
                {session.ip ?? t('unknownIp')}
                {' · '}
                {t('lastSeen', {
                  date: format.dateTime(new Date(session.lastSeenAt), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }),
                })}
              </p>
            </div>
            {!session.isCurrent && (
              <button
                type="button"
                onClick={() => void revoke(session.id)}
                disabled={busy === session.id}
                aria-label={t('revokeSession')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
              >
                <Icon name="LogOut" size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3">
        <Button variant="secondary" onClick={() => void signOutEverywhere()} disabled={busy === 'all'}>
          {t('signOutEverywhere')}
        </Button>
      </div>
    </div>
  );
}
