'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AttendanceRegister, Regularization } from '@akechi/contracts';
import { Button, Can, controlClass, DataTable, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';
import { useTableLabels } from '../../../lib/use-table-labels';

/**
 * The course register: classes across, learners down.
 *
 * Two things this grid refuses to blur. A learner nobody has marked shows "—" and no percentage,
 * not 0% — being unrecorded is not being absent. And a learner below the minimum is flagged only
 * when there *is* a minimum and they are known to be below it, so an empty register never accuses
 * anyone.
 */
const MARK_CLASS: Record<string, string> = {
  PRESENT: 'text-success',
  LATE: 'text-warning-text',
  ABSENT: 'text-danger-text',
  EXCUSED: 'text-fg-muted',
};

export function AttendanceClient({
  register,
  courses,
  pending,
}: {
  register: AttendanceRegister;
  courses: { id: string; title: string }[];
  pending: Regularization[];
}) {
  const t = useTranslations('attendance');
  const tableLabels = useTableLabels();

  const inputClass = controlClass('sm');

  return (
    <section aria-labelledby="attendance-heading" className="mx-auto w-full max-w-5xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="attendance-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <form method="get" className="flex items-end gap-2">
          <div className="space-y-1.5">
            <label htmlFor="attendance-course" className="block text-sm font-medium text-fg">
              {t('course')}
            </label>
            <select
              id="attendance-course"
              name="course"
              defaultValue={register.courseId}
              className={inputClass}
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="secondary" size="sm">
            {t('show')}
          </Button>
        </form>
      </header>

      <RulePanel register={register} />
      {pending.length > 0 ? <PendingPanel pending={pending} /> : null}

      {register.sessions.length === 0 || register.rows.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.action'), href: '/live' }}
        />
      ) : (
        /*
          A register is the widest thing in the product and the only one whose width is *unbounded*:
          one column per session, so a term's worth of classes is a grid nobody can read on a phone
          and a fixed `min-w` could never have described. Below `sm` this becomes one card per
          learner with a session-name/mark pair per line, which is the shape a register actually has.
        */
        <DataTable
          rows={register.rows}
          rowId={(row) => row.userId}
          rowLabel={(row) => row.name}
          caption={t('caption', { course: register.courseTitle })}
          captionHidden
          sortMode="client"
          labels={tableLabels}
          columns={[
            {
              key: 'learner',
              header: t('learner'),
              sortValue: (row) => row.name,
              cell: (row) => (
                <>
                  {row.name}
                  <span className="block text-xs font-normal text-fg-muted">{row.email}</span>
                </>
              ),
            },
            ...register.sessions.map((session, index) => ({
              key: session.id,
              header: `${session.title} · ${new Date(session.startsAt).toLocaleDateString()}`,
              cell: (row: (typeof register.rows)[number]) => {
                const mark = row.marks[index];
                return mark === null || mark === undefined ? (
                  <span className="text-fg-muted" aria-label={t('unmarked')}>
                    —
                  </span>
                ) : (
                  <span className={MARK_CLASS[mark] ?? 'text-fg'}>{t(`status.${mark}`)}</span>
                );
              },
            })),
            {
              key: 'percent',
              header: t('percent'),
              align: 'right',
              numeric: true,
              sortValue: (row) => row.percent,
              cell: (row) =>
                row.percent === null ? (
                  <span className="text-xs font-normal text-fg-muted">{t('nothingMarked')}</span>
                ) : (
                  <>
                    {row.percent}%
                    <span className="block text-xs font-normal text-fg-muted">
                      {t('ofClasses', { present: row.present, counted: row.counted })}
                    </span>
                    {row.meetsMinimum === false ? (
                      <span className="block text-xs font-normal text-danger-text">
                        {t('belowMinimum', { min: register.rule?.minPercent ?? 0 })}
                      </span>
                    ) : null}
                  </>
                ),
            },
          ]}
        />
      )}
    </section>
  );
}

/**
 * The minimum-attendance rule (FR-ATT-2).
 *
 * `blocksAssessment` is deliberately a second, separate switch rather than implied by setting a
 * percentage: most institutes want to measure attendance long before they want to stop anyone
 * sitting an exam, and the copy says outright what turning it on does.
 */
function RulePanel({ register }: { register: AttendanceRegister }) {
  const t = useTranslations('attendance');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [minPercent, setMinPercent] = useState(String(register.rule?.minPercent ?? 75));
  const [blocks, setBlocks] = useState(register.rule?.blocksAssessment ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(clear = false) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/live/courses/${register.courseId}/attendance/rule`, {
        method: clear ? 'DELETE' : 'PUT',
        headers: { 'content-type': 'application/json' },
        body: clear
          ? undefined
          : JSON.stringify({ minPercent: Number(minPercent) || 0, blocksAssessment: blocks }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Can permission="live.attendance.manage">
      <section className="mb-4 rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-fg">{t('rule.title')}</h2>
        <p className="mt-1 text-xs text-fg-muted">{t('rule.help')}</p>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {error}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <label htmlFor="rule-min" className="block text-sm font-medium text-fg">
              {t('rule.min')}
            </label>
            <input
              id="rule-min"
              type="number"
              min={0}
              max={100}
              value={minPercent}
              onChange={(e) => setMinPercent(e.target.value)}
              className={controlClass('sm', 'w-24')}
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm text-fg">
            <input type="checkbox" checked={blocks} onChange={(e) => setBlocks(e.target.checked)} />
            {t('rule.blocks')}
          </label>
          <div className="flex gap-2 pb-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={busy || refreshing}
              onClick={() => void save(false)}
            >
              {tc('save')}
            </Button>
            {register.rule ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                loading={busy || refreshing}
                onClick={() => void save(true)}
              >
                {t('rule.clear')}
              </Button>
            ) : null}
          </div>
        </div>
      </section>
    </Can>
  );
}

/** Corrections waiting on a decision (FR-ATT-3). Approving is what writes the register. */
function PendingPanel({ pending }: { pending: Regularization[] }) {
  const t = useTranslations('attendance');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [note, setNote] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, approve: boolean) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/live/live/regularizations/${id}/decide`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ approve, note: note[id] || null }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Can permission="live.regularization.decide">
      <section className="mb-4 rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-fg">{t('pending.title', { count: pending.length })}</h2>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {error}
          </p>
        ) : null}
        <ul className="mt-3 space-y-3">
          {pending.map((request) => (
            <li key={request.id} className="rounded-md border border-border p-3">
              <p className="text-sm text-fg">
                {t('pending.line', {
                  name: request.userName,
                  session: request.sessionTitle,
                  from: request.currentStatus ? t(`status.${request.currentStatus}`) : t('unmarked'),
                  to: t(`status.${request.requestedStatus}`),
                })}
              </p>
              <p className="mt-1 text-sm text-fg-muted">“{request.reason}”</p>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <input
                  aria-label={t('pending.note')}
                  placeholder={t('pending.note')}
                  value={note[request.id] ?? ''}
                  onChange={(e) => setNote((current) => ({ ...current, [request.id]: e.target.value }))}
                  className={controlClass('sm', 'flex-1')}
                />
                <Button
                  size="sm"
                  loading={busy === request.id || refreshing}
                  onClick={() => void decide(request.id, true)}
                >
                  {t('pending.approve')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy === request.id || refreshing}
                  onClick={() => void decide(request.id, false)}
                >
                  {t('pending.reject')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </Can>
  );
}
