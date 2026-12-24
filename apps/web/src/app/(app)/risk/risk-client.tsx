'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { InterventionKind, LearnerRisk } from '@akechi/contracts';
import { INTERVENTION_KINDS } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const INPUT = controlClass('sm');

/**
 * Learners who may be falling behind (E26).
 *
 * The design rule this screen exists to keep: **never show the number alone**. Every row carries
 * the factors that produced it, the measurement behind each factor, and how confident the platform
 * is that it knows anything at all. A teacher reading "68" learns nothing; a teacher reading
 * "hasn't opened a lesson in 30 days, attendance 40%, and we've only two signals to go on" can
 * decide whether it is true of this particular person.
 */
export function RiskClient({
  risks,
  lastComputedAt,
}: {
  risks: LearnerRisk[];
  lastComputedAt: string | null;
}) {
  const t = useTranslations('risk');
  const { refresh, refreshing } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [logging, setLogging] = useState<LearnerRisk | null>(null);
  const [busy, setBusy] = useState(false);

  async function log(id: string, values: { kind: InterventionKind; note: string }) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/insight/risk/${id}/interventions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('actionError'));
      setLogging(null);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('actionError'));
    } finally {
      setBusy(false);
    }
  }

  const concerning = risks.filter((row) => row.band !== 'LOW');

  return (
    <section aria-labelledby="risk-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6">
        <h1 id="risk-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        <p className="mt-2 text-xs text-fg-muted">
          {lastComputedAt
            ? t('lastRun', { at: new Date(lastComputedAt).toLocaleString('en-IN') })
            : t('neverRun')}
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {concerning.length === 0 ? (
        <EmptyState
          title={lastComputedAt ? t('empty.title') : t('empty.pendingTitle')}
          description={lastComputedAt ? t('empty.body') : t('empty.pendingBody')}
          action={{ label: t('empty.cta'), href: '/students' }}
        />
      ) : (
        <ul className="space-y-3">
          {concerning.map((row) => (
            <li key={row.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-fg">{row.learnerName}</p>
                  <p className="text-xs text-fg-muted">{row.courseTitle}</p>
                </div>
                <div className="text-end">
                  <p className="text-lg font-semibold text-fg">{t(`band.${row.band}` as 'band.HIGH')}</p>
                  {/* Confidence sits next to the band, never below the fold. "We hardly know
                      anything about this learner yet" is a different statement from "they are
                      fine", and a band shown without it invites the wrong one. */}
                  <p className="text-xs text-fg-muted">
                    {t(`confidence.${row.confidence}` as 'confidence.LOW')}
                  </p>
                </div>
              </div>

              <ul className="mt-3 space-y-1">
                {row.factors.map((factor) => (
                  <li key={factor.key} className="text-sm text-fg-muted">
                    ·{' '}
                    {t(`factor.${factor.key}` as 'factor.inactive', {
                      value: Math.abs(Math.round(factor.value)),
                    })}
                  </li>
                ))}
              </ul>

              {row.recommendation && (
                <p className="mt-3 rounded-md border border-border bg-surface-muted p-3 text-sm text-fg">
                  {t(`suggestion.${row.recommendation}` as 'suggestion.inactive')}
                </p>
              )}

              {row.interventions.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-fg-muted">
                  {row.interventions.map((entry) => (
                    <li key={entry.id}>
                      {t(`kind.${entry.kind}` as 'kind.CALLED')} · {entry.actedByName} ·{' '}
                      {new Date(entry.createdAt).toLocaleDateString('en-IN')} ·{' '}
                      {t('scoreThen', { score: entry.scoreAtTime })} — {entry.note}
                    </li>
                  ))}
                </ul>
              )}

              <Can permission="analytics.risk.intervene">
                <div className="mt-3">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || refreshing}
                    onClick={() => setLogging(logging?.id === row.id ? null : row)}
                  >
                    {logging?.id === row.id ? t('cancel') : t('log')}
                  </Button>
                </div>
              </Can>

              {logging?.id === row.id && (
                <form
                  className="mt-3 flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    void log(row.id, {
                      kind: text(form, 'kind') as InterventionKind,
                      note: text(form, 'note'),
                    });
                  }}
                >
                  <div className="min-w-40 space-y-1.5">
                    <label htmlFor={`kind-${row.id}`} className="block text-sm font-medium text-fg">
                      {t('form.kind')}
                    </label>
                    <select id={`kind-${row.id}`} name="kind" className={INPUT}>
                      {INTERVENTION_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {t(`kind.${kind}` as 'kind.CALLED')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-48 flex-1 space-y-1.5">
                    <label htmlFor={`note-${row.id}`} className="block text-sm font-medium text-fg">
                      {t('form.note')}
                    </label>
                    <input id={`note-${row.id}`} name="note" required maxLength={500} className={INPUT} />
                  </div>
                  <Button type="submit" disabled={busy || refreshing}>
                    {t('form.save')}
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-6 text-xs text-fg-muted">{t('honesty')}</p>
    </section>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
