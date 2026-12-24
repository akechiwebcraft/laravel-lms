'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toE164Phone, type RegisterableRole } from '@akechi/contracts';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';

const MIN_LENGTH = 12;

const inputClass =
  'h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand';

type Step = { kind: 'form' } | { kind: 'created' };

/**
 * Public sign-up form (FR-IDN-1). Posts to the BFF (`/api/auth/register`), which creates the
 * account against the tenant resolved from the host and signs the person straight in — the
 * same shape as `AcceptInvitationForm`'s "new account" branch, minus the invitation token.
 *
 * `roles` comes from the server component's read of `/auth/registerable-roles`; an empty
 * list means this address has no institute resolved, and `unavailableMessage` replaces the
 * form entirely rather than rendering a select with nothing in it (CLAUDE.md rule 16).
 */
export function SignupForm({
  roles,
  unavailableMessage,
}: {
  roles: RegisterableRole[];
  unavailableMessage?: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [roleKey, setRoleKey] = useState(roles[0]?.key ?? '');
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    // Same rule the API applies (`registerSchema` → `toE164Phone`), checked here only so the
    // person hears about a typo before the round trip. The server remains the authority.
    if (!toE164Phone(phone)) {
      setPhoneError(t('auth.phoneInvalid'));
      document.getElementById('phone')?.focus();
      return;
    }
    setPhoneError(null);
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
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password, roleKey }),
      });
      if (!res.ok) {
        setError((await problemMessage(res)) || t('common.error'));
        return;
      }

      const data = (await res.json()) as { status?: string };
      if (data.status === 'authenticated') {
        // Navigate-then-refresh, as in the sign-in form: the refresh drops the router cache
        // so the dashboard renders against the session this request just created.
        router.replace('/dashboard');
        router.refresh();
        return;
      }
      setStep({ kind: 'created' });
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  if (unavailableMessage) {
    return (
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <span className="text-2xl font-bold text-brand">{t('common.appName')}</span>
        </div>
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2.5 text-sm text-fg"
        >
          <Icon name="Shield" size={16} />
          {unavailableMessage}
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

  if (step.kind === 'created') {
    return (
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <span className="text-2xl font-bold text-brand">{t('common.appName')}</span>
        </div>
        <div
          role="status"
          className="mb-4 rounded-lg bg-[color-mix(in_srgb,var(--success)_12%,transparent)] px-3 py-2.5 text-sm text-fg"
        >
          {t('auth.signUpNeedsSignIn')}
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

      <h1 className="mb-1 text-lg font-semibold text-fg">{t('auth.signUpTitle')}</h1>
      <p className="mb-4 text-sm text-fg-muted">{t('auth.signUpIntro')}</p>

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
          <label htmlFor="phone" className="block text-sm font-medium text-fg">
            {t('auth.phone')}
          </label>
          <input
            id="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            maxLength={32}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              if (phoneError) setPhoneError(null);
            }}
            onBlur={() => {
              if (phone && !toE164Phone(phone)) setPhoneError(t('auth.phoneInvalid'));
            }}
            aria-invalid={phoneError ? true : undefined}
            aria-describedby={phoneError ? 'phone-hint phone-error' : 'phone-hint'}
            className={inputClass}
          />
          <p id="phone-hint" className="text-xs text-fg-muted">
            {t('auth.phoneHint')}
          </p>
          {phoneError ? (
            <p id="phone-error" className="flex items-center gap-1 text-xs font-medium text-danger-text">
              <Icon name="TriangleAlert" size={12} aria-hidden />
              {phoneError}
            </p>
          ) : null}
        </div>

        {roles.length > 1 && (
          <div className="space-y-1.5">
            <label htmlFor="roleKey" className="block text-sm font-medium text-fg">
              {t('auth.chooseRole')}
            </label>
            <select
              id="roleKey"
              required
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
        )}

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

        <button
          type="submit"
          disabled={busy || !roleKey}
          className="h-11 w-full rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
        >
          {busy ? t('common.loading') : t('auth.createAccount')}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-fg-muted">
        {t('auth.haveAccount')}{' '}
        <a href="/login" className="font-medium text-brand-600">
          {t('auth.signIn')}
        </a>
      </p>
    </div>
  );
}
