'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { InvitationPreview } from '@akechi/contracts';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';

const MIN_LENGTH = 12;

const inputClass =
  'h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand';

/**
 * Two forms in one, chosen by `preview.hasAccount`:
 *
 *  - **New here** — name and password, then straight into the app; the BFF signs them in
 *    with the credential they just set.
 *  - **Already have an account** — a single confirm button. No password field, because
 *    setting one from an invitation link would make a forwarded email a way to take over an
 *    existing account. They accept, then sign in as themselves.
 */
export function AcceptInvitationForm({ token, preview }: { token: string; preview: InvitationPreview }) {
  const t = useTranslations();
  const router = useRouter();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!preview.hasAccount) {
      if (password !== confirm) {
        setError(t('auth.passwordsDoNotMatch'));
        return;
      }
      if (password.length < MIN_LENGTH) {
        setError(t('auth.passwordTooShort', { min: MIN_LENGTH }));
        return;
      }
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/invitations/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(preview.hasAccount ? { token } : { token, name, password }),
      });
      if (!res.ok) {
        setError((await problemMessage(res)) || t('common.error'));
        return;
      }

      const data = (await res.json()) as { status?: string };

      if (data.status === 'authenticated') {
        // Navigate-then-refresh, as in the sign-in form: the refresh drops the router cache so the
        // dashboard renders against the session this request just created. Not a `useRefresh()`
        // case — we are leaving, so there is nothing left to keep busy.
        router.replace('/dashboard');
        router.refresh();
        return;
      }
      // Joined, but no session — an existing account signs in as itself.
      setJoined(true);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  if (joined) {
    return (
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <span className="text-2xl font-bold text-brand">{t('common.appName')}</span>
        </div>
        <div
          role="status"
          className="mb-4 rounded-lg bg-[color-mix(in_srgb,var(--success)_12%,transparent)] px-3 py-2.5 text-sm text-fg"
        >
          {t('auth.inviteJoined', { tenantName: preview.tenantName })}
        </div>
        <a
          href="/login"
          className="flex h-11 w-full items-center justify-center rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600"
        >
          {t('auth.signIn')}
        </a>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 text-center">
        <span className="text-2xl font-bold text-brand">{t('common.appName')}</span>
      </div>

      <h1 className="mb-1 text-lg font-semibold text-fg">
        {t('auth.inviteTitle', { tenantName: preview.tenantName })}
      </h1>
      <p className="mb-4 text-sm text-fg-muted">
        {t('auth.inviteIntro', { email: preview.email, role: preview.roleKey })}
      </p>

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-lg bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] px-3 py-2.5 text-sm text-danger-text"
        >
          <Icon name="Shield" size={16} />
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        {!preview.hasAccount && (
          <>
            <div className="space-y-1.5">
              <label htmlFor="name" className="block text-sm font-medium text-fg">
                {t('auth.fullName')}
              </label>
              <input
                id="name"
                type="text"
                autoComplete="name"
                required
                minLength={2}
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-fg">
                {t('auth.choosePassword', { min: MIN_LENGTH })}
              </label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_LENGTH}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="confirm" className="block text-sm font-medium text-fg">
                {t('auth.confirmPassword')}
              </label>
              <input
                id="confirm"
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_LENGTH}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={inputClass}
              />
            </div>
          </>
        )}

        {preview.hasAccount && <p className="text-sm text-fg-muted">{t('auth.inviteExistingAccount')}</p>}

        <button
          type="submit"
          disabled={busy}
          className="h-11 w-full rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
        >
          {busy ? t('common.loading') : t('auth.acceptInvitation')}
        </button>
      </form>
    </div>
  );
}
