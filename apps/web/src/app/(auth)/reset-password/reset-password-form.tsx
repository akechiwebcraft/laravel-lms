'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';

/** Mirrors `passwordSchema` in @akechi/contracts — the server is the authority, this is courtesy. */
const MIN_LENGTH = 12;

const inputClass =
  'h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand';

/**
 * The new-password form.
 *
 * On success there is no session: resetting revokes every session the account had, which
 * is the point, so the only sensible next step is a fresh sign-in. The confirm field is
 * checked here and not sent — the API has one password field and no notion of confirming.
 */
export function ResetPasswordForm({ token }: { token: string }) {
  const t = useTranslations();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (password !== confirm) {
      setError(t('auth.passwordsDoNotMatch'));
      return;
    }
    if (password.length < MIN_LENGTH) {
      setError(t('auth.passwordTooShort', { min: MIN_LENGTH }));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      if (!res.ok) {
        // The BFF validates the password with the same contract before spending a round trip, and
        // now reports which rule it broke rather than "Something went wrong" — the two local
        // checks above cover length and confirmation, and the server owns the rest.
        setError((await problemMessage(res)) || t('common.error'));
        return;
      }
      setDone(true);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 text-center">
        <span className="text-2xl font-bold text-brand">{t('common.appName')}</span>
      </div>

      <h1 className="mb-1 text-lg font-semibold text-fg">{t('auth.resetTitle')}</h1>

      {done ? (
        <div className="mt-4 space-y-4">
          <div
            role="status"
            className="rounded-lg bg-[color-mix(in_srgb,var(--success)_12%,transparent)] px-3 py-2.5 text-sm text-fg"
          >
            {t('auth.resetDone')}
          </div>
          <a
            href="/login"
            className="flex h-11 w-full items-center justify-center rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600"
          >
            {t('auth.signIn')}
          </a>
        </div>
      ) : token === '' ? (
        // Reached without a token at all — someone typed the URL, or a mail client mangled
        // the link. Say so plainly and offer the one action that helps.
        <div className="mt-4 space-y-4">
          <div
            role="alert"
            className="rounded-lg bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] px-3 py-2.5 text-sm text-danger-text"
          >
            {t('auth.resetLinkMissing')}
          </div>
          <a href="/forgot-password" className="text-sm font-medium text-brand-600">
            {t('auth.requestNewLink')}
          </a>
        </div>
      ) : (
        <>
          <p className="mb-4 text-sm text-fg-muted">{t('auth.resetIntro', { min: MIN_LENGTH })}</p>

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
            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-fg">
                {t('auth.newPassword')}
              </label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_LENGTH}
                autoFocus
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

            <button
              type="submit"
              disabled={busy}
              className="h-11 w-full rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
            >
              {busy ? t('common.loading') : t('auth.resetPassword')}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
