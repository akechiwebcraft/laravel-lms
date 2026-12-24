'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GradeScale } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

/**
 * The scale editor.
 *
 * A scale is a table of bands, and the editor is that table — one row per band, highest first,
 * with the floor, the label, the points and whether it counts as a pass. The three rules the API
 * refuses on (a floor at 0, no two bands sharing a floor, points on all bands or none) are shown
 * as warnings while typing rather than sprung on save, because each of them is easy to violate by
 * accident and impossible to diagnose from a bare 400.
 */
type BandDraft = { label: string; minPercent: string; gradePoints: string; isPass: boolean };

const BLANK: BandDraft = { label: '', minPercent: '', gradePoints: '', isPass: true };

export function GradeScalesClient({ initial }: { initial: GradeScale[] }) {
  const t = useTranslations('gradeScales');
  const [editing, setEditing] = useState<GradeScale | 'new' | null>(null);

  return (
    <section aria-labelledby="grade-scales-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="grade-scales-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="grade.grade.manage">
          <Button size="sm" onClick={() => setEditing('new')}>
            {t('create')}
          </Button>
        </Can>
      </header>

      {editing ? (
        <ScaleForm scale={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
      ) : null}

      {initial.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('create'), onClick: () => setEditing('new') }}
        />
      ) : (
        <ul className="space-y-4">
          {initial.map((scale) => (
            <li key={scale.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-fg">
                    {scale.name}
                    {scale.isDefault ? (
                      <span className="ms-2 rounded bg-brand/10 px-1.5 py-0.5 text-xs font-normal text-brand">
                        {t('default')}
                      </span>
                    ) : null}
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">{t('usedBy', { count: scale.courseCount })}</p>
                </div>
                <Can permission="grade.grade.manage">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(scale)}>
                    {t('edit')}
                  </Button>
                </Can>
              </div>

              {/*
                The one table in the product that is deliberately NOT a `<DataTable>`.

                Every other hand-written grid moved, because below `sm` `DataTable` stops being a
                grid and becomes one card per row — which is the right answer for a directory. This
                is not a directory: it is three narrow columns (label, from, points) already nested
                inside one card per scale. Converting it would put cards inside cards and turn a
                four-band scale into four boxes, which is more chrome than content.

                It fits at 320px unaided, so the `overflow-x-auto` here is a safety net rather than
                the load-bearing thing it was on the wide grids; the tab stop stays because a
                scrollable region that can scroll at all must be reachable from a keyboard
                (WCAG 2.1.1).
              */}
              <div
                role="region"
                aria-label={t('bandsCaption', { name: scale.name })}
                tabIndex={0}
                className="mt-3 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <table className="w-full border-collapse text-sm">
                  <caption className="sr-only">{t('bandsCaption', { name: scale.name })}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="py-1 text-start font-medium text-fg-muted">
                        {t('band.label')}
                      </th>
                      <th scope="col" className="py-1 text-start font-medium text-fg-muted">
                        {t('band.from')}
                      </th>
                      <th scope="col" className="py-1 text-start font-medium text-fg-muted">
                        {t('band.points')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {scale.bands.map((band) => (
                      <tr key={band.id} className="border-t border-border">
                        {/*
                        The failing band carries a word as well as a colour. It used to carry
                        only `text-danger-text` — a class that resolved to nothing, so a failing
                        band was indistinguishable from a passing one. Even with the token fixed
                        that would still be colour as the sole channel (WCAG 1.4.1), which is
                        precisely the kind of table someone reads in greyscale print.
                      */}
                        <td className={band.isPass ? 'py-1 text-fg' : 'py-1 text-danger-text'}>
                          {band.label}
                          {!band.isPass ? (
                            <span className="ms-1.5 rounded bg-surface-muted px-1.5 py-0.5 text-xs font-medium text-fg">
                              {t('band.fail')}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-1 text-fg-muted">{band.minPercent}%</td>
                        <td className="py-1 text-fg-muted">
                          {band.gradePoints === null ? '—' : (band.gradePoints / 100).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ScaleForm({ scale, onDone }: { scale: GradeScale | null; onDone: () => void }) {
  const t = useTranslations('gradeScales');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [name, setName] = useState(scale?.name ?? '');
  const [isDefault, setIsDefault] = useState(scale?.isDefault ?? false);
  const [bands, setBands] = useState<BandDraft[]>(
    scale && scale.bands.length > 0
      ? scale.bands.map((band) => ({
          label: band.label,
          minPercent: String(band.minPercent),

          gradePoints: band.gradePoints === null ? '' : String(band.gradePoints / 100),
          isPass: band.isPass,
        }))
      : [{ ...BLANK, minPercent: '0' }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const floors = bands.map((band) => Number(band.minPercent));
  const withPoints = bands.filter((band) => band.gradePoints.trim() !== '').length;
  const warnings = [
    floors.includes(0) ? null : t('warn.floor'),
    new Set(floors).size === floors.length ? null : t('warn.duplicate'),
    withPoints === 0 || withPoints === bands.length ? null : t('warn.points'),
  ].filter((warning): warning is string => warning !== null);

  const inputClass = controlClass('sm');

  function set(index: number, patch: Partial<BandDraft>) {
    setBands((current) => current.map((band, i) => (i === index ? { ...band, ...patch } : band)));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(scale ? `/api/grade/grade-scales/${scale.id}` : '/api/grade/grade-scales', {
        method: scale ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          isDefault,
          bands: bands.map((band) => ({
            label: band.label.trim(),
            minPercent: Number(band.minPercent) || 0,
            // Points are typed in whole units and converted once, here — the API stores
            // hundredths, as it stores marks.
            gradePoints: band.gradePoints.trim() === '' ? null : Math.round(Number(band.gradePoints) * 100),
            isPass: band.isPass,
          })),
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      onDone();
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!scale) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/grade/grade-scales/${scale.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await problemMessage(res));
      onDone();
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-6 rounded-lg border border-border p-4">
      <h2 className="text-sm font-semibold text-fg">{scale ? t('form.edit') : t('form.create')}</h2>

      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      {warnings.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {warnings.map((warning) => (
            <li key={warning} className="text-xs text-warning-text">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 space-y-3">
        <div className="space-y-1.5">
          <label htmlFor="scale-name" className="block text-sm font-medium text-fg">
            {t('form.name')}
          </label>
          <input
            id="scale-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
          {t('form.default')}
        </label>

        <div className="space-y-2">
          {bands.map((band, index) => (
            <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_6rem_6rem_auto]">
              <input
                aria-label={t('band.label')}
                placeholder={t('band.label')}
                value={band.label}
                onChange={(e) => set(index, { label: e.target.value })}
                className={inputClass}
              />
              <input
                aria-label={t('band.from')}
                type="number"
                min={0}
                max={100}
                placeholder="0"
                value={band.minPercent}
                onChange={(e) => set(index, { minPercent: e.target.value })}
                className={inputClass}
              />
              <input
                aria-label={t('band.points')}
                type="number"
                min={0}
                step="0.01"
                placeholder="—"
                value={band.gradePoints}
                onChange={(e) => set(index, { gradePoints: e.target.value })}
                className={inputClass}
              />
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs text-fg">
                  <input
                    type="checkbox"
                    checked={band.isPass}
                    onChange={(e) => set(index, { isPass: e.target.checked })}
                  />
                  {t('band.pass')}
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setBands((current) => current.filter((_, i) => i !== index))}
                >
                  {tc('remove')}
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setBands((current) => [...current, BLANK])}
          >
            {t('form.addBand')}
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" loading={busy || refreshing} onClick={() => void save()}>
            {tc('save')}
          </Button>
          {scale ? (
            <Button type="button" variant="ghost" loading={busy || refreshing} onClick={() => void remove()}>
              {tc('delete')}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={onDone}>
            {tc('cancel')}
          </Button>
        </div>
      </div>
    </section>
  );
}
