'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FeePlan, Invoice, InvoiceList, InvoiceStatus, PaymentMethod } from '@akechi/contracts';
import { Button, Can, controlClass, Dialog, EmptyState, Field, Input, usePrompt } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { ListPagination } from '../../../components/ui/list-pagination';
import { pageCountOf, pageHref } from '../../../lib/page-href';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';
import { FeePlanEditor } from './fee-plan-editor';
import { useFormErrors } from '../../../lib/use-form-errors';

const STATUSES: InvoiceStatus[] = ['DRAFT', 'ISSUED', 'PART_PAID', 'PAID', 'OVERDUE', 'VOID'];
const METHODS: PaymentMethod[] = ['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'CHEQUE'];

/** Minor units to a readable amount. The API is the only place money is arithmetic; this formats. */
function money(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 100);
}

/**
 * The ledger: what has been billed, collected and is still owed — over the whole filtered set,
 * not the page — with the three acts that move money. A gateway is not offered, because there
 * isn't one: a payment here is one somebody took, recorded with its reference.
 */
export function FinanceClient({
  invoices,
  feePlans,
  courses,
  filters,
}: {
  invoices: InvoiceList;
  feePlans: FeePlan[];
  courses: { id: string; title: string }[];
  filters: { status: string };
}) {
  const t = useTranslations('finance');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [creating, setCreating] = useState(false);
  // `null` = closed, `'new'` = creating, otherwise the plan being edited.
  const [editingPlan, setEditingPlan] = useState<string | null>(null);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

  async function removePlan(id: string) {
    setBusyPlan(id);
    try {
      const res = await fetch(`/api/finance/fee-plans/${id}`, { method: 'DELETE' });
      if (res.ok) refresh();
    } finally {
      setBusyPlan(null);
    }
  }
  const currency = invoices.items[0]?.currency ?? 'INR';

  return (
    <section aria-labelledby="finance-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="finance-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="finance.invoice.create">
          <Button onClick={() => setCreating(true)}>
            <Icon name="Plus" size={16} />
            {t('newInvoice')}
          </Button>
        </Can>
      </header>

      <dl className="mb-6 grid gap-3 sm:grid-cols-3">
        {(
          [
            ['billed', invoices.summary.billedMinor],
            ['collected', invoices.summary.collectedMinor],
            ['outstanding', invoices.summary.outstandingMinor],
          ] as const
        ).map(([key, value]) => (
          <div key={key} className="rounded-lg border border-border bg-surface p-4">
            <dt className="text-sm text-fg-muted">{t(`summary.${key}`)}</dt>
            <dd className="mt-1 text-lg font-semibold text-fg">{money(value, currency)}</dd>
          </div>
        ))}
      </dl>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label htmlFor="invoice-status" className="block text-sm font-medium text-fg">
            {t('filters.status')}
          </label>
          <select
            id="invoice-status"
            name="status"
            defaultValue={filters.status}
            className={controlClass('md')}
          >
            <option value="">{t('filters.any')}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`status.${status}`)}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="secondary">
          {t('filters.apply')}
        </Button>
      </form>

      {invoices.items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('newInvoice'), onClick: () => setCreating(true) }}
        />
      ) : (
        <ul className="space-y-3">
          {invoices.items.map((invoice) => (
            <InvoiceRow key={invoice.id} invoice={invoice} />
          ))}
        </ul>
      )}

      {/*
        The summary above totals *every* invoice, not the twenty on screen. Without paging, the
        collected figure and the list under it disagreed for any institute past its first term,
        and the only way to find invoice 21 was to know its URL.
      */}
      <ListPagination
        page={invoices.page}
        pageCount={pageCountOf(invoices)}
        label={t('pagination')}
        hrefFor={(n) => pageHref('/finance', filters, n)}
      />

      <section aria-labelledby="fee-plans-heading" className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="fee-plans-heading" className="text-sm font-semibold text-fg">
            {t('feePlans')}
          </h2>
          <Can permission="finance.feeplan.manage">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setEditingPlan(editingPlan === 'new' ? null : 'new')}
            >
              {t('plans.new')}
            </Button>
          </Can>
        </div>

        {editingPlan === 'new' ? (
          <div className="mb-3">
            <FeePlanEditor
              plan={null}
              courses={courses}
              currency={currency}
              onDone={() => setEditingPlan(null)}
            />
          </div>
        ) : null}

        {feePlans.length === 0 && editingPlan !== 'new' ? (
          <p className="text-sm text-fg-muted">{t('plans.none')}</p>
        ) : (
          <ul className="space-y-2">
            {feePlans.map((plan) =>
              editingPlan === plan.id ? (
                <li key={plan.id}>
                  <FeePlanEditor
                    plan={plan}
                    courses={courses}
                    currency={plan.currency}
                    onDone={() => setEditingPlan(null)}
                  />
                </li>
              ) : (
                <li key={plan.id} className="rounded-lg border border-border bg-surface p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-fg">{plan.name}</p>
                      <p className="mt-1 text-sm text-fg-muted">
                        {money(plan.amountMinor, plan.currency)} · {t(`interval.${plan.interval}`)}
                        {plan.installments > 1 ? ` · ${t('installments', { count: plan.installments })}` : ''}
                        {plan.courseTitle ? ` · ${plan.courseTitle}` : ''}
                      </p>
                    </div>
                    <Can permission="finance.feeplan.manage">
                      <div className="flex shrink-0 gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setEditingPlan(plan.id)}>
                          {tc('edit')}
                        </Button>
                        {/* Removing a plan leaves every invoice raised from it alone: an invoice
                            is its lines, not a pointer to a price that can change underneath it. */}
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busyPlan === plan.id || refreshing}
                          onClick={() => void removePlan(plan.id)}
                        >
                          {tc('delete')}
                        </Button>
                      </div>
                    </Can>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </section>

      {creating ? (
        <NewInvoiceDialog
          feePlans={feePlans}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            refresh();
          }}
        />
      ) : null}
    </section>
  );
}

function InvoiceRow({ invoice }: { invoice: Invoice }) {
  const t = useTranslations('finance');
  const tc = useTranslations('common');
  const prompt = usePrompt();
  const { refresh, refreshing } = useRefresh();
  const [paying, setPaying] = useState(false);
  const [discounting, setDiscounting] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(path: string, body?: unknown, verb: 'POST' | 'DELETE' = 'POST') {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/finance/${path}`, {
        method: verb,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setPaying(false);
      setDiscounting(false);
      setCouponCode('');
      setAmount('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  const inputClass = controlClass('md');

  return (
    <li className="rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-fg">{invoice.number}</p>
          <p className="mt-1 text-sm text-fg-muted">{invoice.courseTitle ?? t('noCourse')}</p>
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
            <span>{t('total', { amount: money(invoice.totalMinor, invoice.currency) })}</span>
            <span>{t('paid', { amount: money(invoice.paidMinor, invoice.currency) })}</span>
            <span>{t('due', { amount: money(invoice.dueMinor, invoice.currency) })}</span>
            {invoice.dueAt ? (
              <span>{t('dueBy', { date: new Date(invoice.dueAt).toLocaleDateString() })}</span>
            ) : null}
          </p>
          {/* Only shown once there is something to explain: a plain untaxed, undiscounted bill is
              its own breakdown, and printing "discount ₹0.00" on every invoice is noise. */}
          {invoice.discountMinor > 0 || invoice.taxMinor > 0 ? (
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
              <span>{t('subtotal', { amount: money(invoice.subtotalMinor, invoice.currency) })}</span>
              {invoice.discountMinor > 0 ? (
                <span>{t('discount.line', { amount: money(invoice.discountMinor, invoice.currency) })}</span>
              ) : null}
              {invoice.taxMinor > 0 ? (
                <span>{t('tax', { amount: money(invoice.taxMinor, invoice.currency) })}</span>
              ) : null}
            </p>
          ) : null}
          {invoice.discounts.length > 0 ? (
            <ul className="mt-1 space-y-0.5">
              {invoice.discounts.map((discount) => (
                <li key={discount.id} className="flex items-center gap-2 text-xs text-fg-muted">
                  <span>
                    {discount.label} · −{money(discount.amountMinor, invoice.currency)}
                  </span>
                  {invoice.paidMinor === 0 && invoice.status !== 'VOID' ? (
                    <Can permission="finance.invoice.create">
                      <button
                        type="button"
                        className="rounded text-brand underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        onClick={() =>
                          void send(`invoices/${invoice.id}/discounts/${discount.id}`, undefined, 'DELETE')
                        }
                      >
                        {tc('remove')}
                      </button>
                    </Can>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
            {t(`status.${invoice.status}`)}
          </span>
          {invoice.status === 'DRAFT' ? (
            <Can permission="finance.invoice.issue">
              <Button
                size="sm"
                loading={busy || refreshing}
                onClick={() => void send(`invoices/${invoice.id}/issue`)}
              >
                {t('issue')}
              </Button>
            </Can>
          ) : null}
          {invoice.status !== 'DRAFT' && invoice.status !== 'VOID' && invoice.dueMinor > 0 ? (
            <Can permission="finance.payment.record">
              <Button size="sm" variant="secondary" onClick={() => setPaying((value) => !value)}>
                {t('recordPayment')}
              </Button>
            </Can>
          ) : null}
          {/* A discount can only go on a bill nobody has paid against — after that the honest
              instrument is a credit note, and the API refuses it anyway. */}
          {invoice.status !== 'VOID' && invoice.paidMinor === 0 ? (
            <Can permission="finance.invoice.create">
              <Button size="sm" variant="ghost" onClick={() => setDiscounting((value) => !value)}>
                {t('discount.action')}
              </Button>
            </Can>
          ) : null}
          {invoice.paidMinor > invoice.refundedMinor ? (
            <Can permission="finance.invoice.refund">
              <Button
                size="sm"
                variant="ghost"
                loading={busy || refreshing}
                onClick={() => {
                  void (async () => {
                    const amountMinor = invoice.paidMinor - invoice.refundedMinor;
                    // The amount was nowhere on screen at the moment of deciding: the browser
                    // prompt showed one line of text, and the figure being refunded is the single
                    // fact you would want in front of you before agreeing to refund it.
                    const reason = await prompt({
                      title: t('refundTitle', { amount: money(amountMinor, invoice.currency) }),
                      description: t('refundBody'),
                      label: t('refundPrompt'),
                      multiline: true,
                      minLength: 3,
                      confirmLabel: t('refund'),
                      cancelLabel: tc('cancel'),
                      tone: 'danger',
                    });
                    if (!reason) return;
                    await send(`invoices/${invoice.id}/refund`, { amountMinor, reason });
                  })();
                }}
              >
                {t('refund')}
              </Button>
            </Can>
          ) : null}
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {discounting ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(`invoices/${invoice.id}/discounts`, { kind: 'COUPON', code: couponCode.trim() });
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={`coupon-${invoice.id}`} className="block text-xs font-medium text-fg">
              {t('discount.code')}
            </label>
            <input
              id={`coupon-${invoice.id}`}
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              className={`${inputClass} w-40`}
            />
          </div>
          <Button type="submit" size="sm" loading={busy || refreshing} disabled={couponCode.trim() === ''}>
            {t('discount.apply')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDiscounting(false)}>
            {tc('cancel')}
          </Button>
        </form>
      ) : null}

      {paying ? (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-[8rem_10rem_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            void send(`invoices/${invoice.id}/payments`, {
              // Entered in whole currency, sent in minor units — the API refuses anything else.
              amountMinor: Math.round(Number(amount) * 100),
              method,
              reference: reference || null,
            });
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={`amount-${invoice.id}`} className="block text-xs font-medium text-fg">
              {t('amount')}
            </label>
            <input
              id={`amount-${invoice.id}`}
              type="number"
              min={0.01}
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`method-${invoice.id}`} className="block text-xs font-medium text-fg">
              {t('method')}
            </label>
            <select
              id={`method-${invoice.id}`}
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className={inputClass}
            >
              {METHODS.map((option) => (
                <option key={option} value={option}>
                  {t(`methods.${option}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`reference-${invoice.id}`} className="block text-xs font-medium text-fg">
              {t('reference')}
            </label>
            <input
              id={`reference-${invoice.id}`}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" size="sm" loading={busy || refreshing}>
              {t('save')}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

function NewInvoiceDialog({
  feePlans,
  onClose,
  onCreated,
}: {
  feePlans: FeePlan[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useTranslations('finance');
  const tc = useTranslations('common');
  const [userId, setUserId] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    reset();
    try {
      const res = await fetch('/api/finance/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          userId,
          lines: [{ description, amountMinor: Math.round(Number(amount) * 100), quantity: 1 }],
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        }),
      });
      if (!res.ok) {
        await capture(res);
        return;
      }
      onCreated();
    } catch {
      fail(tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('newInvoice')}
      closeLabel={tc('close')}
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          {/* Just `busy` here: this dialog unmounts the moment the invoice is created, so there
              is no button left to keep spinning. The parent owns the refresh and its pending
              state. */}
          <Button
            type="submit"
            form="invoice-form"
            loading={busy}
            disabled={!userId || !description || !amount}
          >
            {tc('save')}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <form id="invoice-form" onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label={t('form.learner')} hint={t('form.learnerHint')} required error={fieldError('userId')}>
          <Input required value={userId} onChange={(e) => setUserId(e.target.value)} />
        </Field>
        <Field label={t('form.description')} required error={fieldError('lines.0.description')}>
          <Input
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={feePlans[0]?.name ?? ''}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('amount')} required error={fieldError('lines.0.amountMinor')}>
            <Input
              type="number"
              min={0}
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label={t('form.dueAt')} error={fieldError('dueAt')}>
            <Input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
