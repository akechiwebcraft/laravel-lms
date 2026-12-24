'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';

/**
 * "Email me a reset link."
 *
 * The confirmation is deliberately the same whether or not the address has an account —
 * the API refuses to say, and a page that said "no such user" would hand an attacker a
 * list of who banks here. So the success state states what was done, not what was found.
 */
export default function ForgotPasswordPage() {
  const t = useTranslations();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        setError((await problemMessage(res)) || t('common.error'));
        return;
      }
      setSent(true);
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

      <h1 className="mb-1 text-lg font-semibold text-fg">{t('auth.forgotTitle')}</h1>

      {sent ? (
        <div className="mt-4 space-y-4">
          <div
            role="status"
            className="rounded-lg bg-[color-mix(in_srgb,var(--success)_12%,transparent)] px-3 py-2.5 text-sm text-fg"
          >
            {t('auth.forgotSent', { email })}
          </div>
          <a href="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600">
            <Icon name="ChevronDown" size={16} className="rotate-90" />
            {t('auth.backToSignIn')}
          </a>
        </div>
      ) : (
        <>
          <p className="mb-4 text-sm text-fg-muted">{t('auth.forgotIntro')}</p>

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
              <label htmlFor="email" className="block text-sm font-medium text-fg">
                {t('auth.email')}
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="h-11 w-full rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
            >
              {busy ? t('common.loading') : t('auth.sendResetLink')}
            </button>

            <a href="/login" className="block text-center text-sm font-medium text-brand-600">
              {t('auth.backToSignIn')}
            </a>
          </form>
        </>
      )}
    </div>
  );
}
