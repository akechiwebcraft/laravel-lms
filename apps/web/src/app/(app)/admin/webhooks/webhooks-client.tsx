'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { WebhookDelivery, WebhookEndpoint } from '@akechi/contracts';
import { WEBHOOK_EVENTS } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const INPUT = controlClass('sm');

/**
 * Webhook endpoints (E23).
 *
 * The signing secret is shown once, in a panel that says so plainly. Everything about this screen
 * assumes the reader will not come back for it — because they cannot, and a UI that implies
 * otherwise is how a customer ends up with an endpoint they can never verify.
 */
export function WebhooksClient({
  endpoints,
  deliveries,
}: {
  endpoints: WebhookEndpoint[];
  deliveries: WebhookDelivery[];
}) {
  const t = useTranslations('webhooks');
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);

  async function send(path: string, method: string, body?: unknown) {
    setError(null);
    try {
      const res = await fetch(`/api/platform/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('actionError'));
      refresh();
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : t('actionError'));
      return null;
    }
  }

  return (
    <section aria-labelledby="webhooks-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6">
        <h1 id="webhooks-heading" className="text-xl font-semibold text-fg">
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

      {secret && (
        <div className="mb-6 rounded-lg border border-warning/40 bg-warning/10 p-4">
          <p className="text-sm font-medium text-fg">{t('secret.title', { name: secret.name })}</p>
          <p className="mt-1 text-xs text-fg-muted">{t('secret.note')}</p>
          <code className="mt-2 block break-all rounded-md border border-border bg-surface p-2 font-mono text-sm text-fg">
            {secret.value}
          </code>
          <Button type="button" variant="ghost" className="mt-2" onClick={() => setSecret(null)}>
            {t('secret.dismiss')}
          </Button>
        </div>
      )}

      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('endpoints')}</h2>
        <Can permission="platform.webhook.create">
          <Button type="button" variant="secondary" onClick={() => setAdding((open) => !open)}>
            {adding ? t('cancel') : t('add')}
          </Button>
        </Can>
      </div>

      {adding && (
        <form
          className="mb-6 space-y-4 rounded-lg border border-border bg-surface p-4"
          aria-label={t('add')}
          action={async (form) => {
            const events = WEBHOOK_EVENTS.filter((event) => form.get(`event-${event}`) === 'on');
            const res = await send('platform/webhooks', 'POST', {
              name: text(form, 'name'),
              url: text(form, 'url'),
              events,
              isActive: true,
            });
            if (res) {
              const body = (await res.json()) as { data?: { secret: string; name: string } };
              if (body.data) setSecret({ name: body.data.name, value: body.data.secret });
              setAdding(false);
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="hook-name" className="block text-sm font-medium text-fg">
                {t('name')}
              </label>
              <input id="hook-name" name="name" required maxLength={120} className={INPUT} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="hook-url" className="block text-sm font-medium text-fg">
                {t('url')}
              </label>
              <input id="hook-url" name="url" type="url" required className={INPUT} />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-fg">{t('events')}</legend>
            <div className="flex flex-wrap gap-3">
              {WEBHOOK_EVENTS.map((event) => (
                <label key={event} className="flex items-center gap-1.5 text-sm text-fg">
                  <input type="checkbox" name={`event-${event}`} className="size-4 rounded border-border" />
                  <code className="font-mono text-xs">{event}</code>
                </label>
              ))}
            </div>
            {/* The list is short because it is honest: these are the events this product emits. */}
            <p className="text-xs text-fg-muted">{t('eventsNote')}</p>
          </fieldset>

          <Button type="submit">{t('save')}</Button>
        </form>
      )}

      {endpoints.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('add'), onClick: () => setAdding(true) }}
        />
      ) : (
        <ul className="mb-8 space-y-2">
          {endpoints.map((endpoint) => (
            <li
              key={endpoint.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-fg">{endpoint.name}</p>
                <p className="truncate text-xs text-fg-muted">{endpoint.url}</p>
                <p className="mt-1 text-xs text-fg-muted">
                  {endpoint.events.join(', ')} · {endpoint.isActive ? t('active') : t('inactive')}
                  {endpoint.pending > 0 && ` · ${t('pending', { count: endpoint.pending })}`}
                  {endpoint.failed > 0 && ` · ${t('failed', { count: endpoint.failed })}`}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Can permission="platform.webhook.update">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      void send(`platform/webhooks/${endpoint.id}`, 'PUT', {
                        name: endpoint.name,
                        url: endpoint.url,
                        events: endpoint.events,
                        isActive: !endpoint.isActive,
                      })
                    }
                  >
                    {endpoint.isActive ? t('disable') : t('enable')}
                  </Button>
                </Can>
                <Can permission="platform.webhook.delete">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void send(`platform/webhooks/${endpoint.id}`, 'DELETE')}
                  >
                    {t('delete')}
                  </Button>
                </Can>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('deliveries')}</h2>

      {deliveries.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('noDeliveries')}</p>
      ) : (
        <ul className="space-y-2">
          {deliveries.map((delivery) => (
            <li
              key={delivery.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3 text-sm"
            >
              <div className="min-w-0">
                <p className="text-fg">
                  <code className="font-mono text-xs">{delivery.event}</code> ·{' '}
                  {t(`status.${delivery.status}` as 'status.PENDING')}
                  {delivery.responseStatus !== null && ` · HTTP ${delivery.responseStatus}`}
                </p>
                <p className="text-xs text-fg-muted">
                  {new Date(delivery.createdAt).toLocaleString('en-IN')} ·{' '}
                  {t('attempts', { count: delivery.attempts })}
                  {delivery.lastError && ` · ${delivery.lastError}`}
                </p>
              </div>
              {delivery.status === 'FAILED' && (
                <Can permission="platform.webhook.retry">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void send(`platform/webhook-deliveries/${delivery.id}/retry`, 'POST', {})}
                  >
                    {t('retry')}
                  </Button>
                </Can>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
