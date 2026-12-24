import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient } from '../../../lib/server/api-client';
import { Icon } from '../../../components/ui/icon';

function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * "My profile" — the signed-in person's own account, opened from the user menu.
 *
 * Server component reading `/auth/me` with the session token: the API answers for the token's
 * own user, so there is no user id in the URL and no way to open someone else's profile here.
 * Read-only — editing name, language and security lives on /settings.
 */
export default async function ProfilePage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('profile');

  const me = await apiClient.me(session.accessToken).catch(() => null);
  if (!me) return <ErrorState title={t('loadError')} />;

  const { user } = me;
  const current = me.memberships.find((m) => m.tenantId === me.tenantId);
  const others = me.memberships.filter((m) => m.tenantId !== me.tenantId);
 
  return (
    <section aria-labelledby="profile-heading" className="mx-auto w-full max-w-2xl space-y-6">
      <header className="flex items-center gap-4">
        {user.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatarUrl} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />
        ) : (
          <span
            aria-hidden
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand-soft text-lg font-semibold text-brand-600"
          >
            {initials(user.name)}
          </span>
        )}
        <div className="min-w-0">
          <h1 id="profile-heading" className="truncate text-xl font-semibold text-fg">
            {user.name}
          </h1>
          <p className="truncate text-sm text-fg-muted">{user.email}</p>
          {user.phone ? <p className="truncate text-sm text-fg-muted">{user.phone}</p> : null}
        </div>
      </header>

      <div className="rounded-lg border border-border bg-surface">
        <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-fg">{t('account')}</h2>
        <dl className="divide-y divide-border text-sm">
          <Row label={t('name')} value={user.name} />
          <Row label={t('email')} value={user.email} />
          <Row
            label={t('phone')}
            value={user.phone ?? <span className="text-fg-muted">{t('phoneNotSet')}</span>}
          />
          <Row label={t('language')} value={user.locale} />
          <Row
            label={t('twoFactor')}
            value={
              <span className="inline-flex items-center gap-1">
                <Icon name={user.mfaEnabled ? 'ShieldCheck' : 'Shield'} size={14} aria-hidden />
                {user.mfaEnabled ? t('twoFactorOn') : t('twoFactorOff')}
              </span>
            }
          />
        </dl>
      </div>

      {current ? (
        <div className="rounded-lg border border-border bg-surface">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-fg">{t('institute')}</h2>
          <dl className="divide-y divide-border text-sm">
            <Row label={t('instituteName')} value={current.tenantName} />
            <Row
              label={t('roles')}
              value={
                current.roles.length === 0 ? (
                  <span className="text-fg-muted">{t('noRoles')}</span>
                ) : (
                  <span className="flex flex-wrap gap-1.5">
                    {current.roles.map((r) => (
                      <span key={r} className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">
                        {r}
                      </span>
                    ))}
                  </span>
                )
              }
            />
          </dl>
        </div>
      ) : null}

      {others.length > 0 ? (
        <div className="rounded-lg border border-border bg-surface">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-fg">
            {t('otherInstitutes')}
          </h2>
          <ul className="divide-y divide-border text-sm">
            {others.map((m) => (
              <li key={m.tenantId} className="px-4 py-3">
                <p className="font-medium text-fg">{m.tenantName}</p>
                <p className="mt-0.5 text-xs text-fg-muted">{m.roles.join(', ')}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Link
        href="/settings"
        className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium text-fg hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <Icon name="Settings" size={16} aria-hidden />
        {t('editInSettings')}
      </Link>
    </section>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-3 sm:gap-4">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="min-w-0 break-words text-fg sm:col-span-2">{value}</dd>
    </div>
  );
}
