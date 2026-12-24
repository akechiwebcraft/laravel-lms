'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Coupon, Scholarship, TaxRate } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

/**
 * Tax rates, coupons and scholarships (FR-FIN-2).
 *
 * Amounts are typed in whole units and converted once, on save — the same rule the fee-plan editor
 * follows. Rates are typed as a percentage and stored as basis points, so 18 becomes 1800 and
 * nothing anywhere holds 0.18.
 */
function money(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 100);
}

const inputClass = controlClass('sm');

export function PricingClient({
  taxRates,
  coupons,
  scholarships,
}: {
  taxRates: TaxRate[];
  coupons: Coupon[];
  scholarships: Scholarship[];
}) {
  const t = useTranslations('pricing');

  return (
    <section aria-labelledby="pricing-heading" className="mx-auto w-full max-w-4xl space-y-8">
      <header>
        <h1 id="pricing-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      <TaxRatesPanel rates={taxRates} />
      <CouponsPanel coupons={coupons} />
      <ScholarshipsPanel scholarships={scholarships} />
    </section>
  );
}

function TaxRatesPanel({ rates }: { rates: TaxRate[] }) {
  const t = useTranslations('pricing');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', percent: '', registration: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/finance/tax-rates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          // A percentage typed by a person, held as basis points by the machine.
          basisPoints: Math.round(Number(form.percent) * 100),
          registration: form.registration.trim() || null,
          isArchived: false,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setForm({ name: '', percent: '', registration: '' });
      setOpen(false);
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  async function archive(rate: TaxRate) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/finance/tax-rates/${rate.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: rate.name,
          basisPoints: rate.basisPoints,
          registration: rate.registration,
          isArchived: !rate.isArchived,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-fg">{t('tax.title')}</h2>
          <p className="mt-1 text-xs text-fg-muted">{t('tax.help')}</p>
        </div>
        <Can permission="finance.pricing.manage">
          <Button size="sm" variant="secondary" onClick={() => setOpen((current) => !current)}>
            {open ? tc('cancel') : t('tax.add')}
          </Button>
        </Can>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_6rem_1fr_auto]">
          <input
            aria-label={t('tax.name')}
            placeholder={t('tax.name')}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={inputClass}
          />
          <input
            aria-label={t('tax.percent')}
            type="number"
            min={0}
            max={100}
            step="0.01"
            placeholder="18"
            value={form.percent}
            onChange={(e) => setForm({ ...form, percent: e.target.value })}
            className={inputClass}
          />
          <input
            aria-label={t('tax.registration')}
            placeholder={t('tax.registration')}
            value={form.registration}
            onChange={(e) => setForm({ ...form, registration: e.target.value })}
            className={inputClass}
          />
          <Button
            size="sm"
            loading={busy || refreshing}
            disabled={form.name.trim() === ''}
            onClick={() => void save()}
          >
            {tc('save')}
          </Button>
        </div>
      ) : null}

      {rates.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t('tax.empty')}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rates.map((rate) => (
            <li
              key={rate.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"
            >
              <span className="text-sm text-fg">
                {rate.name} · {(rate.basisPoints / 100).toFixed(2)}%
                {rate.registration ? (
                  <span className="block text-xs text-fg-muted">{rate.registration}</span>
                ) : null}
              </span>
              <Can permission="finance.pricing.manage">
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy || refreshing}
                  onClick={() => void archive(rate)}
                >
                  {rate.isArchived ? t('tax.restore') : t('tax.archive')}
                </Button>
              </Can>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CouponsPanel({ coupons }: { coupons: Coupon[] }) {
  const t = useTranslations('pricing');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: '', percent: '', amount: '', endsAt: '', maxRedemptions: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/finance/coupons', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: form.code.trim(),
          description: null,
          // Exactly one of the two — the API refuses both or neither, and the form mirrors that
          // by sending only whichever was filled in.
          percentOff: form.percent.trim() === '' ? null : Number(form.percent),
          amountOffMinor: form.amount.trim() === '' ? null : Math.round(Number(form.amount) * 100),
          currency: 'INR',
          endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
          maxRedemptions: form.maxRedemptions.trim() === '' ? null : Number(form.maxRedemptions),
          isActive: true,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setForm({ code: '', percent: '', amount: '', endsAt: '', maxRedemptions: '' });
      setOpen(false);
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(coupon: Coupon) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/finance/coupons/${coupon.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: coupon.code,
          description: coupon.description,
          percentOff: coupon.percentOff,
          amountOffMinor: coupon.amountOffMinor,
          currency: coupon.currency,
          startsAt: coupon.startsAt,
          endsAt: coupon.endsAt,
          maxRedemptions: coupon.maxRedemptions,
          isActive: !coupon.isActive,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-fg">{t('coupon.title')}</h2>
          <p className="mt-1 text-xs text-fg-muted">{t('coupon.help')}</p>
        </div>
        <Can permission="finance.pricing.manage">
          <Button size="sm" variant="secondary" onClick={() => setOpen((current) => !current)}>
            {open ? tc('cancel') : t('coupon.add')}
          </Button>
        </Can>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              aria-label={t('coupon.code')}
              placeholder={t('coupon.code')}
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className={inputClass}
            />
            <input
              aria-label={t('coupon.percent')}
              type="number"
              min={1}
              max={100}
              placeholder={t('coupon.percent')}
              value={form.percent}
              onChange={(e) => setForm({ ...form, percent: e.target.value, amount: '' })}
              className={inputClass}
            />
            <input
              aria-label={t('coupon.amount')}
              type="number"
              min={0}
              step="0.01"
              placeholder={t('coupon.amount')}
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value, percent: '' })}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              aria-label={t('coupon.endsAt')}
              type="date"
              value={form.endsAt}
              onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
              className={inputClass}
            />
            <input
              aria-label={t('coupon.maxRedemptions')}
              type="number"
              min={1}
              placeholder={t('coupon.maxRedemptions')}
              value={form.maxRedemptions}
              onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })}
              className={inputClass}
            />
            <Button
              size="sm"
              loading={busy || refreshing}
              disabled={form.code.trim().length < 3}
              onClick={() => void save()}
            >
              {tc('save')}
            </Button>
          </div>
        </div>
      ) : null}

      {coupons.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t('coupon.empty')}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {coupons.map((coupon) => (
            <li
              key={coupon.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"
            >
              <span className="text-sm text-fg">
                <span className="font-mono">{coupon.code}</span>{' '}
                {coupon.percentOff !== null
                  ? `· ${coupon.percentOff}%`
                  : coupon.amountOffMinor !== null
                    ? `· ${money(coupon.amountOffMinor, coupon.currency)}`
                    : ''}
                <span className="block text-xs text-fg-muted">
                  {t('coupon.redeemed', {
                    count: coupon.redeemedCount,
                    max: coupon.maxRedemptions ?? '∞',
                  })}
                  {coupon.endsAt
                    ? ` · ${t('coupon.until', { date: new Date(coupon.endsAt).toLocaleDateString() })}`
                    : ''}
                  {coupon.isActive ? '' : ` · ${t('coupon.inactive')}`}
                </span>
              </span>
              <Can permission="finance.pricing.manage">
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy || refreshing}
                  onClick={() => void toggle(coupon)}
                >
                  {coupon.isActive ? t('coupon.deactivate') : t('coupon.activate')}
                </Button>
              </Can>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Scholarships are listed but not created here: granting one needs a learner, and picking a
 * learner needs the people directory. The award is created from a person's page, and this panel
 * is the institute-wide view of what has been granted — which is what an audit asks for.
 */
function ScholarshipsPanel({ scholarships }: { scholarships: Scholarship[] }) {
  const t = useTranslations('pricing');

  return (
    <section className="rounded-lg border border-border p-4">
      <h2 className="text-sm font-semibold text-fg">{t('scholarship.title')}</h2>
      <p className="mt-1 text-xs text-fg-muted">{t('scholarship.help')}</p>

      {scholarships.length === 0 ? (
        <EmptyState
          title={t('scholarship.empty.title')}
          description={t('scholarship.empty.body')}
          action={{ label: t('scholarship.empty.action'), href: '/admin/users' }}
        />
      ) : (
        <ul className="mt-3 space-y-2">
          {scholarships.map((scholarship) => (
            <li key={scholarship.id} className="border-t border-border pt-2 text-sm text-fg">
              {scholarship.name} — {scholarship.learnerName ?? scholarship.userId}
              <span className="block text-xs text-fg-muted">
                {scholarship.percentOff !== null
                  ? `${scholarship.percentOff}%`
                  : scholarship.amountOffMinor !== null
                    ? money(scholarship.amountOffMinor, scholarship.currency)
                    : ''}
                {scholarship.courseTitle
                  ? ` · ${scholarship.courseTitle}`
                  : ` · ${t('scholarship.allCourses')}`}
                {scholarship.isActive ? '' : ` · ${t('scholarship.inactive')}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
