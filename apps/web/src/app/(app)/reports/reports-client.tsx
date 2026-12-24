'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  DashboardWidget,
  ReportDefinitionDto,
  ReportEntityOptions,
  ReportResult,
} from '@akechi/contracts';
import { formatCell } from '@akechi/contracts';
import { Button, Can, controlClass, DataTable, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';
import { useTableLabels } from '../../../lib/use-table-labels';

const INPUT = controlClass('sm');

type EntityOption = ReportEntityOptions['items'][number];

/**
 * Analytics and the report builder (E20).
 *
 * Two things this screen deliberately does not do. It never renders a widget the API did not
 * send — an absent widget is absent, not greyed out, because a greyed-out tile still discloses
 * that the institute has the number behind it. And it offers no column the API did not list for
 * this reader: the builder's options *are* the trimmed registry, so the interface cannot ask a
 * question the server will refuse.
 */
export function ReportsClient({
  widgets,
  reports,
  entities,
}: {
  widgets: DashboardWidget[];
  reports: ReportDefinitionDto[];
  entities: EntityOption[];
}) {
  const t = useTranslations('reports');
  const { refresh } = useRefresh();
  const [building, setBuilding] = useState(false);
  const [result, setResult] = useState<{ id: string; data: ReportResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(report: ReportDefinitionDto) {
    setBusy(report.id);
    setError(null);
    try {
      const res = await fetch(`/api/reports/${report.id}/run`, { method: 'POST' });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('runError'));
      // The API wraps success payloads in `{ data }`; the proxy passes the envelope through.
      const body = (await res.json()) as { data?: ReportResult } & ReportResult;
      setResult({ id: report.id, data: body.data ?? body });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('runError'));
    } finally {
      setBusy(null);
    }
  }

  async function remove(report: ReportDefinitionDto) {
    setBusy(report.id);
    try {
      const res = await fetch(`/api/reports/${report.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('deleteError'));
      if (result?.id === report.id) setResult(null);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('deleteError'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="reports-heading" className="mx-auto w-full max-w-5xl">
      <header className="mb-6">
        <h1 id="reports-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {widgets.length > 0 && (
        <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {widgets.map((widget) => (
            <WidgetCard key={widget.key} widget={widget} />
          ))}
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('saved.title')}</h2>
        <Can permission="analytics.report.create">
          {entities.length > 0 && (
            <Button type="button" variant="secondary" onClick={() => setBuilding((open) => !open)}>
              {building ? t('builder.close') : t('builder.open')}
            </Button>
          )}
        </Can>
      </div>

      {building && entities.length > 0 && (
        <Builder
          entities={entities}
          onSaved={() => {
            setBuilding(false);
            refresh();
          }}
        />
      )}

      {reports.length === 0 ? (
        <EmptyState
          title={t('saved.empty.title')}
          description={t('saved.empty.body')}
          // The CTA opens the builder when there is something to build a report *about*. With no
          // reportable subject — a reader who holds the report keys but none of the entity keys —
          // it points at the dashboard instead, because "build one" would lead to an empty form.
          action={
            entities.length > 0
              ? { label: t('builder.open'), onClick: () => setBuilding(true) }
              : { label: t('backToDashboard'), href: '/dashboard' }
          }
        />
      ) : (
        <ul className="space-y-3">
          {reports.map((report) => (
            <li key={report.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-fg">{report.name}</p>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {t(`entities.${report.entity}` as 'entities.enrollments')}
                    {report.isShared && ` · ${t('saved.shared')}`}
                    {!report.isOwn && report.ownerName && ` · ${report.ownerName}`}
                    {report.scheduleFrequency !== 'NONE' &&
                      ` · ${t(`schedule.${report.scheduleFrequency}` as 'schedule.DAILY')}`}
                  </p>
                  {report.description && <p className="mt-1 text-sm text-fg-muted">{report.description}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {report.canRun ? (
                    <Can permission="analytics.report.run">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy === report.id}
                        onClick={() => void run(report)}
                      >
                        {busy === report.id ? t('running') : t('run')}
                      </Button>
                    </Can>
                  ) : (
                    <span className="self-center text-xs text-fg-muted">{t('noRecordAccess')}</span>
                  )}
                  {report.canRun && (
                    <Can permission="analytics.report.export">
                      <a
                        href={`/api/reports/${report.id}/export`}
                        className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium text-fg hover:bg-surface-muted"
                      >
                        {t('exportCsv')}
                      </a>
                    </Can>
                  )}
                  {report.isOwn && (
                    <Can permission="analytics.report.delete">
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy === report.id}
                        onClick={() => void remove(report)}
                      >
                        {t('delete')}
                      </Button>
                    </Can>
                  )}
                </div>
              </div>

              {result?.id === report.id && <ResultTable result={result.data} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function WidgetCard({ widget }: { widget: DashboardWidget }) {
  const t = useTranslations('reports');
  const label = t(`widgets.${widget.key}.label` as 'widgets.activeLearners.label');
  const value =
    widget.value === null
      ? '—'
      : widget.kind === 'percent'
        ? `${widget.value}%`
        : widget.kind === 'money'
          ? `${widget.currency ?? ''} ${formatCell(widget.value, 'money')}`.trim()
          : String(widget.value);

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-fg">{value}</p>
      {widget.captionKey && (
        <p className="mt-1 text-xs text-fg-muted">
          {t(`widgets.${widget.key}.caption` as 'widgets.completions.caption')}
        </p>
      )}
    </div>
  );
}

function ResultTable({ result }: { result: ReportResult }) {
  const t = useTranslations('reports');
  const tableLabels = useTableLabels();
  if (result.rows.length === 0) {
    return <p className="mt-4 text-sm text-fg-muted">{t('result.empty')}</p>;
  }

  /*
    The column set is whatever the report asked for, so the grid's width is unbounded — which is
    exactly the case a fixed `min-w-[32rem]` could not describe and a card layout can. Rows carry
    no identity of their own (a report row is a tuple, not a record), so the index is the key;
    that is sound here because the table is read-only and nothing selects or reorders rows.
  */
  const columns = result.columns.map((column) => ({
    key: column.key,
    header: t(column.labelKey.replace(/^reports\./, '') as 'columns.learnerName'),
    numeric: column.type === 'number',
    cell: (row: ReportResult['rows'][number]) => formatCell(row[column.key] ?? null, column.type) || '—',
  }));

  const firstColumn = result.columns[0];
  // A Map rather than `rows.indexOf(row)` inside `rowId`: that call runs once per row and scans
  // the array each time, so a 5,000-row report would do 12.5M comparisons to render its keys.
  const position = new Map(result.rows.map((row, index) => [row, index]));

  return (
    <div className="mt-4">
      <DataTable
        rows={result.rows}
        columns={columns}
        rowId={(row) => String(position.get(row))}
        rowLabel={(row) => (firstColumn ? formatCell(row[firstColumn.key] ?? null, firstColumn.type) : '')}
        caption={t('tableCaption')}
        captionHidden
        sortMode="client"
        labels={tableLabels}
      />
      <p className="mt-2 text-xs text-fg-muted">
        {t('result.count', { count: result.rowCount })}
        {/* Never hide a cut-off list: a partial answer that looks whole is the one that gets quoted. */}
        {result.truncated && ` · ${t('result.truncated')}`}
      </p>
    </div>
  );
}

/**
 * The builder. Column choice, up to three filters and an optional grouped measure — every option
 * comes from what the API said this reader may report on.
 */
/** A form value as text. A `File` has no place in any of these fields, so it reads as empty. */
function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

function Builder({ entities, onSaved }: { entities: EntityOption[]; onSaved: () => void }) {
  const t = useTranslations('reports');
  const [entityKey, setEntityKey] = useState(entities[0]?.key ?? '');
  const entity = entities.find((item) => item.key === entityKey) ?? entities[0];
  const [columns, setColumns] = useState<string[]>([...(entities[0]?.defaultColumns ?? [])]);
  const [groupBy, setGroupBy] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function chooseEntity(key: string) {
    setEntityKey(key);
    setColumns([...(entities.find((item) => item.key === key)?.defaultColumns ?? [])]);
    setGroupBy('');
  }

  async function save(form: FormData) {
    setSaving(true);
    setError(null);
    const filterColumn = text(form, 'filterColumn');
    const filterValue = text(form, 'filterValue');
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: text(form, 'name'),
          description: text(form, 'description') || null,
          entity: entityKey,
          // A grouped report measures; a flat one lists. The two are never sent together, which
          // is exactly what the contract refuses.
          columns: groupBy ? [] : columns,
          filters:
            filterColumn && filterValue
              ? [{ column: filterColumn, op: text(form, 'filterOp') || 'eq', value: filterValue }]
              : [],
          groupBy: groupBy || null,
          aggregations: groupBy ? [{ fn: 'count' }] : [],
          sortDir: 'desc',
          rowLimit: 1000,
          isShared: form.get('isShared') === 'on',
          scheduleFrequency: text(form, 'scheduleFrequency') || 'NONE',
          scheduleRecipients: text(form, 'recipients')
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
        }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('saveError'));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('saveError'));
    } finally {
      setSaving(false);
    }
  }

  if (!entity) return null;

  return (
    <form
      action={save}
      className="mb-6 space-y-4 rounded-lg border border-border bg-surface p-4"
      aria-label={t('builder.open')}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="report-name" className="block text-sm font-medium text-fg">
            {t('builder.name')}
          </label>
          <input id="report-name" name="name" required maxLength={120} className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="report-entity" className="block text-sm font-medium text-fg">
            {t('builder.subject')}
          </label>
          <select
            id="report-entity"
            className={INPUT}
            value={entityKey}
            onChange={(event) => chooseEntity(event.target.value)}
          >
            {entities.map((item) => (
              <option key={item.key} value={item.key}>
                {t(`entities.${item.key}` as 'entities.enrollments')}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="report-description" className="block text-sm font-medium text-fg">
          {t('builder.description')}
        </label>
        <input id="report-description" name="description" maxLength={500} className={INPUT} />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t('builder.columns')}</legend>
        <div className="flex flex-wrap gap-3">
          {entity.columns.map((column) => (
            <label key={column.key} className="flex items-center gap-1.5 text-sm text-fg">
              <input
                type="checkbox"
                className="size-4 rounded border-border"
                checked={columns.includes(column.key)}
                disabled={groupBy !== ''}
                onChange={(event) =>
                  setColumns((current) =>
                    event.target.checked
                      ? [...current, column.key]
                      : current.filter((key) => key !== column.key),
                  )
                }
              />
              {t(column.labelKey.replace(/^reports\./, '') as 'columns.learnerName')}
              {column.sensitive && <span className="text-xs text-fg-muted">·{t('builder.sensitive')}</span>}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="report-group" className="block text-sm font-medium text-fg">
            {t('builder.groupBy')}
          </label>
          <select
            id="report-group"
            className={INPUT}
            value={groupBy}
            onChange={(event) => setGroupBy(event.target.value)}
          >
            <option value="">{t('builder.noGroup')}</option>
            {entity.columns
              .filter((column) => column.groupable)
              .map((column) => (
                <option key={column.key} value={column.key}>
                  {t(column.labelKey.replace(/^reports\./, '') as 'columns.status')}
                </option>
              ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="report-filter-column" className="block text-sm font-medium text-fg">
            {t('builder.filter')}
          </label>
          <select id="report-filter-column" name="filterColumn" className={INPUT} defaultValue="">
            <option value="">{t('builder.noFilter')}</option>
            {entity.columns
              .filter((column) => column.filterable)
              .map((column) => (
                <option key={column.key} value={column.key}>
                  {t(column.labelKey.replace(/^reports\./, '') as 'columns.status')}
                </option>
              ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="report-filter-value" className="block text-sm font-medium text-fg">
            {t('builder.filterValue')}
          </label>
          <div className="flex gap-2">
            <select
              name="filterOp"
              className={`${INPUT} w-24`}
              defaultValue="eq"
              aria-label={t('builder.filterOp')}
            >
              <option value="eq">=</option>
              <option value="ne">≠</option>
              <option value="contains">≈</option>
              <option value="gte">≥</option>
              <option value="lte">≤</option>
            </select>
            <input id="report-filter-value" name="filterValue" maxLength={200} className={INPUT} />
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="report-schedule" className="block text-sm font-medium text-fg">
            {t('builder.schedule')}
          </label>
          <select id="report-schedule" name="scheduleFrequency" className={INPUT} defaultValue="NONE">
            <option value="NONE">{t('schedule.NONE')}</option>
            <option value="DAILY">{t('schedule.DAILY')}</option>
            <option value="WEEKLY">{t('schedule.WEEKLY')}</option>
            <option value="MONTHLY">{t('schedule.MONTHLY')}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="report-recipients" className="block text-sm font-medium text-fg">
            {t('builder.recipients')}
          </label>
          <input
            id="report-recipients"
            name="recipients"
            className={INPUT}
            placeholder="office@example.com"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm text-fg">
        <input type="checkbox" name="isShared" className="size-4 rounded border-border" />
        {t('builder.share')}
      </label>
      <p className="text-xs text-fg-muted">{t('builder.shareNote')}</p>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      <Button type="submit" disabled={saving}>
        {saving ? t('builder.saving') : t('builder.save')}
      </Button>
    </form>
  );
}
