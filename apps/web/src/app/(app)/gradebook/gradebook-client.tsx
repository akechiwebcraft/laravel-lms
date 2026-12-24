'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Gradebook, GradeScale } from '@akechi/contracts';
import { Button, Can, controlClass, DataTable, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';
import { useTableLabels } from '../../../lib/use-table-labels';

/**
 * The staff grid: learners down, items across, and the cell a teacher can override.
 *
 * A blank cell carries **why** it is blank as its text, not as a dash — "—" and "0" look alike in
 * a table and mean completely different things to the person in that row.
 */
export function GradebookClient({
  gradebook,
  courses,
  scales,
}: {
  gradebook: Gradebook;
  courses: { id: string; title: string }[];
  scales: GradeScale[];
}) {
  const t = useTranslations('gradebook');
  const tableLabels = useTableLabels();
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [editing, setEditing] = useState<{ userId: string; itemKind: string; itemId: string } | null>(null);
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(clear = false) {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/grade/courses/${gradebook.courseId}/gradebook/overrides`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          itemKind: editing.itemKind,
          itemId: editing.itemId,
          userId: editing.userId,
          marks: clear ? null : Number(value),
          reason: reason || null,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setEditing(null);
      setValue('');
      setReason('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  const inputClass = controlClass('sm');

  return (
    <section aria-labelledby="gradebook-heading" className="mx-auto w-full max-w-5xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="gradebook-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <form method="get" className="flex items-end gap-2">
          <div className="space-y-1.5">
            <label htmlFor="gradebook-course" className="block text-sm font-medium text-fg">
              {t('course')}
            </label>
            <select
              id="gradebook-course"
              name="course"
              defaultValue={gradebook.courseId}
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

      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {gradebook.items.length > 0 ? <SchemePanel gradebook={gradebook} /> : null}
      {scales.length > 0 ? <ScalePanel gradebook={gradebook} scales={scales} /> : null}

      {gradebook.items.length === 0 || gradebook.rows.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.action'), href: '/assignments' }}
        />
      ) : (
        /*
          The gradebook is the widest table in the product — one column per assessment — so it is
          also the one where a missing tab stop hides the most. Everything past the first two or
          three columns was unreachable without a pointer.
        */
        <DataTable
          rows={gradebook.rows}
          rowId={(row) => row.userId}
          rowLabel={(row) => row.name}
          caption={t('caption', { course: gradebook.courseTitle })}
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
            ...gradebook.items.map((item, index) => ({
              key: `${item.kind}-${item.id}`,
              header: `${item.title} · ${t('outOf', { marks: item.maxMarks })}`,
              cell: (row: (typeof gradebook.rows)[number]) => {
                const cell = row.cells[index];
                if (!cell) return null;
                const isEditing =
                  editing?.userId === row.userId &&
                  editing.itemKind === cell.itemKind &&
                  editing.itemId === cell.itemId;
                return (
                  <div className="align-top">
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          aria-label={t('overrideMark')}
                          type="number"
                          min={0}
                          step="0.5"
                          value={value}
                          onChange={(e) => setValue(e.target.value)}
                          className={inputClass}
                        />
                        <input
                          aria-label={t('overrideReason')}
                          placeholder={t('overrideReason')}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          className={inputClass}
                        />
                        <div className="flex flex-wrap gap-1">
                          <Button size="sm" loading={busy || refreshing} onClick={() => void save(false)}>
                            {tc('save')}
                          </Button>
                          {cell.overrideMarks !== null ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busy || refreshing}
                              onClick={() => void save(true)}
                            >
                              {t('clearOverride')}
                            </Button>
                          ) : null}
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                            {tc('cancel')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Can permission="grade.grade.update" fallback={<CellValue cell={cell} />}>
                        <button
                          type="button"
                          className="rounded px-1 text-start hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          onClick={() => {
                            setEditing({
                              userId: row.userId,
                              itemKind: cell.itemKind,
                              itemId: cell.itemId,
                            });
                            setValue(cell.finalMarks === null ? '' : String(cell.finalMarks));
                            setReason(cell.overrideReason ?? '');
                          }}
                        >
                          <CellValue cell={cell} />
                        </button>
                      </Can>
                    )}
                  </div>
                );
              },
            })),
            {
              key: 'total',
              header: t('total'),
              align: 'right',
              numeric: true,
              sortValue: (row) => row.weightedPercent ?? row.percent,
              cell: (row) =>
                /* On a weighted course the weighted percentage *is* the mark, so it leads and
                   the raw sum stays beneath it as the working. */
                row.weightedPercent !== null ? (
                  <>
                    {row.weightedPercent}%
                    <span className="block text-xs font-normal text-fg-muted">
                      {t('rawTotal', { total: row.total, outOf: row.outOf })}
                    </span>
                  </>
                ) : (
                  <>
                    {row.total} / {row.outOf}
                    {row.percent !== null ? (
                      <span className="block text-xs font-normal text-fg-muted">{row.percent}%</span>
                    ) : null}
                  </>
                ),
            },
            ...(gradebook.scale
              ? [
                  {
                    key: 'grade',
                    header: t('grade'),
                    cell: (row: (typeof gradebook.rows)[number]) => <AwardValue award={row.award} />,
                  },
                ]
              : []),
          ]}
        />
      )}
    </section>
  );
}

/**
 * The weighting scheme (FR-GRD-1).
 *
 * Collapsed by default: most courses are not weighted, and a panel of empty category boxes above
 * every gradebook would be noise. The running total is shown as it is typed because the API
 * refuses anything that does not add to 100 — better to see that coming than to be refused.
 */
function SchemePanel({ gradebook }: { gradebook: Gradebook }) {
  const t = useTranslations('gradebook');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [open, setOpen] = useState(gradebook.scheme.length > 0);
  const [rows, setRows] = useState(
    gradebook.scheme.map((category) => ({
      name: category.name,
      weightPercent: String(category.weightPercent),
      dropLowest: String(category.dropLowest),
      items: category.items.map((item) => `${item.itemKind}:${item.itemId}`),
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = rows.reduce((sum, row) => sum + (Number(row.weightPercent) || 0), 0);
  const inputClass = controlClass('sm');

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/grade/courses/${gradebook.courseId}/gradebook/scheme`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          categories: rows.map((row) => ({
            name: row.name.trim(),
            weightPercent: Number(row.weightPercent) || 0,
            dropLowest: Number(row.dropLowest) || 0,
            items: row.items.map((key) => {
              const [itemKind, itemId] = key.split(':');
              return { itemKind, itemId };
            }),
          })),
        }),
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
    <Can permission="grade.grade.update">
      <section
        aria-labelledby="scheme-heading"
        className="mb-4 rounded-lg border border-border bg-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="scheme-heading" className="text-sm font-semibold text-fg">
            {t('scheme.heading')}
          </h2>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen((prev) => !prev)}>
            {open ? t('scheme.hide') : t('scheme.show')}
          </Button>
        </div>

        {!open ? (
          <p className="mt-1 text-xs text-fg-muted">
            {gradebook.scheme.length === 0
              ? t('scheme.none')
              : t('scheme.summary', {
                  categories: gradebook.scheme.map((c) => `${c.name} ${c.weightPercent}%`).join(' · '),
                })}
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <p className="text-xs text-fg-muted">{t('scheme.hint')}</p>

            {rows.map((row, index) => (
              <fieldset key={index} className="rounded-md border border-border p-3">
                <legend className="px-1 text-xs font-medium text-fg">
                  {t('scheme.category', { no: index + 1 })}
                </legend>
                <div className="grid gap-2 sm:grid-cols-[1fr_5rem_6rem_auto]">
                  <div className="space-y-1.5">
                    <label htmlFor={`cat-name-${index}`} className="block text-xs text-fg-muted">
                      {t('scheme.name')}
                    </label>
                    <input
                      id={`cat-name-${index}`}
                      value={row.name}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) => (i === index ? { ...r, name: e.target.value } : r)),
                        )
                      }
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor={`cat-weight-${index}`} className="block text-xs text-fg-muted">
                      {t('scheme.weight')}
                    </label>
                    <input
                      id={`cat-weight-${index}`}
                      type="number"
                      min={0}
                      max={100}
                      value={row.weightPercent}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) => (i === index ? { ...r, weightPercent: e.target.value } : r)),
                        )
                      }
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor={`cat-drop-${index}`} className="block text-xs text-fg-muted">
                      {t('scheme.dropLowest')}
                    </label>
                    <input
                      id={`cat-drop-${index}`}
                      type="number"
                      min={0}
                      max={20}
                      value={row.dropLowest}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) => (i === index ? { ...r, dropLowest: e.target.value } : r)),
                        )
                      }
                      className={inputClass}
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`${t('scheme.remove')}: ${row.name || index + 1}`}
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                    >
                      {t('scheme.remove')}
                    </Button>
                  </div>
                </div>

                <ul className="mt-2 space-y-1">
                  {gradebook.items.map((item) => {
                    const key = `${item.kind}:${item.id}`;
                    const claimedElsewhere = rows.some(
                      (other, otherIndex) => otherIndex !== index && other.items.includes(key),
                    );
                    return (
                      <li key={key}>
                        <label className="flex items-center gap-2 text-xs text-fg">
                          <input
                            type="checkbox"
                            checked={row.items.includes(key)}
                            disabled={claimedElsewhere}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((r, i) =>
                                  i === index
                                    ? {
                                        ...r,
                                        items: e.target.checked
                                          ? [...r.items, key]
                                          : r.items.filter((candidate) => candidate !== key),
                                      }
                                    : r,
                                ),
                              )
                            }
                            className="h-4 w-4 rounded border-border text-brand focus:ring-brand"
                          />
                          {item.title}
                          {claimedElsewhere ? (
                            <span className="text-fg-muted">{t('scheme.inAnother')}</span>
                          ) : null}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ))}

            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setRows((prev) => [...prev, { name: '', weightPercent: '0', dropLowest: '0', items: [] }])
                }
              >
                {t('scheme.add')}
              </Button>
              <div className="flex items-center gap-3">
                {rows.length > 0 ? (
                  <span
                    aria-live="polite"
                    className={total === 100 ? 'text-xs text-fg-muted' : 'text-xs text-danger-text'}
                  >
                    {t('scheme.total', { total })}
                  </span>
                ) : null}
                <Button type="button" loading={busy || refreshing} onClick={() => void save()}>
                  {tc('save')}
                </Button>
              </div>
            </div>

            {gradebook.uncategorisedItems.length > 0 ? (
              <p className="text-xs text-fg-muted">
                {t('scheme.uncategorised', { count: gradebook.uncategorisedItems.length })}
              </p>
            ) : null}
          </div>
        )}
      </section>
    </Can>
  );
}

/**
 * Which letter/GPA scale this course reports against (FR-GRD-1).
 *
 * Only a picker: defining the bands is an institute-wide act under `grade.grade.manage`, and lives
 * on its own admin screen. What a course chooses is a course-level decision, so it sits here on
 * `grade.grade.update` — the same key that changes a mark.
 */
function ScalePanel({ gradebook, scales }: { gradebook: Gradebook; scales: GradeScale[] }) {
  const t = useTranslations('gradebook');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [scaleId, setScaleId] = useState(gradebook.scale?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fallback = scales.find((scale) => scale.isDefault);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/grade/courses/${gradebook.courseId}/gradebook/scale`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scaleId: scaleId || null }),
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
    <Can permission="grade.grade.update">
      <section className="mb-4 rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-fg">{t('scale.title')}</h2>
        <p className="mt-1 text-xs text-fg-muted">{t('scale.help')}</p>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {error}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <label htmlFor="gradebook-scale" className="block text-sm font-medium text-fg">
              {t('scale.label')}
            </label>
            <select
              id="gradebook-scale"
              value={scaleId}
              onChange={(e) => setScaleId(e.target.value)}
              className={controlClass('sm')}
            >
              {/* "Institute default" names the scale it would fall back to, so the choice is not
                  made blind — and says plainly when there is no default to fall back to. */}
              <option value="">
                {fallback ? t('scale.inherit', { name: fallback.name }) : t('scale.none')}
              </option>
              {scales.map((scale) => (
                <option key={scale.id} value={scale.id}>
                  {scale.name}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={busy || refreshing}
            onClick={() => void save()}
          >
            {tc('save')}
          </Button>
        </div>
      </section>
    </Can>
  );
}

/**
 * The letter, and the points beneath it where the scale carries them.
 *
 * A learner with nothing marked shows the reason rather than a band — printing the bottom band
 * against an empty row would read as a fail nobody earned.
 */
function AwardValue({ award }: { award: Gradebook['rows'][number]['award'] }) {
  const t = useTranslations('gradebook');
  if (!award) return <span className="text-xs text-fg-muted">{t('noGrade')}</span>;
  return (
    <span className={award.isPass ? 'font-medium text-fg' : 'font-medium text-danger-text'}>
      {award.label}
      {award.gradePoints !== null ? (
        <span className="block text-xs font-normal text-fg-muted">
          {t('gradePoints', { points: award.gradePoints })}
        </span>
      ) : null}
    </span>
  );
}

function CellValue({ cell }: { cell: Gradebook['rows'][number]['cells'][number] }) {
  if (cell.finalMarks === null) {
    return <span className="text-xs text-fg-muted">{cell.pending}</span>;
  }
  return (
    <span className="text-fg">
      {cell.finalMarks}
      {/* A marked cell that was overridden is flagged, so a total that does not add up from the
          underlying marks is explainable at a glance. */}
      {cell.overrideMarks !== null ? <span className="ms-1 text-xs text-warning">*</span> : null}
    </span>
  );
}
