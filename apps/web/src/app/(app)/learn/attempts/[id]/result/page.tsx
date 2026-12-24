import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../../lib/server/api-client';

/**
 * A learner's own result for one attempt (E13.4).
 *
 * Entirely server-rendered: there is nothing to interact with, and the marks are the API's answer
 * rather than anything computed here. A result that has not been released is a **403 with a
 * sentence** rather than an empty page — "not yet" is information, and hiding the difference
 * between "unreleased" and "unmarked" would leave a candidate refreshing forever.
 */
export default async function AttemptResultPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('result');
  const { id } = await params;

  let result;
  try {
    result = await apiClient.ownAttemptResult(session.accessToken, id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('notReleased.title')} description={t('notReleased.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  return (
    <section aria-labelledby="result-heading" className="mx-auto w-full max-w-3xl">
      <Link
        href="/learn/assessments"
        className="mb-4 inline-flex items-center gap-1 rounded text-sm text-fg-muted hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {t('back')}
      </Link>

      <header className="mb-6">
        <h1 id="result-heading" className="text-xl font-semibold text-fg">
          {result.assessmentTitle}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('attemptNo', { no: result.attemptNo })}</p>
      </header>

      <div className="mb-6 rounded-lg border border-border bg-surface p-4">
        <p className="text-3xl font-semibold text-fg">
          {result.score ?? 0}
          <span className="text-base font-normal text-fg-muted"> / {result.totalMarks}</span>
        </p>
        {result.percent !== null ? (
          <p className="mt-1 text-sm text-fg-muted">{t('percent', { percent: result.percent })}</p>
        ) : null}
        {result.passed !== null ? (
          <p className={`mt-2 text-sm font-medium ${result.passed ? 'text-success' : 'text-danger'}`}>
            {result.passed
              ? t('passed', { passPercent: result.passPercent ?? 0 })
              : t('failed', { passPercent: result.passPercent ?? 0 })}
          </p>
        ) : null}
      </div>

      <h2 className="mb-3 text-sm font-semibold text-fg">{t('breakdown')}</h2>
      <ol className="space-y-2">
        {result.questions.map((question, index) => (
          <li key={question.id} className="rounded-md border border-border bg-surface p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-fg-muted">
                  {index + 1}. {question.sectionTitle}
                </p>
                <p className="mt-1 text-sm text-fg">{question.stem}</p>
                {question.feedback ? (
                  <p className="mt-2 text-sm text-fg-muted">
                    {t('feedback', { feedback: question.feedback })}
                  </p>
                ) : null}
                {!question.answered ? <p className="mt-2 text-xs text-fg-muted">{t('unanswered')}</p> : null}
              </div>
              <p className="shrink-0 text-sm font-medium text-fg">
                {question.awarded ?? 0} / {question.marks}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
