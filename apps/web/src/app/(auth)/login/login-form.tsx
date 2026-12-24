'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { Membership, OAuthProviderKey } from '@akechi/contracts';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';

type Step =
  | { kind: 'credentials' }
  | { kind: 'select-tenant'; memberships: Membership[] }
  | { kind: 'mfa'; challengeId: string };

const PROVIDER_LABELS: Record<OAuthProviderKey, string> = {
  google: 'Google',
  microsoft: 'Microsoft',
  github: 'GitHub',
};

const inputClass =
  'h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand';

/**
 * Sign-in form. Posts to the BFF (`/api/auth/login`, then `/api/auth/mfa/verify` when a
 * second factor is required), which sets the httpOnly session cookie; this component only
 * ever handles display data. Drives all three login outcomes: straight through, choose an
 * institute, or MFA.
 */
export function LoginForm({
  providers,
  initialError,
  notice,
}: {
  providers: OAuthProviderKey[];
  initialError?: string;
  /**
   * An explanation for being here, as opposed to a failure. Session timeouts use this: being
   * returned to a sign-in form with no reason is indistinguishable from being logged out by a
   * bug, and it is not an *error* — nothing went wrong and there is nothing to correct.
   */
  notice?: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'credentials' });
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);

  function land() {
    /*
      Bare `router.refresh()`, not `useRefresh()`, and deliberately so.

      Everywhere else in the app a refresh means "stay here and re-render", and the hook exists to
      keep the button busy until that lands. This is the other kind: the refresh is here to drop
      the client router cache so /dashboard renders against the *new* session rather than a copy
      cached while signed out. We are leaving this component either way, so there is no pending
      state to show, and wrapping a `replace` + `refresh` pair in a transition would only add a way
      for the two to interleave differently.
    */
    router.replace('/dashboard');
    router.refresh();
  }

  async function submit(tenantId?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password, tenantId }),
      });
      // The BFF answers failures as problem+json now, like everything else, so the success union
      // no longer has to carry an `{ error }` member it could be confused with.
      if (!res.ok) {
        setError((await problemMessage(res)) || t('common.error'));
        return;
      }

      const data = (await res.json()) as
        | { status: 'authenticated' }
        | { status: 'tenant_selection_required'; memberships: Membership[] }
        | { status: 'mfa_required'; challengeId: string };

      if (data.status === 'authenticated') {
        land();
      } else if (data.status === 'tenant_selection_required') {
        setStep({ kind: 'select-tenant', memberships: data.memberships });
      } else {
        setStep({ kind: 'mfa', challengeId: data.challengeId });
      }
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function verifyMfa(challengeId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId, code: mfaCode }),
      });
      if (!res.ok) {
        setError((await problemMessage(res)) || t('common.error'));
        setMfaCode('');
        return;
      }
      land();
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

      {/*
        `role="status"`, not `alert`: a timeout is information, and an assertive announcement
        interrupts whatever a screen-reader user was doing to tell them something that is not
        their problem to fix. Hidden once they start typing an error over it.
      */}
      {notice && !error && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2.5 text-sm text-fg"
        >
          <Icon name="Shield" size={16} />
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-lg bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] px-3 py-2.5 text-sm text-danger-text"
        >
          <Icon name="Shield" size={16} />
          {error}
        </div>
      )}

      {step.kind === 'select-tenant' ? (
        <div>
          <h1 className="mb-1 text-lg font-semibold text-fg">{t('auth.selectTenant')}</h1>
          <ul className="mt-4 space-y-2">
            {step.memberships.map((m) => (
              <li key={m.tenantId}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit(m.tenantId)}
                  className="flex w-full items-center justify-between rounded-lg border border-border bg-surface px-4 py-3 text-start text-sm hover:border-brand disabled:opacity-60"
                >
                  <span className="font-medium text-fg">{m.tenantName}</span>
                  <Icon name="ChevronDown" size={16} className="-rotate-90 text-fg-muted" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : step.kind === 'mfa' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verifyMfa(step.challengeId);
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <label htmlFor="mfaCode" className="block text-sm font-medium text-fg">
              {t('auth.mfaRequired')}
            </label>
            <input
              id="mfaCode"
              name="mfaCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              aria-describedby="mfaHint"
              className={`${inputClass} tracking-[0.3em]`}
            />
            <p id="mfaHint" className="text-sm text-fg-muted">
              {t('auth.mfaHint')}
            </p>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
          >
            {busy ? t('common.loading') : t('auth.verify')}
          </button>
        </form>
      ) : (
        <>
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
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="block text-sm font-medium text-fg">
                  {t('auth.password')}
                </label>
                <a href="/forgot-password" className="text-sm font-medium text-brand-600">
                  {t('auth.forgotPassword')}
                </a>
              </div>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="h-11 w-full rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
            >
              {busy ? t('common.loading') : t('auth.signIn')}
            </button>
          </form>

          {providers.length > 0 && (
            <div className="mt-6">
              {/* A plain <hr> with centred text: the separator is decoration, so the label
                  is the only thing a screen reader needs. */}
              <p className="mb-3 text-center text-sm text-fg-muted">{t('auth.orContinueWith')}</p>
              <ul className="space-y-2">
                {providers.map((provider) => (
                  <li key={provider}>
                    {/* A full navigation, not fetch: the provider's consent screen is a
                        different origin and the flow ends in a redirect back to the BFF.
                        Same-origin entry point so no API address reaches client JS. */}
                    <a
                      href={`/api/auth/oauth/${provider}`}
                      className="flex h-11 w-full items-center justify-center rounded-lg border border-border bg-surface text-sm font-medium text-fg hover:border-brand"
                    >
                      {t('auth.continueWith', { provider: PROVIDER_LABELS[provider] })}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mt-6 text-center text-sm text-fg-muted">
            {t('auth.noAccount')}{' '}
            <a href="/signup" className="font-medium text-brand-600">
              {t('auth.signUpLink')}
            </a>
          </p>
        </>
      )}
    </div>
  );
}
