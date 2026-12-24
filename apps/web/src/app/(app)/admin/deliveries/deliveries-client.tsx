'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations, useFormatter } from 'next-intl';
import type { DeliveryStatus, NotificationDelivery, NotificationDeliveryList } from '@akechi/contracts';
import { Button, EmptyState, useCan } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';

type Filter = DeliveryStatus | 'all';

/**
 * The delivery-log list (E11.6). The status filter is URL-driven (server refetch);
 * "load more" appends the next cursor page client-side. Retrying a FAILED row swaps
 * it in place with the server's fresh PENDING state — the worker's next 3s pass
 * picks it up, so the row honestly shows "queued", not a fake "sent".
 */
export function DeliveriesClient({ initial, status }: { initial: NotificationDeliveryList; status: Filter }) {
  const t = useTranslations('deliveryLog');
  const [items, setItems] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ cursor });
      if (status !== 'all') params.set('status', status);
      const res = await fetch(`/api/notifications/deliveries?${params.toString()}`);
      if (!res.ok) throw new Error(await problemMessage(res));
      const page = (await res.json()) as NotificationDeliveryList;
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('loadError'));
    } finally {
      setBusy(false);
    }
  }

  function replace(fresh: NotificationDelivery) {
    setItems((prev) => prev.map((d) => (d.id === fresh.id ? fresh : d)));
  }

  return (
    <section aria-labelledby="delivery-log-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="delivery-log-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>

        <div
          role="group"
          aria-label={t('filterLabel')}
          className="mt-3 inline-flex flex-wrap rounded-md border border-border p-0.5 text-sm"
        >
          <FilterTab value="all" current={status} label={t('filterAll')} />
          <FilterTab value="PENDING" current={status} label={t('filterPending')} />
          <FilterTab value="SENT" current={status} label={t('filterSent')} />
          <FilterTab value="FAILED" current={status} label={t('filterFailed')} />
        </div>
      </header>

      {error ? (
        <p className="mb-3 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {items.length === 0 ? (
        status === 'all' ? (
          <EmptyState
            title={t('empty')}
            description={t('emptyHint')}
            action={{ label: t('backToDashboard'), href: '/dashboard' }}
          />
        ) : (
          <EmptyState
            title={t('empty')}
            description={t('emptyFiltered')}
            action={{ label: t('filterAll'), href: '/admin/deliveries' }}
          />
        )
      ) : (
        <ul className="space-y-3" data-testid="delivery-list">
          {items.map((d) => (
            <DeliveryRow key={d.id} delivery={d} onChanged={replace} setError={setError} />
          ))}
        </ul>
      )}

      {cursor ? (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={() => void loadMore()} disabled={busy}>
            {busy ? t('loading') : t('loadMore')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function FilterTab({ value, current, label }: { value: Filter; current: Filter; label: string }) {
  const active = value === current;
  return (
    <Link
      href={value === 'all' ? '/admin/deliveries' : `/admin/deliveries?status=${value}`}
      aria-current={active ? 'page' : undefined}
      className={
        active
          ? 'rounded px-3 py-1 font-medium text-fg bg-surface-muted'
          : 'rounded px-3 py-1 text-fg-muted hover:text-fg'
      }
    >
      {label}
    </Link>
  );
}

/** Status is the text label; the dot is redundant color (AA: tokens are too light for 12px text). */
const STATUS_DOT: Record<DeliveryStatus, string> = {
  PENDING: 'bg-warning',
  SENT: 'bg-success',
  FAILED: 'bg-danger',
};

function DeliveryRow({
  delivery,
  onChanged,
  setError,
}: {
  delivery: NotificationDelivery;
  onChanged: (fresh: NotificationDelivery) => void;
  setError: (m: string | null) => void;
}) {
  const t = useTranslations('deliveryLog');
  const format = useFormatter();
  const { can } = useCan();
  const [busy, setBusy] = useState(false);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/notifications/deliveries/${delivery.id}/retry`, { method: 'POST' });
      if (!res.ok) throw new Error(await problemMessage(res));
      onChanged((await res.json()) as NotificationDelivery);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('retryError'));
    } finally {
      setBusy(false);
    }
  }

  const when = format.dateTime(new Date(delivery.createdAt), {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: 'numeric',
  });

  return (
    <li className="rounded-lg border border-border bg-surface p-4" data-testid="delivery-row">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-fg">{delivery.subject}</p>
          <p className="mt-0.5 truncate text-xs text-fg-muted">
            {t('to', { email: delivery.to })} · {delivery.kind}
          </p>
        </div>
        <span
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-fg"
          data-testid="delivery-status"
        >
          <span aria-hidden className={`size-1.5 rounded-full ${STATUS_DOT[delivery.status]}`} />
          {t(`status-${delivery.status}`)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
        <span>
          {when} · {t('attempts', { count: delivery.attempts })}
          {delivery.sentAt
            ? ` · ${t('sentAt', { when: format.dateTime(new Date(delivery.sentAt), { hour: 'numeric', minute: 'numeric' }) })}`
            : ''}
        </span>
        {delivery.status === 'FAILED' && can('notification.delivery.retry') ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void retry()}
            disabled={busy}
            data-testid="delivery-retry"
          >
            {busy ? t('retrying') : t('retry')}
          </Button>
        ) : null}
      </div>

      {delivery.lastError ? (
        <p className="mt-2 break-words rounded bg-surface-muted px-2 py-1 font-mono text-xs text-fg-muted">
          {delivery.lastError}
        </p>
      ) : null}
    </li>
  );
}
