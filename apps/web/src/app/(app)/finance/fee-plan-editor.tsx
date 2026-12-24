'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FeePlan, FeePlanInterval } from '@akechi/contracts';
import { Button, controlClass } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const INTERVALS: FeePlanInterval[] = ['ONE_OFF', 'MONTHLY', 'TERM'];

const inputClass = controlClass('md');

/**
 * Writing a fee plan (E18).
 *
 * The gap this closes is the same one the certificate templates had: `finance.feeplan.manage`,
 * its endpoints and its BFF route all existed, and no screen ever called them — so the plans list
 * was permanently empty and the field was dead configuration.
 *
 * **The amount is typed in whole currency units and sent in minor units.** The conversion happens
 * once, here, on a value already validated as a number: a form that posted `12.5` into an integer
 * paise column is how "₹12.50" becomes "₹0.13". The API stores and returns minor units only.
 */
export function FeePlanEditor({
  plan,
  courses,
  currency,
  onDone,
}: {
  plan: FeePlan | null;
  courses: { id: string; title: string }[];
  currency: string;
  onDone: () => void;
}) {
  const t = useTranslations('finance');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();

  const [name, setName] = useState(plan?.name ?? '');
  const [amount, setAmount] = useState(plan ? String(plan.amountMinor / 100) : '');
  const [interval, setInterval] = useState<FeePlanInterval>(plan?.interval ?? 'ONE_OFF');
  const [installments, setInstallments] = useState(String(plan?.installments ?? 1));
  const [courseId, setCourseId] = useState(plan?.courseId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const major = Number(amount);
    if (!Number.isFinite(major) || major < 0) {
      setError(t('plans.badAmount'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(plan ? `/api/finance/fee-plans/${plan.id}` : '/api/finance/fee-plans', {
        method: plan ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          // Rounded, not truncated: a stray third decimal should cost the nearest paisa, and
          // `Math.round` on a float is the last point at which this value is not an integer.
          amountMinor: Math.round(major * 100),
          currency,
          interval,
          installments: Number(installments) || 1,
          courseId: courseId || null,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      onDone();
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="rounded-lg border border-border bg-surface p-4">
      <h3 className="text-sm font-semibold text-fg">{plan ? t('plans.edit') : t('plans.new')}</h3>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="plan-name" className="mb-1 block text-sm font-medium text-fg">
            {t('plans.name')}
          </label>
          <input
            id="plan-name"
            className={inputClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={3}
            maxLength={160}
          />
        </div>

        <div>
          <label htmlFor="plan-amount" className="mb-1 block text-sm font-medium text-fg">
            {t('plans.amount', { currency })}
          </label>
          <input
            id="plan-amount"
            className={inputClass}
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="plan-interval" className="mb-1 block text-sm font-medium text-fg">
            {t('plans.interval')}
          </label>
          <select
            id="plan-interval"
            className={inputClass}
            value={interval}
            onChange={(event) => setInterval(event.target.value as FeePlanInterval)}
          >
            {INTERVALS.map((value) => (
              <option key={value} value={value}>
                {t(`interval.${value}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="plan-installments" className="mb-1 block text-sm font-medium text-fg">
            {t('plans.installments')}
          </label>
          <input
            id="plan-installments"
            className={inputClass}
            type="number"
            min="1"
            max="60"
            value={installments}
            onChange={(event) => setInstallments(event.target.value)}
            aria-describedby="plan-installments-hint"
          />
          <p id="plan-installments-hint" className="mt-1 text-xs text-fg-muted">
            {t('plans.installmentsHint')}
          </p>
        </div>

        <div>
          <label htmlFor="plan-course" className="mb-1 block text-sm font-medium text-fg">
            {t('plans.course')}
          </label>
          <select
            id="plan-course"
            className={inputClass}
            value={courseId}
            onChange={(event) => setCourseId(event.target.value)}
          >
            <option value="">{t('plans.anyCourse')}</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        <Button type="submit" size="sm" loading={busy || refreshing}>
          {plan ? tc('save') : t('plans.create')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>
          {tc('cancel')}
        </Button>
      </div>
    </form>
  );
}
