'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import type { ItemAnalysis, ItemAnalysisReport, RegradeResult } from '@akechi/contracts';
import { BarChart, Button, Can, controlClass, EmptyState, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * Item analytics (FR-ASM-11), and the regrade that acts on what they show (FR-ASM-14).
 *
 * The two belong on one screen because the second is what you do about the first: an item flagged
 * NEGATIVE_DISCRIMINATION beside a distractor more popular than the key is what a mis-keyed
 * question looks like, and the button to put it right is in the same card.
 *
 * Numbers are shown with their names spelled out. "Difficulty 0.12" means nothing to most people,
 * and "difficulty index — higher is easier" is a caption, not a tooltip nobody opens.
 */
export function ItemAnalysisClient({ report }: { report: ItemAnalysisReport }) {
  const t = useTranslations('itemAnalysis');

  return (
    <section aria-labelledby="analysis-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <Link
          href={`/assessments/${report.assessmentId}` as Route}
          className="text-sm text-fg-muted hover:text-brand"
        >
          ← {report.assessmentTitle}
        </Link>
        <h1 id="analysis-heading" className="mt-1 text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle', { attempts: report.attemptsCounted })}</p>
        {report.attemptsCounted < report.discriminationMinimum ? (
          <p className="mt-2 rounded-md border border-border bg-surface-muted px-3 py-2 text-xs text-fg-muted">
            {t('tooFewForDiscrimination', { minimum: report.discriminationMinimum })}
          </p>
        ) : null}
      </header>

      {report.items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.action'), href: `/assessments/${report.assessmentId}` }}
        />
      ) : (
        <ul className="space-y-3">
          {report.items.map((item) => (
            <ItemCard key={item.questionId} assessmentId={report.assessmentId} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ItemCard({ assessmentId, item }: { assessmentId: string; item: ItemAnalysis }) {
  const t = useTranslations('itemAnalysis');

  return (
    <li className="rounded-lg border border-border bg-surface p-4">
      <p className="text-xs text-fg-muted">
        {item.sectionTitle} · {item.type} · {t('marks', { marks: item.marks })}
      </p>
      <h2 className="mt-1 text-sm font-medium text-fg">{item.stem}</h2>

      <dl className="mt-3 grid gap-3 sm:grid-cols-4">
        <Stat label={t('stat.responses')} value={String(item.responses)} hint={t('stat.responsesHint')} />
        <Stat
          label={t('stat.difficulty')}
          value={item.difficultyIndex === null ? '—' : item.difficultyIndex.toFixed(2)}
          hint={t('stat.difficultyHint')}
        />
        <Stat
          label={t('stat.discrimination')}
          value={item.discriminationIndex === null ? '—' : item.discriminationIndex.toFixed(2)}
          hint={t('stat.discriminationHint')}
        />
        <Stat label={t('stat.average')} value={String(item.averageMarks)} hint={t('stat.averageHint')} />
      </dl>

      {item.flags.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {item.flags.map((flag) => (
            <li
              key={flag}
              className="rounded-full border border-border px-2.5 py-1 text-caption text-fg"
              // A text label, not a colour: these are read, not scanned, and the flat status
              // tokens do not meet AA at this size as text.
            >
              {t(`flag.${flag}`)}
            </li>
          ))}
        </ul>
      ) : null}

      {/*
        The distractor spread as a chart rather than the two-column table it was.

        This is the one place in the product where a picture genuinely beats the numbers: the
        thing a teacher is looking for here is "is a wrong option more popular than the key",
        which is a single glance at bar heights and a paragraph of arithmetic in a table. The
        key keeps its text marker — the chart is a second channel, not a replacement for saying
        which option was correct (WCAG 1.4.1) — and `<BarChart>` carries the same table behind
        its own "View as table" toggle, so nothing that was readable before has been taken away.
      */}
      {item.options.length > 0 ? (
        <BarChart
          className="mt-3 border-0 p-0"
          title={t('distractors')}
          data={item.options.map((option) => ({
            label: option.isCorrect ? `${option.text} ${t('isKey')}` : option.text,
            value: option.chosen,
          }))}
          format={(value) => String(Math.round(value))}
          labels={{ category: t('option'), value: t('chosen') }}
        />
      ) : null}

      <Can permission="assess.result.regrade">
        <RegradePanel assessmentId={assessmentId} questionId={item.questionId} />
      </Can>
    </li>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div>
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="text-base font-semibold text-fg">{value}</dd>
      <p className="text-caption text-fg-muted">{hint}</p>
    </div>
  );
}

/**
 * Re-mark this item across every sitting (FR-ASM-14).
 *
 * Deliberately awkward: a mode has to be chosen, a reason typed, and the confirmation names how
 * many people have already been told a different score. Nothing here should be one click away.
 */
function RegradePanel({ assessmentId, questionId }: { assessmentId: string; questionId: string }) {
  const t = useTranslations('itemAnalysis');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { refresh, refreshing } = useRefresh();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'RESYNC_KEY' | 'AWARD_FULL'>('RESYNC_KEY');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RegradeResult | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    // A regrade rewrites marks already published to learners, so the confirm names the mode
    // chosen — the two do very different things and the browser dialog could not say which.
    const ok = await confirm({
      title: t('regrade.title'),
      description: t(mode === 'AWARD_FULL' ? 'regrade.confirmAward' : 'regrade.confirmResync'),
      confirmLabel: t('regrade.action'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assess/assessments/${assessmentId}/questions/${questionId}/regrade`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode, reason }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data: RegradeResult };
      setResult(body.data);
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('regrade.failed'));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mt-3 border-t border-border pt-3">
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
          <Icon name="ClipboardCheck" size={16} />
          {t('regrade.action')}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void run(e)} className="mt-3 space-y-3 border-t border-border pt-3">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t('regrade.mode')}</legend>
        {(['RESYNC_KEY', 'AWARD_FULL'] as const).map((option) => (
          <label key={option} className="flex items-start gap-2 text-sm text-fg">
            <input
              type="radio"
              name={`regrade-mode-${questionId}`}
              checked={mode === option}
              onChange={() => setMode(option)}
              className="mt-0.5 h-4 w-4 border-border text-brand focus:ring-brand"
            />
            <span>
              {t(`regrade.modes.${option}`)}
              <span className="block text-caption text-fg-muted">{t(`regrade.modeHints.${option}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor={`regrade-reason-${questionId}`} className="block text-sm font-medium text-fg">
          {t('regrade.reason')}
        </label>
        <input
          id={`regrade-reason-${questionId}`}
          value={reason}
          required
          minLength={3}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          className={controlClass('md', 'w-full')}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy || refreshing}>
          {t('regrade.action')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t('regrade.cancel')}
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {result ? (
        <p role="status" className="text-sm text-fg">
          {t('regrade.done', {
            touched: result.attemptsTouched,
            changed: result.marksChanged,
            released: result.releasedAffected,
          })}
          {result.skippedMismatched > 0
            ? ` ${t('regrade.skipped', { count: result.skippedMismatched })}`
            : ''}
        </p>
      ) : null}
    </form>
  );
}
