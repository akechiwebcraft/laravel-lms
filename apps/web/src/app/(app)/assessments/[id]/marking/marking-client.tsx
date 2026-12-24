'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import type { AttemptResultDetail, EvaluationQueue } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * The marking surface: the queue on the left, the open paper below it.
 *
 * A marker awards between zero and what the question is worth — the API refuses anything else,
 * and the input says the same range, so the bound is stated before it is enforced. Releasing is a
 * separate act with its own permission, and it reports what it could not release rather than
 * quietly handing out a half-marked paper.
 */
export function MarkingClient({ queue, open }: { queue: EvaluationQueue; open: AttemptResultDetail | null }) {
  const t = useTranslations('marking');
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function release() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assess/assessments/${queue.assessmentId}/release-results`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data: { released: number; pending: number } };
      setNotice(t('released', { released: body.data.released, pending: body.data.pending }));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('releaseFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="marking-heading" className="mx-auto w-full max-w-3xl">
      <Link
        href={`/assessments/${queue.assessmentId}` as Route}
        className="mb-4 inline-flex items-center gap-1 rounded text-sm text-fg-muted hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon name="ChevronDown" size={14} className="rotate-90" aria-hidden />
        {t('backToPaper')}
      </Link>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="marking-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{queue.assessmentTitle}</p>
        </div>
        <Can permission="assess.result.release">
          <Button variant="secondary" loading={busy || refreshing} onClick={() => void release()}>
            {t('release')}
          </Button>
        </Can>
      </header>

      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mb-4 rounded-md border border-border bg-surface p-3 text-sm text-fg-muted">{notice}</p>
      ) : null}

      {queue.items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('release'), onClick: () => void release() }}
        />
      ) : (
        <ul className="mb-6 space-y-2">
          {queue.items.map((item) => (
            <li
              key={item.attemptId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div>
                <p className="text-sm font-medium text-fg">{item.candidateRef}</p>
                <p className="mt-1 text-xs text-fg-muted">
                  {t('attemptNo', { no: item.attemptNo })} · {t('pending', { count: item.pendingQuestions })}
                </p>
              </div>
              <Link
                href={`/assessments/${queue.assessmentId}/marking?attempt=${item.attemptId}` as Route}
                className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium text-fg hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {t('mark')}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {open ? <MarkPaper attempt={open} /> : null}
    </section>
  );
}

function MarkPaper({ attempt }: { attempt: AttemptResultDetail }) {
  const t = useTranslations('marking');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const pending = attempt.questions.filter((question) => question.awarded === null);
  const [marks, setMarks] = useState<Record<string, { awarded: string; feedback: string }>>(() =>
    Object.fromEntries(pending.map((question) => [question.id, { awarded: '', feedback: '' }])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const entries = Object.entries(marks).filter(([, value]) => value.awarded !== '');
    if (entries.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assess/attempts/${attempt.attemptId}/evaluate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          marks: entries.map(([questionId, value]) => ({
            questionId,
            awarded: Number(value.awarded),
            feedback: value.feedback || null,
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

  const inputClass = controlClass('md');

  return (
    <article aria-labelledby="mark-paper-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="mark-paper-heading" className="text-sm font-semibold text-fg">
        {t('markingAttempt', { no: attempt.attemptNo })}
      </h2>
      <p className="mt-1 text-xs text-fg-muted">
        {t('soFar', { score: attempt.score ?? 0, total: attempt.totalMarks })}
      </p>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {pending.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t('nothingPending')}</p>
      ) : (
        <form onSubmit={(e) => void save(e)} className="mt-4 space-y-5">
          {pending.map((question) => (
            <div key={question.id} className="rounded-md border border-border p-3">
              <p className="text-xs text-fg-muted">
                {question.sectionTitle} · {t('worth', { marks: question.marks })}
              </p>
              <p className="mt-1 text-sm font-medium text-fg">{question.stem}</p>
              {!question.answered ? <p className="mt-2 text-sm text-fg-muted">{t('noAnswer')}</p> : null}

              <div className="mt-3 grid gap-3 sm:grid-cols-[8rem_1fr]">
                <div className="space-y-1.5">
                  <label htmlFor={`mark-${question.id}`} className="block text-sm font-medium text-fg">
                    {t('awarded')}
                  </label>
                  <input
                    id={`mark-${question.id}`}
                    type="number"
                    min={0}
                    max={question.marks}
                    step="0.25"
                    inputMode="decimal"
                    value={marks[question.id]?.awarded ?? ''}
                    onChange={(e) =>
                      setMarks((prev) => ({
                        ...prev,
                        [question.id]: {
                          awarded: e.target.value,
                          feedback: prev[question.id]?.feedback ?? '',
                        },
                      }))
                    }
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor={`feedback-${question.id}`} className="block text-sm font-medium text-fg">
                    {t('feedback')}
                  </label>
                  <input
                    id={`feedback-${question.id}`}
                    value={marks[question.id]?.feedback ?? ''}
                    onChange={(e) =>
                      setMarks((prev) => ({
                        ...prev,
                        [question.id]: {
                          awarded: prev[question.id]?.awarded ?? '',
                          feedback: e.target.value,
                        },
                      }))
                    }
                    className={inputClass}
                  />
                </div>
              </div>
            </div>
          ))}

          <div className="flex justify-end">
            <Button type="submit" loading={busy || refreshing}>
              {t('saveMarks')}
            </Button>
          </div>
        </form>
      )}
    </article>
  );
}
