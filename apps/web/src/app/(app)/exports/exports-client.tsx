'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ExportJob, ReportEntityOptions } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const INPUT = controlClass('sm');

type EntityOption = ReportEntityOptions['items'][number];

/**
 * Exports (E24).
 *
 * A requested export is a row, not a download: the file is produced by the worker and appears
 * here when it is ready. The screen says so rather than spinning, because the honest wait is
 * "shortly" and a progress bar over an unknown duration is a guess dressed as information.
 */
export function ExportsClient({ jobs, entities }: { jobs: ExportJob[]; entities: EntityOption[] }) {
  const t = useTranslations('exports');
  const { refresh, refreshing } = useRefresh();
  const [entityKey, setEntityKey] = useState(entities[0]?.key ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const entity = entities.find((item) => item.key === entityKey) ?? entities[0];

  async function request() {
    if (!entity) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/platform/exports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          entity: entity.key,
          columns: entity.defaultColumns,
          filters: [],
        }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('requestError'));
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('requestError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="exports-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="exports-heading" className="text-xl font-semibold text-fg">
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

      {entities.length > 0 && (
        <Can permission="data.export.create">
          <div className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
            <div className="min-w-48 flex-1 space-y-1.5">
              <label htmlFor="export-entity" className="block text-sm font-medium text-fg">
                {t('subject')}
              </label>
              <select
                id="export-entity"
                className={INPUT}
                value={entityKey}
                onChange={(event) => setEntityKey(event.target.value)}
              >
                {entities.map((item) => (
                  <option key={item.key} value={item.key}>
                    {t(`entities.${item.key}` as 'entities.enrollments')}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" disabled={busy || refreshing} onClick={() => void request()}>
              {busy ? t('requesting') : t('request')}
            </Button>
          </div>
        </Can>
      )}

      {jobs.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={
            entities.length > 0
              ? { label: t('request'), onClick: () => void request() }
              : { label: t('empty.cta'), href: '/reports' }
          }
        />
      ) : (
        <ul className="space-y-2">
          {jobs.map((job) => (
            <li
              key={job.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-fg">{job.filename}</p>
                <p className="text-xs text-fg-muted">
                  {t(`status.${job.status}` as 'status.PENDING')}
                  {job.rowCount !== null && ` · ${t('rows', { count: job.rowCount })}`}
                  {' · '}
                  {new Date(job.createdAt).toLocaleString('en-IN')}
                  {job.status === 'READY' &&
                    ` · ${t('expires', { at: new Date(job.expiresAt).toLocaleString('en-IN') })}`}
                </p>
                {job.error && <p className="mt-1 text-xs text-danger-text">{job.error}</p>}
              </div>
              {job.status === 'READY' && (
                <a
                  href={`/api/exports/${job.id}/download`}
                  className="inline-flex h-9 shrink-0 items-center rounded-md border border-border px-3 text-sm font-medium text-fg hover:bg-surface-muted"
                >
                  {t('download')}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-6 text-xs text-fg-muted">{t('expiryNote')}</p>
    </section>
  );
}
