'use client';

import { useTranslations } from 'next-intl';
import type { AgeingBucket, CollectionsReport } from '@akechi/contracts';
import { Button, controlClass, DataTable, EmptyState } from '@akechi/ui';
import { useTableLabels } from '../../../../lib/use-table-labels';

/**
 * The collections report.
 *
 * Two clocks, and the copy says so: the top row is money that moved in the window, the ageing
 * table is what is owed today. Conflating them is how a collections list ends up hiding the
 * oldest debts — the ones it exists to surface.
 */
const BUCKETS: AgeingBucket[] = ['CURRENT', 'DAYS_1_30', 'DAYS_31_60', 'DAYS_61_90', 'DAYS_90_PLUS'];

function money(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 100);
}

export function ReportsClient({
  report,
  courses,
  filters,
}: {
  report: CollectionsReport;
  courses: { id: string; title: string }[];
  filters: { from: string; to: string; courseId: string };
}) {
  const t = useTranslations('financeReports');
  const tableLabels = useTableLabels();
  const c = report.currency;

  const inputClass = controlClass('sm', 'w-auto');

  return (
    <section aria-labelledby="reports-heading" className="mx-auto w-full max-w-5xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="reports-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <label htmlFor="report-from" className="block text-xs font-medium text-fg">
              {t('from')}
            </label>
            <input
              id="report-from"
              type="date"
              name="from"
              defaultValue={filters.from}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="report-to" className="block text-xs font-medium text-fg">
              {t('to')}
            </label>
            <input id="report-to" type="date" name="to" defaultValue={filters.to} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="report-course" className="block text-xs font-medium text-fg">
              {t('course')}
            </label>
            <select id="report-course" name="courseId" defaultValue={filters.courseId} className={inputClass}>
              <option value="">{t('allCourses')}</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" size="sm" variant="secondary">
            {t('apply')}
          </Button>
        </form>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t('billed')} value={money(report.billedMinor, c)} hint={t('inWindow')} />
        <Stat label={t('collected')} value={money(report.collectedMinor, c)} hint={t('inWindow')} />
        <Stat label={t('refunded')} value={money(report.refundedMinor, c)} hint={t('inWindow')} />
        <Stat label={t('outstanding')} value={money(report.outstandingMinor, c)} hint={t('asAtToday')} />
      </div>

      <section className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-fg">{t('ageing.title')}</h2>
        <p className="mt-1 text-xs text-fg-muted">{t('ageing.help')}</p>

        {report.ageing.rows.length === 0 ? (
          <EmptyState
            title={t('ageing.empty.title')}
            description={t('ageing.empty.body')}
            action={{ label: t('ageing.empty.action'), href: '/finance' }}
          />
        ) : (
          <div className="mt-3">
            <DataTable
              rows={report.ageing.rows}
              rowId={(row) => row.userId}
              rowLabel={(row) => row.learnerName ?? row.userId}
              caption={t('ageing.caption')}
              captionHidden
              sortMode="client"
              labels={tableLabels}
              columns={[
                {
                  key: 'learner',
                  header: t('ageing.learner'),
                  sortValue: (row) => row.learnerName ?? row.userId,
                  cell: (row) => (
                    <>
                      {row.learnerName ?? row.userId}
                      {row.oldestDays !== null ? (
                        <span className="block text-xs font-normal text-danger-text">
                          {t('ageing.oldest', { days: row.oldestDays })}
                        </span>
                      ) : null}
                    </>
                  ),
                },
                ...BUCKETS.map((bucket) => ({
                  key: bucket,
                  header: t(`ageing.bucket.${bucket}`),
                  numeric: true,
                  align: 'right' as const,
                  sortValue: (row: (typeof report.ageing.rows)[number]) => row.buckets[bucket] ?? 0,
                  cell: (row: (typeof report.ageing.rows)[number]) =>
                    row.buckets[bucket] ? money(row.buckets[bucket] ?? 0, c) : '—',
                })),
                {
                  key: 'total',
                  header: t('ageing.total'),
                  numeric: true,
                  align: 'right',
                  sortValue: (row) => row.outstandingMinor,
                  cell: (row) => money(row.outstandingMinor, c),
                },
              ]}
              footer={{
                label: t('ageing.total'),
                cell: (column) => {
                  if (column.key === 'learner') return null;
                  if (column.key === 'total') return money(report.outstandingMinor, c);
                  return money(report.ageing.totals[column.key as (typeof BUCKETS)[number]] ?? 0, c);
                },
              }}
            />
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Panel title={t('byMethod.title')} empty={t('byMethod.empty')} rows={report.byMethod.length}>
          <ul className="space-y-1">
            {report.byMethod.map((entry) => (
              <li key={entry.method} className="flex justify-between text-sm">
                <span className="text-fg">{t(`method.${entry.method}`)}</span>
                <span className="text-fg-muted">
                  {money(entry.amountMinor, c)} · {t('byMethod.count', { count: entry.count })}
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title={t('tax.title')} empty={t('tax.empty')} rows={report.taxByRate.length}>
          <ul className="space-y-1">
            {report.taxByRate.map((entry) => (
              <li key={entry.name} className="flex justify-between text-sm">
                <span className="text-fg">
                  {entry.name} · {(entry.basisPoints / 100).toFixed(2)}%
                </span>
                <span className="text-fg-muted">{money(entry.taxMinor, c)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title={t('byCourse.title')} empty={t('byCourse.empty')} rows={report.byCourse.length}>
        <ul className="space-y-1">
          {report.byCourse.map((entry) => (
            <li key={entry.courseId ?? 'none'} className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-fg">{entry.courseTitle ?? t('byCourse.noCourse')}</span>
              <span className="text-fg-muted">
                {t('byCourse.line', {
                  billed: money(entry.billedMinor, c),
                  collected: money(entry.collectedMinor, c),
                  outstanding: money(entry.outstandingMinor, c),
                })}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <p className="text-xs text-fg-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold text-fg">{value}</p>
      <p className="mt-0.5 text-xs text-fg-muted">{hint}</p>
    </div>
  );
}

function Panel({
  title,
  empty,
  rows,
  children,
}: {
  title: string;
  empty: string;
  rows: number;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border p-4">
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      <div className="mt-2">{rows === 0 ? <p className="text-sm text-fg-muted">{empty}</p> : children}</div>
    </section>
  );
}
