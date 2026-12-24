import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { money, format as formatMoney } from '@akechi/contracts';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { Icon } from '../../../../components/ui/icon';
import { JoinCourse } from './join-course';

/**
 * A catalog course's page: what the course is, what it covers, and — if it is open — the one
 * button that joins it (E8.8).
 *
 * The syllabus shows titles, kinds and durations. It deliberately stops there: what a course
 * *contains* is fair to show someone deciding, what it *says* is what enrolment buys, and the
 * API would refuse to send the content anyway (the player's enrolment gate).
 */
export default async function CatalogCoursePage({ params }: { params: Promise<{ courseId: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('catalog');
  const { courseId } = await params;

  let course;
  try {
    course = await apiClient.catalogCourse(session.accessToken, courseId);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  return (
    <article aria-labelledby="catalog-course-heading" className="mx-auto w-full max-w-3xl">
      <Link
        href="/courses"
        className="mb-4 inline-flex items-center gap-1 rounded text-sm text-fg-muted hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon name="ChevronDown" size={14} className="rotate-90" aria-hidden />
        {t('backToCatalog')}
      </Link>

      <header className="rounded-lg border border-border bg-surface p-5">
        <h1 id="catalog-course-heading" className="text-xl font-semibold text-fg">
          {course.title}
        </h1>
        {course.summary ? <p className="mt-1 text-sm text-fg-muted">{course.summary}</p> : null}

        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded bg-surface-muted px-1.5 py-0.5 text-fg">{t(`level.${course.level}`)}</span>
          {course.categoryName ? <span className="text-fg-muted">{course.categoryName}</span> : null}
          <span className="text-fg-muted">{t('lessonCount', { count: course.lessonCount })}</span>
          {course.durationMinutes ? (
            <span className="text-fg-muted">{t('duration', { minutes: course.durationMinutes })}</span>
          ) : null}
          <span className="tabular-nums text-fg">
            {course.priceMinor === 0 ? t('free') : formatMoney(money(course.priceMinor, course.currency))}
          </span>
        </p>

        <div className="mt-4">
          {course.enrolled ? (
            <Link
              href={`/learn/courses/${course.id}` as Route}
              /* `text-brand-fg` here emitted no CSS — "brand" has no `fg` key — so this label
                 inherited --text-primary and rendered near-black on the purple fill at 3.2:1,
                 under the 4.5:1 bar. --text-inverse is what every other primary control uses. */
              className="inline-flex h-10 items-center rounded-md bg-brand px-4 text-sm font-medium text-fg-inverse hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {t('continue')}
            </Link>
          ) : course.selfEnrolment ? (
            <JoinCourse courseId={course.id} />
          ) : (
            // Honest, and actionable: the course exists, it is simply not self-service. The
            // invite-code box on /learn is where the learner goes next.
            <p className="text-sm text-fg-muted">{t('closed')}</p>
          )}
        </div>
      </header>

      {course.description ? (
        <section
          aria-labelledby="catalog-about"
          className="mt-4 rounded-lg border border-border bg-surface p-5"
        >
          <h2 id="catalog-about" className="text-sm font-semibold text-fg">
            {t('about')}
          </h2>
          <p className="mt-2 whitespace-pre-line text-sm text-fg-muted">{course.description}</p>
        </section>
      ) : null}

      <section
        aria-labelledby="catalog-syllabus"
        className="mt-4 rounded-lg border border-border bg-surface p-5"
      >
        <h2 id="catalog-syllabus" className="text-sm font-semibold text-fg">
          {t('syllabus')}
        </h2>
        {course.modules.length === 0 ? (
          <p className="mt-2 text-sm text-fg-muted">{t('noOutline')}</p>
        ) : (
          <ol className="mt-3 space-y-4">
            {course.modules.map((m) => (
              <li key={m.id}>
                <h3 className="text-sm font-medium text-fg">{m.title}</h3>
                <ol className="mt-1 space-y-2 border-s border-border ps-3">
                  {m.units.map((u) => (
                    <li key={u.id}>
                      <h4 className="text-sm text-fg">{u.title}</h4>
                      <ul className="mt-1 space-y-1">
                        {u.lessons.map((l) => (
                          <li key={l.id} className="flex items-center gap-2 text-sm text-fg-muted">
                            <Icon name="BookOpen" size={14} className="shrink-0" aria-hidden />
                            <span>{l.title}</span>
                            {l.isPreview ? (
                              <span className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">
                                {t('preview')}
                              </span>
                            ) : null}
                            {l.durationMinutes ? (
                              <span className="ms-auto shrink-0 text-xs tabular-nums">
                                {t('minutes', { minutes: l.durationMinutes })}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        )}
      </section>
    </article>
  );
}
