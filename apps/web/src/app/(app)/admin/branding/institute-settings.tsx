'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  Branch,
  Branding,
  Quota,
  Tenant,
  TenantDomain,
  TenantSettings,
  TenantUsage,
} from '@akechi/contracts';
import { Button, controlClass, useCan } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const inputClass = controlClass('md');

/**
 * Institute settings, one panel per permission.
 *
 * A panel whose read 403'd arrives as `null` and is not rendered — the alternative is a
 * section that looks broken for someone who simply is not allowed to see it. Within a panel,
 * the *write* is gated separately (`tenant.branding.view` without `.update` is a real
 * combination), so a viewer sees the current values as text with no form.
 */
export function InstituteSettings({
  tenant,
  settings,
  usage,
  branding,
  domains,
  branches,
}: {
  tenant: Tenant & { statusReason?: string | null };
  settings: TenantSettings | null;
  usage: TenantUsage | null;
  branding: Branding | null;
  domains: TenantDomain[] | null;
  branches: Branch[] | null;
}) {
  const t = useTranslations('institute');
  const { refresh } = useRefresh();
  const { can } = useCan();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function send(url: string, init: RequestInit, key: string, savedKey?: string) {
    setBusy(key);
    setError(null);
    setSaved(null);
    try {
      const res = await fetch(url, init);
      if (!res.ok) throw new Error(await problemMessage(res));
      if (savedKey) setSaved(savedKey);
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-8">
      <header>
        <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-fg">
          {t(saved as 'savedProfile')}
        </p>
      )}

      <ProfilePanel
        tenant={tenant}
        editable={can('tenant.tenant.update')}
        busy={busy === 'profile'}
        onSave={(body) =>
          send(
            '/api/tenants/current',
            {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            },
            'profile',
            'savedProfile',
          )
        }
      />

      {settings && (
        <RegionalPanel
          settings={settings}
          editable={can('tenant.settings.update')}
          busy={busy === 'regional'}
          onSave={(body) =>
            send(
              '/api/tenants/current/settings',
              {
                method: 'PATCH',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
              },
              'regional',
              'savedRegional',
            )
          }
        />
      )}

      {usage && <UsagePanel usage={usage} />}

      {branding && (
        <BrandingPanel
          branding={branding}
          editable={can('tenant.branding.update')}
          busy={busy === 'branding'}
          onSave={(body) =>
            send(
              '/api/tenants/current/branding',
              {
                method: 'PATCH',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
              },
              'branding',
              'savedBranding',
            )
          }
        />
      )}

      {domains && (
        <DomainsPanel
          domains={domains}
          busy={busy}
          onAdd={(host, isPrimary) =>
            send(
              '/api/tenants/current/domains',
              {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ host, isPrimary }),
              },
              'domain',
            )
          }
          onRemove={(id) => send(`/api/tenants/current/domains/${id}`, { method: 'DELETE' }, `domain:${id}`)}
        />
      )}

      {branches && (
        <BranchesPanel
          branches={branches}
          canCreate={can('tenant.branch.create')}
          canDelete={can('tenant.branch.delete')}
          busy={busy}
          onAdd={(body) =>
            send(
              '/api/tenants/current/branches',
              {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
              },
              'branch',
            )
          }
          onRemove={(id) => send(`/api/tenants/current/branches/${id}`, { method: 'DELETE' }, `branch:${id}`)}
        />
      )}

      {/* Last, and gated on its own permission: this is the only panel here that can take
          the whole institute offline. */}
      {can('tenant.tenant.manage') && (
        <LifecyclePanel
          tenant={tenant}
          busy={busy === 'status'}
          onChange={(status, reason) =>
            send(
              '/api/tenants/current/status',
              {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(reason ? { status, reason } : { status }),
              },
              'status',
              'savedStatus',
            )
          }
        />
      )}
    </div>
  );
}

function ProfilePanel({
  tenant,
  editable,
  busy,
  onSave,
}: {
  tenant: Tenant;
  editable: boolean;
  busy: boolean;
  onSave: (body: Record<string, string>) => Promise<boolean>;
}) {
  const t = useTranslations('institute');
  const [name, setName] = useState(tenant.name);

  return (
    <section aria-labelledby="profile-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="profile-heading" className="text-sm font-semibold text-fg">
        {t('profileTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">
        {/* The slug is a subdomain and appears in URLs; changing it would break every link
            anyone has saved, so it is shown and not edited. */}
        {t('slugFixed', { slug: tenant.slug })}
      </p>

      {editable ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave({ name });
          }}
          className="mt-3 space-y-3"
        >
          <div className="space-y-1.5">
            <label htmlFor="tenant-name" className="block text-sm font-medium text-fg">
              {t('nameLabel')}
            </label>
            <input
              id="tenant-name"
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? t('saving') : t('save')}
          </Button>
        </form>
      ) : (
        <dl className="mt-3 grid gap-1 text-sm">
          <Row label={t('nameLabel')} value={tenant.name} />
        </dl>
      )}
    </section>
  );
}

/**
 * Locale, timezone, currency and the academic year.
 *
 * Its own panel and its own permission pair (`tenant.settings.*`), separate from the profile
 * above: regional configuration is office administration, renaming the institute is not. Both
 * keys existed in the catalog from Phase 1 with nothing behind them, and until now these four
 * fields sat inside the profile form under `tenant.tenant.update` — which made the catalog's
 * distinction decorative.
 */
function RegionalPanel({
  settings,
  editable,
  busy,
  onSave,
}: {
  settings: TenantSettings;
  editable: boolean;
  busy: boolean;
  onSave: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const t = useTranslations('institute');
  const [locale, setLocale] = useState(settings.locale);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [currency, setCurrency] = useState(settings.currency);
  const [month, setMonth] = useState(settings.academicYearStartMonth);

  // Month names come from the runtime locale rather than a hardcoded list, so this reads
  // correctly in every locale the app is translated into (CLAUDE.md rule 17).
  const monthNames = Array.from({ length: 12 }, (_, i) =>
    new Intl.DateTimeFormat(settings.locale, { month: 'long' }).format(new Date(Date.UTC(2026, i, 1))),
  );

  return (
    <section aria-labelledby="regional-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="regional-heading" className="text-sm font-semibold text-fg">
        {t('regionalTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('regionalSubtitle')}</p>

      {editable ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave({ locale, timezone, currency, academicYearStartMonth: month });
          }}
          className="mt-3 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="tenant-locale" className="block text-sm font-medium text-fg">
                {t('localeLabel')}
              </label>
              <input
                id="tenant-locale"
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="tenant-timezone" className="block text-sm font-medium text-fg">
                {t('timezoneLabel')}
              </label>
              <input
                id="tenant-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="tenant-currency" className="block text-sm font-medium text-fg">
                {t('currencyLabel')}
              </label>
              <input
                id="tenant-currency"
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className={inputClass}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="academic-year" className="block text-sm font-medium text-fg">
              {t('academicYearLabel')}
            </label>
            <select
              id="academic-year"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className={inputClass}
            >
              {monthNames.map((label, i) => (
                <option key={label} value={i + 1}>
                  {label}
                </option>
              ))}
            </select>
            <p className="text-xs text-fg-muted">{t('academicYearHint')}</p>
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? t('saving') : t('save')}
          </Button>
        </form>
      ) : (
        <dl className="mt-3 grid gap-1 text-sm">
          <Row label={t('localeLabel')} value={settings.locale} />
          <Row label={t('timezoneLabel')} value={settings.timezone} />
          <Row label={t('currencyLabel')} value={settings.currency} />
          <Row
            label={t('academicYearLabel')}
            value={monthNames[settings.academicYearStartMonth - 1] ?? String(settings.academicYearStartMonth)}
          />
        </dl>
      )}
    </section>
  );
}

/**
 * What the institute is using against what its plan allows (`tenant.usage.view`).
 *
 * Read-only, and deliberately so: changing a plan is a commercial act that belongs with
 * billing (E18). Showing an "Upgrade" button that goes nowhere would be worse than showing
 * the numbers and the plan name, which is what an administrator actually needs to know when
 * a create starts getting refused.
 */
function UsagePanel({ usage }: { usage: TenantUsage }) {
  const t = useTranslations('institute');

  const rows: { key: string; label: string; quota: Quota; format: (n: number) => string }[] = [
    { key: 'seats', label: t('usageSeats'), quota: usage.seats, format: (n) => String(n) },
    { key: 'courses', label: t('usageCourses'), quota: usage.courses, format: (n) => String(n) },
    { key: 'storage', label: t('usageStorage'), quota: usage.storageBytes, format: formatBytes },
    { key: 'ai', label: t('usageAiTokens'), quota: usage.aiTokens, format: (n) => n.toLocaleString() },
  ];

  return (
    <section aria-labelledby="usage-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="usage-heading" className="text-sm font-semibold text-fg">
        {t('usageTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('usageSubtitle', { plan: usage.planName })}</p>

      <ul data-testid="usage-list" className="mt-3 space-y-3">
        {rows.map(({ key, label, quota, format }) => {
          // An unlimited row shows the count and no bar: a progress bar with no end is
          // meaningless, and drawing one at 0% would imply a limit exists.
          const pct =
            quota.limit === null || quota.limit === 0
              ? null
              : Math.min(100, Math.round((quota.used / quota.limit) * 100));
          return (
            <li key={key}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-fg">{label}</span>
                <span className={quota.exceeded ? 'text-danger' : 'text-fg-muted'}>
                  {quota.limit === null
                    ? t('usageUnlimited', { used: format(quota.used) })
                    : t('usageOf', { used: format(quota.used), limit: format(quota.limit) })}
                </span>
              </div>
              {pct !== null && (
                <div
                  className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={label}
                >
                  <div
                    className={`h-full rounded-full ${quota.exceeded ? 'bg-danger' : 'bg-brand'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
              {quota.exceeded && <p className="mt-1 text-xs text-danger">{t('usageExceeded')}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Suspend, resume or archive the institute (`tenant.tenant.manage`).
 *
 * The reason box is required for the two moves that take access away, matching the contract —
 * and the confirm step is not decoration: this signs everyone out of the institute, so the
 * button says what will happen rather than "Are you sure?".
 */
function LifecyclePanel({
  tenant,
  busy,
  onChange,
}: {
  tenant: Tenant & { statusReason?: string | null };
  busy: boolean;
  onChange: (status: string, reason: string) => Promise<boolean>;
}) {
  const t = useTranslations('institute');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);

  const suspended = tenant.status === 'SUSPENDED' || tenant.status === 'ARCHIVED';

  return (
    <section aria-labelledby="lifecycle-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="lifecycle-heading" className="text-sm font-semibold text-fg">
        {t('lifecycleTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">
        {t('lifecycleStatus', { status: t(`status_${tenant.status}` as 'status_ACTIVE') })}
      </p>
      {tenant.statusReason && (
        <p className="mt-1 text-sm text-fg-muted">{t('lifecycleReason', { reason: tenant.statusReason })}</p>
      )}

      {suspended ? (
        <Button
          className="mt-3"
          variant="secondary"
          disabled={busy}
          onClick={() => void onChange('ACTIVE', '')}
        >
          {busy ? t('saving') : t('lifecycleResume')}
        </Button>
      ) : confirming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onChange(confirming, reason).then((ok) => {
              if (ok) setConfirming(null);
            });
          }}
          className="mt-3 space-y-3"
        >
          <div className="space-y-1.5">
            <label htmlFor="status-reason" className="block text-sm font-medium text-fg">
              {t('lifecycleReasonLabel')}
            </label>
            <input
              id="status-reason"
              required
              minLength={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={inputClass}
            />
            <p className="text-xs text-fg-muted">{t('lifecycleReasonHint')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" disabled={busy}>
              {busy
                ? t('saving')
                : confirming === 'SUSPENDED'
                  ? t('lifecycleConfirmSuspend')
                  : t('lifecycleConfirmArchive')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setConfirming(null)}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setConfirming('SUSPENDED')}>
            {t('lifecycleSuspend')}
          </Button>
          <Button variant="secondary" onClick={() => setConfirming('ARCHIVED')}>
            {t('lifecycleArchive')}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Byte totals read as bytes to nobody. Base-1024 with one decimal, locale-formatted. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

function BrandingPanel({
  branding,
  editable,
  busy,
  onSave,
}: {
  branding: Branding;
  editable: boolean;
  busy: boolean;
  onSave: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const t = useTranslations('institute');
  const [brandColor, setBrandColor] = useState(branding.brandColor);
  const [accentColor, setAccentColor] = useState(branding.accentColor);
  const [radius, setRadius] = useState(branding.radius);
  const [logoUrl, setLogoUrl] = useState(branding.logoUrl ?? '');
  const [loginCopy, setLoginCopy] = useState(branding.loginCopy ?? '');

  return (
    <section aria-labelledby="branding-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="branding-heading" className="text-sm font-semibold text-fg">
        {t('brandingTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('brandingSubtitle')}</p>

      {editable ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave({
              brandColor,
              accentColor,
              radius,
              logoUrl: logoUrl.trim() || null,
              loginCopy: loginCopy.trim() || null,
            });
          }}
          className="mt-3 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="brand-color" className="block text-sm font-medium text-fg">
                {t('brandColorLabel')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="brand-color"
                  type="color"
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  className="h-10 w-12 shrink-0 rounded border border-border bg-surface"
                />
                <input
                  aria-label={t('brandColorHex')}
                  value={brandColor}
                  pattern="#[0-9a-fA-F]{6}"
                  onChange={(e) => setBrandColor(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="accent-color" className="block text-sm font-medium text-fg">
                {t('accentColorLabel')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="accent-color"
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-10 w-12 shrink-0 rounded border border-border bg-surface"
                />
                <input
                  aria-label={t('accentColorHex')}
                  value={accentColor}
                  pattern="#[0-9a-fA-F]{6}"
                  onChange={(e) => setAccentColor(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="brand-radius" className="block text-sm font-medium text-fg">
              {t('radiusLabel', { value: radius })}
            </label>
            <input
              id="brand-radius"
              type="range"
              min={0}
              max={24}
              value={radius}
              onChange={(e) => setRadius(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="logo-url" className="block text-sm font-medium text-fg">
              {t('logoUrlLabel')}
            </label>
            <input
              id="logo-url"
              type="url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              aria-describedby="logo-url-hint"
              className={inputClass}
            />
            <p id="logo-url-hint" className="text-xs text-fg-muted">
              {/* There is no upload path yet (E7 storage exists; an admin-facing uploader does
                  not), so this is honestly a URL field rather than a file picker that lies. */}
              {t('logoUrlHint')}
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-copy" className="block text-sm font-medium text-fg">
              {t('loginCopyLabel')}
            </label>
            <input
              id="login-copy"
              maxLength={300}
              value={loginCopy}
              onChange={(e) => setLoginCopy(e.target.value)}
              className={inputClass}
            />
          </div>

          <Button type="submit" disabled={busy}>
            {busy ? t('saving') : t('save')}
          </Button>
        </form>
      ) : (
        <dl className="mt-3 grid gap-1 text-sm">
          <Row label={t('brandColorLabel')} value={branding.brandColor} />
          <Row label={t('accentColorLabel')} value={branding.accentColor} />
          <Row label={t('radiusLabel', { value: branding.radius })} value={String(branding.radius)} />
        </dl>
      )}
    </section>
  );
}

function DomainsPanel({
  domains,
  busy,
  onAdd,
  onRemove,
}: {
  domains: TenantDomain[];
  busy: string | null;
  onAdd: (host: string, isPrimary: boolean) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
}) {
  const t = useTranslations('institute');
  const [host, setHost] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);

  return (
    <section aria-labelledby="domains-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="domains-heading" className="text-sm font-semibold text-fg">
        {t('domainsTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('domainsSubtitle')}</p>

      {domains.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t('noDomains')}</p>
      ) : (
        <ul className="mt-3 space-y-2" data-testid="domain-list">
          {domains.map((domain) => (
            <li key={domain.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <code className="text-fg">{domain.host}</code>
                {domain.isPrimary && (
                  <span className="ms-2 rounded bg-surface-muted px-1.5 py-0.5 text-caption text-fg-muted">
                    {t('primary')}
                  </span>
                )}
                <span className="ms-2 text-xs text-fg-muted">
                  {/* Verification is a DNS TXT check that does not exist yet; saying
                      "pending" is honest, saying "verified" would not be. */}
                  {domain.verifiedAt ? t('verified') : t('pendingVerification')}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void onRemove(domain.id)}
                disabled={busy === `domain:${domain.id}`}
                aria-label={t('removeDomain', { host: domain.host })}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
              >
                <Icon name="Trash2" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onAdd(host.trim().toLowerCase(), isPrimary).then((ok) => {
            if (ok) {
              setHost('');
              setIsPrimary(false);
            }
          });
        }}
        className="mt-3 flex flex-wrap items-end gap-2"
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <label htmlFor="domain-host" className="block text-sm font-medium text-fg">
            {t('hostLabel')}
          </label>
          <input
            id="domain-host"
            required
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="learn.example.com"
            className={inputClass}
          />
        </div>
        <label className="flex h-10 items-center gap-2 text-sm text-fg">
          <input
            type="checkbox"
            checked={isPrimary}
            onChange={(e) => setIsPrimary(e.target.checked)}
            className="h-4 w-4 rounded border-border accent-brand"
          />
          {t('primary')}
        </label>
        <Button type="submit" variant="secondary" disabled={busy === 'domain' || host.trim().length < 4}>
          {t('addDomain')}
        </Button>
      </form>
    </section>
  );
}

function BranchesPanel({
  branches,
  canCreate,
  canDelete,
  busy,
  onAdd,
  onRemove,
}: {
  branches: Branch[];
  canCreate: boolean;
  canDelete: boolean;
  busy: string | null;
  onAdd: (body: { name: string; code: string; timezone?: string }) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
}) {
  const t = useTranslations('institute');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  return (
    <section aria-labelledby="branches-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="branches-heading" className="text-sm font-semibold text-fg">
        {t('branchesTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('branchesSubtitle')}</p>

      {branches.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t('noBranches')}</p>
      ) : (
        <ul className="mt-3 space-y-2" data-testid="branch-list">
          {branches.map((branch) => (
            <li key={branch.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="text-fg">{branch.name}</span>
                <code className="ms-2 text-xs text-fg-muted">{branch.code}</code>
              </span>
              {canDelete && (
                <button
                  type="button"
                  onClick={() => void onRemove(branch.id)}
                  disabled={busy === `branch:${branch.id}`}
                  aria-label={t('removeBranch', { name: branch.name })}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
                >
                  <Icon name="Trash2" size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canCreate && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onAdd({ name: name.trim(), code: code.trim().toUpperCase() }).then((ok) => {
              if (ok) {
                setName('');
                setCode('');
              }
            });
          }}
          className="mt-3 flex flex-wrap items-end gap-2"
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <label htmlFor="branch-name" className="block text-sm font-medium text-fg">
              {t('branchNameLabel')}
            </label>
            <input
              id="branch-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="w-28 space-y-1.5">
            <label htmlFor="branch-code" className="block text-sm font-medium text-fg">
              {t('branchCodeLabel')}
            </label>
            <input
              id="branch-code"
              required
              pattern="[A-Za-z0-9_-]+"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={inputClass}
            />
          </div>
          <Button
            type="submit"
            variant="secondary"
            disabled={busy === 'branch' || !name.trim() || !code.trim()}
          >
            {t('addBranch')}
          </Button>
        </form>
      )}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-fg">{value}</dd>
    </div>
  );
}
