import Link from 'next/link';
import type { Route } from 'next';
import { getTranslations } from 'next-intl/server';
import { EmptyState, ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';

/**
 * What to study next (E26).
 *
 * A server component with no client half, because nothing on it is interactive: it is a reading
 * of the learner's own record, and every link goes to a lesson that already exists.
 *
 * Two things it deliberately does not show. It does not show a risk score — being told a system
 * expects you to drop out is the kind of feedback that produces the outcome it predicts. And it
 * does not claim a weak topic maps to a particular lesson: questions carry tags and lessons do
 * not, so the honest answer is "this is where you are weak", not a guess at where to fix it.
 */
export default async function LearningPathPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('learningPath');

  let path;
  try {
    path = await apiClient.myLearningPath(session.accessToken);
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  const nothing =
    !path.next && path.skipped.length === 0 && path.weakTopics.length === 0 && path.strongTopics.length === 0;

  return (
    <section aria-labelledby="path-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="path-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {nothing ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.cta'), href: '/learn' }}
        />
      ) : (
        <>
          {path.next ? (
            <div className="mb-6 rounded-lg border border-border bg-surface p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">
                {t('next.title')}
              </h2>
              <p className="mt-2 text-lg font-medium text-fg">{path.next.title}</p>
              <p className="text-sm text-fg-muted">
                {path.next.courseTitle} · {path.next.unitTitle}
              </p>
              <Link
                href={`/learn/${path.next.courseId}` as Route}
                /* See the note on the catalog course page: `text-brand-fg` resolved to nothing,
                   leaving near-black text on the purple fill at 3.2:1. */
                className="mt-3 inline-flex h-9 items-center rounded-md bg-brand px-3 text-sm font-medium text-fg-inverse"
              >
                {t('next.open')}
              </Link>
            </div>
          ) : (
            <p className="mb-6 rounded-lg border border-border bg-surface-muted p-4 text-sm text-fg">
              {t('next.finished')}
            </p>
          )}

          {path.skipped.length > 0 && (
            <>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-fg-muted">
                {t('skipped.title')}
              </h2>
              <p className="mb-2 text-sm text-fg-muted">{t('skipped.body')}</p>
              <ul className="mb-6 space-y-2">
                {path.skipped.map((lesson) => (
                  <li key={lesson.lessonId} className="rounded-lg border border-border bg-surface p-3">
                    <Link
                      href={`/learn/${lesson.courseId}` as Route}
                      className="font-medium text-fg hover:underline"
                    >
                      {lesson.title}
                    </Link>
                    <p className="text-xs text-fg-muted">
                      {lesson.courseTitle} · {lesson.unitTitle}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}

          {path.weakTopics.length > 0 && (
            <>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-fg-muted">
                {t('weak.title')}
              </h2>
              <ul className="mb-6 space-y-2">
                {path.weakTopics.map((topic) => (
                  <li
                    key={topic.topic}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
                  >
                    <span className="font-medium text-fg">{topic.topic}</span>
                    <span className="text-sm text-fg-muted">
                      {t('weak.detail', { accuracy: topic.accuracy, answered: topic.answered })}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {path.strongTopics.length > 0 && (
            <>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-fg-muted">
                {t('strong.title')}
              </h2>
              <ul className="space-y-2">
                {path.strongTopics.map((topic) => (
                  <li
                    key={topic.topic}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
                  >
                    <span className="font-medium text-fg">{topic.topic}</span>
                    <span className="text-sm text-fg-muted">
                      {t('weak.detail', { accuracy: topic.accuracy, answered: topic.answered })}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="mt-6 text-xs text-fg-muted">{t('evidenceNote')}</p>
        </>
      )}
    </section>
  );
}
