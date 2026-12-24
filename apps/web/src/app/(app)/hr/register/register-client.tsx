'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { Holiday, HrSettings, StaffAttendanceStatus, StaffRegister } from '@akechi/contracts';
import { Button, Can, controlClass, DataTable, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';
import { useTableLabels } from '../../../../lib/use-table-labels';

const INPUT = controlClass('sm');

const STATUSES: StaffAttendanceStatus[] = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY', 'WEEKLY_OFF'];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/**
 * The staff register (E25).
 *
 * Marking is a form the whole day is saved from, not a row-by-row autosave: a register is read
 * across before it is right, and thirty separate writes would leave a half-marked day if the
 * connection dropped in the middle.
 */
export function RegisterClient({
  register,
  holidays,
  settings,
}: {
  register: StaffRegister;
  holidays: Holiday[];
  settings: HrSettings | null;
}) {
  const t = useTranslations('staffRegister');
  const tableLabels = useTableLabels();
  const router = useRouter();
  const { refresh, refreshing } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [marks, setMarks] = useState<Record<string, StaffAttendanceStatus>>(() =>
    Object.fromEntries(
      register.rows
        .filter((row) => row.status !== null)
        .map((row) => [row.staffId, row.status as StaffAttendanceStatus]),
    ),
  );
  const [managing, setManaging] = useState(false);

  async function send(path: string, method: string, body?: unknown, fallback = t('actionError')) {
    setError(null);
    setBusy(true);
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
      setBusy(false);
    }
  }

  const entries = Object.entries(marks).map(([staffId, status]) => ({ staffId, status }));

  return (
    <section aria-labelledby="register-heading" className="mx-auto w-full max-w-5xl">
      <header className="mb-6">
        <h1 id="register-heading" className="text-xl font-semibold text-fg">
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

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-44 space-y-1.5">
          <label htmlFor="register-date" className="block text-sm font-medium text-fg">
            {t('date')}
          </label>
          <input
            id="register-date"
            type="date"
            value={register.date}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(event) => router.push(`/hr/register?date=${event.target.value}`)}
            className={INPUT}
          />
        </div>
        {register.closedReason && (
          <p className="rounded-md border border-border bg-surface-muted px-3 py-2 text-sm text-fg-muted">
            {t('closed', { reason: register.closedReason })}
          </p>
        )}
      </div>

      {register.rows.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.cta'), href: '/hr/staff' }}
        />
      ) : (
        <DataTable
          rows={register.rows}
          rowId={(row) => row.staffId}
          rowLabel={(row) => row.staffName}
          caption={t('tableCaption')}
          captionHidden
          sortMode="client"
          labels={tableLabels}
          columns={[
            {
              key: 'person',
              header: t('columns.person'),
              sortValue: (row) => row.staffName,
              cell: (row) => (
                <>
                  <span className="font-medium text-fg">{row.staffName}</span>
                  <span className="block text-xs text-fg-muted">{row.employeeCode}</span>
                </>
              ),
            },
            {
              key: 'department',
              header: t('columns.department'),
              sortValue: (row) => row.department,
              cell: (row) => <span className="text-fg-muted">{row.department ?? '—'}</span>,
            },
            {
              key: 'status',
              header: t('columns.status'),
              cell: (row) => (
                <>
                  {row.onLeave && <span className="me-2 text-xs text-fg-muted">{t('onLeave')}</span>}
                  <Can
                    permission="hr.attendance.mark"
                    fallback={
                      <span className="text-fg-muted">
                        {row.status ? t(`status.${row.status}` as 'status.PRESENT') : t('unmarked')}
                      </span>
                    }
                  >
                    <label className="sr-only" htmlFor={`mark-${row.staffId}`}>
                      {t('markFor', { name: row.staffName })}
                    </label>
                    <select
                      id={`mark-${row.staffId}`}
                      className={INPUT}
                      value={marks[row.staffId] ?? ''}
                      onChange={(event) =>
                        setMarks((current) => ({
                          ...current,
                          [row.staffId]: event.target.value as StaffAttendanceStatus,
                        }))
                      }
                    >
                      <option value="">{t('unmarked')}</option>
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {t(`status.${status}` as 'status.PRESENT')}
                        </option>
                      ))}
                    </select>
                  </Can>
                </>
              ),
            },
          ]}
        />
      )}

      <Can permission="hr.attendance.mark">
        <div className="mt-4 flex justify-end">
          <Button
            type="button"
            disabled={busy || entries.length === 0 || refreshing}
            onClick={() => void send('hr/register', 'POST', { date: register.date, entries })}
          >
            {busy ? t('saving') : t('save')}
          </Button>
        </div>
      </Can>

      <Can permission="hr.holiday.manage">
        <div className="mt-8 rounded-lg border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-medium text-fg">{t('calendar.title')}</h2>
              <p className="mt-1 text-sm text-fg-muted">{t('calendar.subtitle')}</p>
            </div>
            <Button type="button" variant="secondary" onClick={() => setManaging((open) => !open)}>
              {managing ? t('cancel') : t('calendar.add')}
            </Button>
          </div>

          {managing && (
            <form
              className="mt-3 flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void send('hr/holidays', 'POST', {
                  date: text(form, 'date'),
                  name: text(form, 'name'),
                }).then((ok) => {
                  if (ok) setManaging(false);
                });
              }}
            >
              <div className="min-w-40 space-y-1.5">
                <label htmlFor="holiday-date" className="block text-sm font-medium text-fg">
                  {t('calendar.date')}
                </label>
                <input id="holiday-date" name="date" type="date" required className={INPUT} />
              </div>
              <div className="min-w-48 flex-1 space-y-1.5">
                <label htmlFor="holiday-name" className="block text-sm font-medium text-fg">
                  {t('calendar.name')}
                </label>
                <input id="holiday-name" name="name" required maxLength={120} className={INPUT} />
              </div>
              <Button type="submit" disabled={busy || refreshing}>
                {t('calendar.save')}
              </Button>
            </form>
          )}

          {holidays.length === 0 ? (
            <p className="mt-3 text-sm text-fg-muted">{t('calendar.none')}</p>
          ) : (
            <ul className="mt-3 space-y-1">
              {holidays.map((holiday) => (
                <li key={holiday.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-fg-muted">
                    {holiday.date} · {holiday.name}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || refreshing}
                    onClick={() => void send(`hr/holidays/${holiday.id}`, 'DELETE')}
                  >
                    {t('calendar.remove')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Can>

      {settings && (
        <Can permission="hr.settings.manage">
          <form
            className="mt-6 rounded-lg border border-border bg-surface p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const days = WEEKDAYS.filter((day) => form.get(`day-${day}`) === 'on');
              void send('hr/settings', 'PUT', { workingDays: days, fallbackApproverId: null });
            }}
          >
            <h2 className="font-medium text-fg">{t('week.title')}</h2>
            <p className="mt-1 text-sm text-fg-muted">{t('week.subtitle')}</p>
            <fieldset className="mt-3">
              <legend className="sr-only">{t('week.title')}</legend>
              <div className="flex flex-wrap gap-4">
                {WEEKDAYS.map((day) => (
                  <label key={day} className="flex items-center gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      name={`day-${day}`}
                      defaultChecked={settings.workingDays.includes(day)}
                      className="h-4 w-4 rounded border-border"
                    />
                    {t(`week.day.${day}` as 'week.day.1')}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-3">
              <Button type="submit" disabled={busy || refreshing}>
                {t('week.save')}
              </Button>
            </div>
          </form>
        </Can>
      )}
    </section>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
