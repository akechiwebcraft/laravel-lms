'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { MockInterview } from '@akechi/contracts';
import { MOCK_ANSWER_MAX } from '@akechi/contracts';
import { Button, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const INPUT =
  'w-full rounded-md border border-border bg-surface px-2 py-2 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand';

/**
 * Interview practice (E26).
 *
 * The guidance is shown *before* the answer box, on purpose: this is a rehearsal, and hiding what
 * a good answer covers would make it an exam. Nobody else can read any of this — there is no
 * permission anywhere in the catalog that would let them.
 */
export function PracticeClient({
  interviews,
  available,
}: {
  interviews: MockInterview[];
  available: boolean;
}) {
  const t = useTranslations('practice');
  const { refresh, refreshing } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(interviews[0]?.id ?? null);
  const [starting, setStarting] = useState(false);

  async function send(path: string, body: unknown, fallback = t('actionError')) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/insight/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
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

  return (
    <section aria-labelledby="practice-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="practice-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        {available && (
          <Button type="button" onClick={() => setStarting((value) => !value)}>
            {starting ? t('cancel') : t('start')}
          </Button>
        )}
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {!available && (
        <p className="mb-6 rounded-lg border border-border bg-surface-muted p-4 text-sm text-fg-muted">
          {t('unavailable')}
        </p>
      )}

      {starting && (
        <form
          className="mb-6 space-y-3 rounded-lg border border-border bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void send('practice/interviews', {
              role: text(form, 'role'),
              focus: text(form, 'focus') || null,
            }).then((ok) => {
              if (ok) setStarting(false);
            });
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="practice-role" className="block text-sm font-medium text-fg">
              {t('form.role')}
            </label>
            <input id="practice-role" name="role" required maxLength={120} className={INPUT} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="practice-focus" className="block text-sm font-medium text-fg">
              {t('form.focus')}
            </label>
            <input id="practice-focus" name="focus" maxLength={200} className={INPUT} />
          </div>
          <Button type="submit" disabled={busy || refreshing}>
            {busy ? t('form.working') : t('form.submit')}
          </Button>
        </form>
      )}

      {interviews.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={available ? t('empty.body') : t('empty.unavailable')}
          action={
            available
              ? { label: t('start'), onClick: () => setStarting(true) }
              : { label: t('empty.cta'), href: '/learn' }
          }
        />
      ) : (
        <ul className="space-y-3">
          {interviews.map((interview) => (
            <li key={interview.id} className="rounded-lg border border-border bg-surface p-4">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 text-start"
                aria-expanded={open === interview.id}
                onClick={() => setOpen(open === interview.id ? null : interview.id)}
              >
                <span>
                  <span className="block font-medium text-fg">{interview.role}</span>
                  <span className="block text-xs text-fg-muted">
                    {t(`status.${interview.status}` as 'status.DRAFTED')} ·{' '}
                    {new Date(interview.createdAt).toLocaleDateString('en-IN')}
                  </span>
                </span>
                <span aria-hidden className="text-fg-muted">
                  {open === interview.id ? '−' : '+'}
                </span>
              </button>

              {open === interview.id && (
                <div className="mt-4">
                  {interview.feedback ? (
                    <Feedback interview={interview} />
                  ) : (
                    <form
                      className="space-y-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        const answers = interview.questions.map((_, index) => ({
                          index,
                          answer: text(form, `answer-${index}`),
                        }));
                        void send(`practice/interviews/${interview.id}/answers`, { answers });
                      }}
                    >
                      {interview.questions.map((question, index) => (
                        <div key={index} className="space-y-1.5">
                          <label
                            htmlFor={`${interview.id}-answer-${index}`}
                            className="block text-sm font-medium text-fg"
                          >
                            {index + 1}. {question.question}
                          </label>
                          <p className="text-xs text-fg-muted">{question.guidance}</p>
                          <textarea
                            id={`${interview.id}-answer-${index}`}
                            name={`answer-${index}`}
                            rows={4}
                            maxLength={MOCK_ANSWER_MAX}
                            className={INPUT}
                          />
                        </div>
                      ))}
                      <Button type="submit" disabled={busy || refreshing}>
                        {busy ? t('form.reviewing') : t('form.review')}
                      </Button>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-6 text-xs text-fg-muted">{t('privacy')}</p>
    </section>
  );
}

function Feedback({ interview }: { interview: MockInterview }) {
  const t = useTranslations('practice');
  const feedback = interview.feedback;
  if (!feedback) return null;

  const answers = new Map(interview.answers.map((answer) => [answer.index, answer.answer]));

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg">{feedback.overall}</p>

      {feedback.strengths.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-fg">{t('feedback.strengths')}</h3>
          <ul className="mt-1 list-disc space-y-1 ps-5 text-sm text-fg-muted">
            {feedback.strengths.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {feedback.improvements.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-fg">{t('feedback.improvements')}</h3>
          <ul className="mt-1 list-disc space-y-1 ps-5 text-sm text-fg-muted">
            {feedback.improvements.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      <ul className="space-y-3">
        {interview.questions.map((question, index) => {
          const perQuestion = feedback.perQuestion.find((entry) => entry.index === index);
          return (
            <li key={index} className="rounded-md border border-border p-3">
              <p className="text-sm font-medium text-fg">
                {index + 1}. {question.question}
              </p>
              <p className="mt-1 text-sm text-fg-muted">{answers.get(index) || t('feedback.noAnswer')}</p>
              {perQuestion && (
                <p className="mt-2 text-sm text-fg">
                  {t('feedback.rating', { rating: perQuestion.rating })} — {perQuestion.comment}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {interview.model && (
        <p className="text-xs text-fg-muted">{t('feedback.provenance', { model: interview.model })}</p>
      )}
    </div>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
