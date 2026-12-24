'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useFormatter, useTranslations } from 'next-intl';
import type { AttemptIntegrity, AttemptRegister, AttemptReview } from '@akechi/contracts';
import { EmptyState } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';

/**
 * The register: every sitting of a paper, by name, and one of them opened.
 *
 * Nothing here writes. It exists to answer questions about a sitting that has already happened —
 * who sat it, whether the clock submitted it for them, what they put — which the marking queue
 * cannot answer because it is anonymised and drops anything already marked.
 *
 * "Not released" is shown on a row that has a score, and that is intentional: staff can see a
 * mark before the learner can, and the badge says which side of that line the row is on rather
 * than leaving a teacher to assume the learner has already seen it.
 */
export function RegisterClient({
  register,
  open,
  integrity,
}: {
  register: AttemptRegister;
  open: AttemptReview | null;
  /** What the candidate's browser reported during this sitting (E28). Null without the key. */
  integrity: AttemptIntegrity | null;
}) {
  const t = useTranslations('register');
  const format = useFormatter();

  return (
    <section aria-labelledby="register-heading" className="mx-auto w-full max-w-3xl">
      <Link
        href={`/assessments/${register.assessmentId}` as Route}
        className="mb-4 inline-flex items-center gap-1 rounded text-sm text-fg-muted hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon name="ChevronDown" size={14} className="rotate-90" aria-hidden />
        {t('backToPaper')}
      </Link>

      <header className="mb-6">
        <h1 id="register-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{register.assessmentTitle}</p>
      </header>

      {register.items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('backToPaper'), href: `/assessments/${register.assessmentId}` }}
        />
      ) : (
        <ul className="space-y-2">
          {register.items.map((item) => (
            <li key={item.attemptId} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-fg">{item.learnerName}</p>
                  <p className="mt-1 text-sm text-fg-muted">
                    {t('attemptNo', { no: item.attemptNo })} ·{' '}
                    {item.submittedAt
                      ? format.dateTime(new Date(item.submittedAt), {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : t('inProgress')}
                    {item.autoSubmitted ? ` · ${t('autoSubmitted')}` : ''}
                  </p>
                </div>
                <div className="shrink-0 text-end">
                  <p className="text-sm font-semibold text-fg">
                    {item.score === null
                      ? t('unmarked')
                      : t('score', { score: item.score, total: item.totalMarks })}
                  </p>
                  <p className="mt-1 text-xs text-fg-muted">
                    {item.released ? t('released') : t('notReleased')}
                  </p>
                  <Link
                    href={`/assessments/${register.assessmentId}/attempts?attempt=${item.attemptId}` as Route}
                    className="mt-1 inline-block rounded text-sm text-brand underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    {t('openAttempt')}
                  </Link>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {open ? (
        <section
          aria-labelledby="open-attempt-heading"
          className="mt-8 rounded-lg border border-border bg-surface p-4"
        >
          <h2 id="open-attempt-heading" className="text-sm font-semibold text-fg">
            {t('answersOf', { name: open.learnerName })}
          </h2>

          {integrity && integrity.total > 0 && (
            <div className="mt-3 rounded-md border border-border bg-surface-muted p-3">
              <p className="text-sm font-medium text-fg">{t('integrity.title')}</p>
              <ul className="mt-1 space-y-0.5 text-sm text-fg-muted">
                {Object.entries(integrity.counts).map(([kind, count]) => (
                  <li key={kind}>{t(`integrity.${kind}` as 'integrity.BLURRED', { count: count ?? 0 })}</li>
                ))}
                {integrity.awaySeconds > 0 && (
                  <li>{t('integrity.away', { seconds: integrity.awaySeconds })}</li>
                )}
              </ul>
              {/* The caveat is on the screen, not only in a comment: this is what one browser
                  reported, and a dropped connection looks exactly like a switched tab. */}
              <p className="mt-2 text-xs text-fg-muted">{t('integrity.caveat')}</p>
            </div>
          )}

          <ul className="mt-3 space-y-3">
            {open.questions.map((question) => (
              <li key={question.id} className="border-t border-border pt-3 first:border-0 first:pt-0">
                <p className="text-sm text-fg">
                  {question.position}. {question.stem}
                </p>
                <p className="mt-1 text-sm text-fg-muted">
                  {question.answered ? t('answered') : t('notAnswered')} ·{' '}
                  {question.awarded === null
                    ? t('unmarked')
                    : t('score', { score: question.awarded, total: question.marks })}
                </p>
                {question.feedback ? (
                  <p className="mt-1 text-sm text-fg-muted">{t('feedback', { text: question.feedback })}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
