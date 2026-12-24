'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ApiKey, FeatureFlag, JobQueue } from '@akechi/contracts';
import { Button, Can, controlClass, DataTable, EmptyState } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';
import { useTableLabels } from '../../../../lib/use-table-labels';

const INPUT = controlClass('sm');

/**
 * Platform operations (E23): flags, keys and the job console.
 *
 * The job console shows counts of rows in real tables and nothing else. There is no queue-depth
 * gauge, no throughput graph and no uptime percentage, because this deployment has no queue
 * server to ask and no metrics store to read — and a chart drawn from nothing is the observability
 * lie this product has refused since Phase 0.
 */
export function PlatformClient({
  flags,
  keys,
  queues,
}: {
  flags: FeatureFlag[];
  keys: ApiKey[];
  queues: JobQueue[];
}) {
  const t = useTranslations('platform');
  const tableLabels = useTableLabels();
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  const [token, setToken] = useState<{ name: string; value: string } | null>(null);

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
    <section aria-labelledby="platform-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6">
        <h1 id="platform-heading" className="text-xl font-semibold text-fg">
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

      {/* ---- feature flags ---- */}
      {flags.length > 0 && (
        <section aria-labelledby="flags-heading" className="mb-8">
          <h2 id="flags-heading" className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">
            {t('flags.title')}
          </h2>
          <ul className="space-y-2">
            {flags.map((flag) => (
              <li
                key={flag.key}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-fg">
                    <code className="font-mono text-sm">{flag.key}</code>
                  </p>
                  <p className="mt-0.5 text-xs text-fg-muted">{flag.description}</p>
                  <p className="mt-1 text-xs text-fg-muted">
                    {flag.overridden
                      ? t('flags.overridden', { state: flag.enabled ? t('flags.on') : t('flags.off') })
                      : t('flags.default', { state: flag.defaultEnabled ? t('flags.on') : t('flags.off') })}
                  </p>
                </div>
                <Can permission="platform.flag.update">
                  <div className="flex shrink-0 gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        void send(`platform/flags/${flag.key}`, 'PUT', { enabled: !flag.enabled })
                      }
                    >
                      {flag.enabled ? t('flags.turnOff') : t('flags.turnOn')}
                    </Button>
                    {flag.overridden && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => void send(`platform/flags/${flag.key}`, 'PUT', { enabled: null })}
                      >
                        {t('flags.clear')}
                      </Button>
                    )}
                  </div>
                </Can>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ---- API keys ---- */}
      <section aria-labelledby="keys-heading" className="mb-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="keys-heading" className="text-sm font-semibold uppercase tracking-wide text-fg-muted">
            {t('keys.title')}
          </h2>
          <Can permission="platform.apikey.create">
            <Button type="button" variant="secondary" onClick={() => setMinting((open) => !open)}>
              {minting ? t('cancel') : t('keys.create')}
            </Button>
          </Can>
        </div>

        {/* The honest caveat, on the screen rather than only in a comment. */}
        <p className="mb-3 rounded-md border border-border bg-surface-muted p-3 text-xs text-fg-muted">
          {t('keys.notWiredYet')}
        </p>

        {token && (
          <div className="mb-4 rounded-lg border border-warning/40 bg-warning/10 p-4">
            <p className="text-sm font-medium text-fg">{t('keys.created', { name: token.name })}</p>
            <p className="mt-1 text-xs text-fg-muted">{t('keys.onceOnly')}</p>
            <code className="mt-2 block break-all rounded-md border border-border bg-surface p-2 font-mono text-sm text-fg">
              {token.value}
            </code>
            <Button type="button" variant="ghost" className="mt-2" onClick={() => setToken(null)}>
              {t('keys.dismiss')}
            </Button>
          </div>
        )}

        {minting && (
          <form
            className="mb-4 space-y-3 rounded-lg border border-border bg-surface p-4"
            aria-label={t('keys.create')}
            action={async (form) => {
              const res = await send('platform/api-keys', 'POST', {
                name: text(form, 'name'),
                scopes: text(form, 'scopes')
                  .split(',')
                  .map((scope) => scope.trim())
                  .filter(Boolean),
              });
              if (res) {
                const body = (await res.json()) as { data?: { token: string; name: string } };
                if (body.data) setToken({ name: body.data.name, value: body.data.token });
                setMinting(false);
              }
            }}
          >
            <div className="space-y-1.5">
              <label htmlFor="key-name" className="block text-sm font-medium text-fg">
                {t('keys.name')}
              </label>
              <input id="key-name" name="name" required maxLength={120} className={INPUT} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="key-scopes" className="block text-sm font-medium text-fg">
                {t('keys.scopes')}
              </label>
              <input id="key-scopes" name="scopes" required className={INPUT} placeholder="crm.lead.view" />
              <p className="text-xs text-fg-muted">{t('keys.scopesNote')}</p>
            </div>
            <Button type="submit">{t('keys.create')}</Button>
          </form>
        )}

        {keys.length === 0 ? (
          <EmptyState
            title={t('keys.empty.title')}
            description={t('keys.empty.body')}
            action={{ label: t('keys.create'), onClick: () => setMinting(true) }}
          />
        ) : (
          <ul className="space-y-2">
            {keys.map((key) => (
              <li
                key={key.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-fg">
                    {key.name} <code className="font-mono text-xs text-fg-muted">{key.prefix}…</code>
                  </p>
                  <p className="text-xs text-fg-muted">
                    {key.scopes.join(', ')}
                    {key.revokedAt && ` · ${t('keys.revoked')}`}
                  </p>
                </div>
                {!key.revokedAt && (
                  <Can permission="platform.apikey.delete">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void send(`platform/api-keys/${key.id}`, 'DELETE')}
                    >
                      {t('keys.revoke')}
                    </Button>
                  </Can>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---- job console ---- */}
      {queues.length > 0 && (
        <section aria-labelledby="jobs-heading">
          <h2 id="jobs-heading" className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">
            {t('jobs.title')}
          </h2>
          <DataTable
            rows={queues}
            rowId={(queue) => queue.key}
            rowLabel={(queue) => queue.key}
            caption={t('jobs.caption')}
            captionHidden
            sortMode="client"
            labels={tableLabels}
            columns={[
              {
                key: 'queue',
                header: t('jobs.queue'),
                sortValue: (queue) => queue.key,
                cell: (queue) => <code className="font-mono text-xs">{queue.key}</code>,
              },
              {
                key: 'pending',
                header: t('jobs.pending'),
                numeric: true,
                align: 'right',
                sortValue: (queue) => queue.pending,
                cell: (queue) => queue.pending,
              },
              {
                key: 'failed',
                header: t('jobs.failed'),
                numeric: true,
                align: 'right',
                sortValue: (queue) => queue.failed,
                /*
                  A failing queue is the one number on this page anyone is scanning for, and
                  until now it was distinguished by `text-danger-text` alone — a class that
                  resolved to nothing, so a queue with failures rendered exactly like a
                  healthy one. The icon is the second channel the count needs regardless of
                  whether the colour works (WCAG 1.4.1); `sr-only` carries it to a reader.
                */
                cell: (queue) => (
                  <span
                    className={`inline-flex items-center gap-1 ${queue.failed > 0 ? 'text-danger-text' : 'text-fg'}`}
                  >
                    {queue.failed > 0 ? <Icon name="TriangleAlert" size={14} aria-hidden /> : null}
                    {queue.failed}
                    {queue.failed > 0 ? <span className="sr-only">{t('jobs.failedLabel')}</span> : null}
                  </span>
                ),
              },
              {
                key: 'lastSuccess',
                header: t('jobs.lastSuccess'),
                sortValue: (queue) => queue.lastSuccessAt,
                cell: (queue) => (
                  <span className="text-fg-muted">
                    {queue.lastSuccessAt
                      ? new Date(queue.lastSuccessAt).toLocaleString('en-IN')
                      : t('jobs.never')}
                  </span>
                ),
              },
            ]}
          />
          <p className="mt-2 text-xs text-fg-muted">{t('jobs.note')}</p>
        </section>
      )}
    </section>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
