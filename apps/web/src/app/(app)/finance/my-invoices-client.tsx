'use client';

import { useTranslations } from 'next-intl';
import type { Invoice } from '@akechi/contracts';
import { EmptyState } from '@akechi/ui';

/**
 * A learner's own bills: what was charged, what they have paid, what is left — and no "Pay now"
 * button, because there is no gateway behind one yet. Telling someone how to pay their institute
 * is the institute's job until there is.
 */
export function MyInvoicesClient({ invoices }: { invoices: Invoice[] }) {
  const t = useTranslations('finance');

  function money(minor: number, currency: string): string {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 100);
  }

  if (invoices.length === 0) {
    return (
      <EmptyState
        title={t('mine.empty.title')}
        description={t('mine.empty.body')}
        action={{ label: t('mine.empty.action'), href: '/learn' }}
      />
    );
  }

  return (
    <section aria-labelledby="my-invoices-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="my-invoices-heading" className="text-xl font-semibold text-fg">
          {t('mine.title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('mine.subtitle')}</p>
      </header>

      <ul className="space-y-3">
        {invoices.map((invoice) => (
          <li key={invoice.id} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-sm font-semibold text-fg">{invoice.number}</p>
                <p className="mt-1 text-sm text-fg-muted">{invoice.courseTitle ?? t('noCourse')}</p>
                <ul className="mt-3 space-y-1">
                  {invoice.lines.map((line) => (
                    <li key={line.id} className="flex justify-between gap-4 text-sm text-fg">
                      <span>
                        {line.description}
                        {line.quantity > 1 ? ` × ${line.quantity}` : ''}
                      </span>
                      <span>{money(line.lineTotalMinor, invoice.currency)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
                  <span>{t('paid', { amount: money(invoice.paidMinor, invoice.currency) })}</span>
                  <span>{t('due', { amount: money(invoice.dueMinor, invoice.currency) })}</span>
                  {invoice.dueAt ? (
                    <span>{t('dueBy', { date: new Date(invoice.dueAt).toLocaleDateString() })}</span>
                  ) : null}
                </p>
                {invoice.refundedMinor > 0 ? (
                  <p className="mt-1 text-xs text-fg-muted">
                    {t('refunded', { amount: money(invoice.refundedMinor, invoice.currency) })}
                  </p>
                ) : null}
              </div>
              <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
                {t(`status.${invoice.status}`)}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-6 text-sm text-fg-muted">{t('mine.howToPay')}</p>
    </section>
  );
}
