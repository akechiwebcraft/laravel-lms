'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { LeaveOverview, LeaveRequest, LeaveType } from '@akechi/contracts';
import { formatHalfDays } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const INPUT = controlClass('sm');

/**
 * Leave (E25).
 *
 * The screen shows what the reader may act on, in the order they care about it: what they have
 * left, what is waiting on them, and then their own history. The day count is never an input —
 * it is computed by the API from the institute's working week, and the form says so rather than
 * offering a number field somebody would have to be trusted with.
 */
export function LeaveClient({ overview }: { overview: LeaveOverview }) {
  const t = useTranslations('leave');
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [managingTypes, setManagingTypes] = useState(false);

  async function send(path: string, method: string, body?: unknown, fallback = t('actionError')) {
    setError(null);
    setBusy(path);
    try {
      const res = await fetch(`/api/hr/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || fallback);
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
      return false;
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="leave-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6">
        <h1 id="leave-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {overview.staffId === null ? (
        <p className="mb-6 rounded-lg border border-border bg-surface-muted p-4 text-sm text-fg-muted">
          {t('noRecord')}
        </p>
      ) : (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-fg-muted">
            {t('balances.title')}
          </h2>
          {overview.balances.length === 0 ? (
            <p className="mb-6 text-sm text-fg-muted">{t('balances.none')}</p>
          ) : (
            <ul className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {overview.balances.map((balance) => (
                <li key={balance.leaveTypeId} className="rounded-lg border border-border bg-surface p-3">
                  <p className="font-medium text-fg">{balance.leaveTypeName}</p>
                  <p className="mt-1 text-2xl font-semibold text-fg">
                    {formatHalfDays(Math.max(0, balance.remainingHalfDays))}
                  </p>
                  <p className="mt-1 text-xs text-fg-muted">
                    {t('balances.detail', {
                      entitled: formatHalfDays(balance.entitledHalfDays),
                      taken: formatHalfDays(balance.takenHalfDays),
                      pending: formatHalfDays(balance.pendingHalfDays),
                    })}
                  </p>
                  {!balance.paid && <p className="mt-1 text-xs text-fg-muted">{t('balances.unpaid')}</p>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('mine.title')}</h2>
        <Can permission="hr.leave.request">
          <Button type="button" variant="secondary" onClick={() => setApplying((open) => !open)}>
            {applying ? t('cancel') : t('apply')}
          </Button>
        </Can>
      </div>

      {applying && (
        <ApplyForm
          types={overview.types}
          onCancel={() => setApplying(false)}
          onSubmit={async (values) => {
            if (await send('hr/leave', 'POST', values)) setApplying(false);
          }}
        />
      )}

      {overview.mine.length === 0 ? (
        <EmptyState
          title={t('mine.empty.title')}
          description={t('mine.empty.body')}
          action={
            overview.staffId
              ? { label: t('apply'), onClick: () => setApplying(true) }
              : { label: t('empty.cta'), href: '/dashboard' }
          }
        />
      ) : (
        <ul className="mb-8 space-y-2">
          {overview.mine.map((request) => (
            <RequestRow
              key={request.id}
              request={request}
              busy={busy !== null}
              onCancel={() => void send(`hr/leave/${request.id}/cancel`, 'POST')}
            />
          ))}
        </ul>
      )}

      {overview.toDecide.length > 0 && (
        <>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-fg-muted">
            {t('decide.title')}
          </h2>
          <ul className="mb-8 space-y-2">
            {overview.toDecide.map((request) => (
              <RequestRow
                key={request.id}
                request={request}
                busy={busy !== null}
                showApplicant
                onDecide={(approve) => void send(`hr/leave/${request.id}/decide`, 'POST', { approve })}
              />
            ))}
          </ul>
        </>
      )}

      <Can permission="hr.leavetype.manage">
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-medium text-fg">{t('types.title')}</h2>
              <p className="mt-1 text-sm text-fg-muted">{t('types.subtitle')}</p>
            </div>
            <Button type="button" variant="secondary" onClick={() => setManagingTypes((open) => !open)}>
              {managingTypes ? t('cancel') : t('types.add')}
            </Button>
          </div>

          {managingTypes && (
            <LeaveTypeForm
              onCancel={() => setManagingTypes(false)}
              onSubmit={async (values) => {
                if (await send('hr/leave-types', 'POST', values)) setManagingTypes(false);
              }}
            />
          )}

          <ul className="mt-3 space-y-1 text-sm text-fg-muted">
            {overview.types.map((type) => (
              <li key={type.id}>
                {type.name} · {formatHalfDays(type.annualHalfDays)} ·{' '}
                {type.paid ? t('types.paid') : t('types.unpaid')}
              </li>
            ))}
          </ul>
        </div>
      </Can>
    </section>
  );
}

function RequestRow({
  request,
  busy,
  showApplicant,
  onCancel,
  onDecide,
}: {
  request: LeaveRequest;
  busy: boolean;
  showApplicant?: boolean;
  onCancel?: () => void;
  onDecide?: (approve: boolean) => void;
}) {
  const t = useTranslations('leave');

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3">
      <div className="min-w-0">
        <p className="font-medium text-fg">
          {showApplicant ? `${request.staffName} · ` : ''}
          {request.leaveTypeName}
        </p>
        <p className="text-xs text-fg-muted">
          {request.fromDate === request.toDate ? request.fromDate : `${request.fromDate} – ${request.toDate}`}
          {' · '}
          {formatHalfDays(request.halfDays)}
          {' · '}
          {t(`status.${request.status}` as 'status.PENDING')}
        </p>
        <p className="mt-1 text-sm text-fg-muted">{request.reason}</p>
        {request.decisionNote && <p className="mt-1 text-xs text-fg-muted">{request.decisionNote}</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        {request.canDecide && onDecide && (
          <>
            <Button type="button" disabled={busy} onClick={() => onDecide(true)}>
              {t('approve')}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => onDecide(false)}>
              {t('decline')}
            </Button>
          </>
        )}
        {request.canCancel && onCancel && (
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
            {t('withdraw')}
          </Button>
        )}
      </div>
    </li>
  );
}

function ApplyForm({
  types,
  onCancel,
  onSubmit,
}: {
  types: LeaveType[];
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => void | Promise<void>;
}) {
  const t = useTranslations('leave');
  const today = new Date().toISOString().slice(0, 10);
  const [halfDay, setHalfDay] = useState(false);

  return (
    <form
      className="mb-4 space-y-3 rounded-lg border border-border bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const from = text(form, 'fromDate');
        void onSubmit({
          leaveTypeId: text(form, 'leaveTypeId'),
          fromDate: from,
          toDate: halfDay ? from : text(form, 'toDate'),
          isHalfDay: halfDay,
          reason: text(form, 'reason'),
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="leave-type" className="block text-sm font-medium text-fg">
            {t('form.type')}
          </label>
          <select id="leave-type" name="leaveTypeId" required className={INPUT}>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="leave-from" className="block text-sm font-medium text-fg">
            {t('form.from')}
          </label>
          <input
            id="leave-from"
            name="fromDate"
            type="date"
            required
            defaultValue={today}
            className={INPUT}
          />
        </div>
        {!halfDay && (
          <div className="space-y-1.5">
            <label htmlFor="leave-to" className="block text-sm font-medium text-fg">
              {t('form.to')}
            </label>
            <input id="leave-to" name="toDate" type="date" required defaultValue={today} className={INPUT} />
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="leave-reason" className="block text-sm font-medium text-fg">
            {t('form.reason')}
          </label>
          <input id="leave-reason" name="reason" required maxLength={500} className={INPUT} />
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm text-fg">
        <input
          type="checkbox"
          checked={halfDay}
          onChange={(event) => setHalfDay(event.target.checked)}
          className="h-4 w-4 rounded border-border"
        />
        {t('form.halfDay')}
      </label>

      <p className="text-xs text-fg-muted">{t('form.countNote')}</p>

      <div className="flex gap-2">
        <Button type="submit">{t('form.submit')}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

function LeaveTypeForm({
  onCancel,
  onSubmit,
}: {
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => void | Promise<void>;
}) {
  const t = useTranslations('leave');

  return (
    <form
      className="mt-3 space-y-3 rounded-md border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void onSubmit({
          name: text(form, 'name'),
          // Entered in days because that is how a policy is written; stored in half-days.
          annualHalfDays: Number(text(form, 'annualDays')) * 2,
          paid: text(form, 'paid') === 'on',
          isActive: true,
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="type-name" className="block text-sm font-medium text-fg">
            {t('types.name')}
          </label>
          <input id="type-name" name="name" required maxLength={80} className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="type-days" className="block text-sm font-medium text-fg">
            {t('types.days')}
          </label>
          <input
            id="type-days"
            name="annualDays"
            type="number"
            min={0}
            max={365}
            defaultValue={12}
            className={INPUT}
          />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-fg">
        <input type="checkbox" name="paid" defaultChecked className="h-4 w-4 rounded border-border" />
        {t('types.isPaid')}
      </label>
      <div className="flex gap-2">
        <Button type="submit">{t('types.save')}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
