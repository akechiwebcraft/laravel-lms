'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ChildDetail } from '@akechi/contracts';

/**
 * One child's courses and marks, as their guardian sees them.
 *
 * The marks are the child's own gradebook line, unchanged — which counts released results only.
 * A parent therefore cannot learn a result before the learner does, and there is no second
 * "release to parents" switch that could contradict the first one.
 *
 * A blank cell says *why* it is blank, exactly as the learner's own gradebook does. "Not marked
 * yet" and "0" are different facts, and a parent reading the second where the first is true is
 * how a marking backlog turns into a phone call about a failing child.
 */
export function ChildClient({ child }: { child: ChildDetail }) {
  const t = useTranslations('family');

  return (
    <section aria-labelledby="child-heading" className="mx-auto w-full max-w-3xl">
      <nav className="mb-4">
        <Link
          href="/family"
          className="rounded text-sm text-brand underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('backToChildren')}
        </Link>
      </nav>

      <header className="mb-6">
        <h1 id="child-heading" className="text-xl font-semibold text-fg">
          {child.name}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">
          {child.relationship ?? t('noRelationship')} · {child.email}
        </p>
      </header>

      <section aria-labelledby="child-courses-heading" className="mb-8">
        <h2 id="child-courses-heading" className="mb-3 text-sm font-semibold text-fg">
          {t('courses')}
        </h2>
        {child.courses.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('noCourses')}</p>
        ) : (
          <ul className="space-y-2">
            {child.courses.map((course) => (
              <li key={course.courseId} className="rounded-lg border border-border bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-fg">{course.title}</p>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
                    {t(`status.${course.status}`)}
                  </span>
                </div>
                <p className="mt-2 text-sm text-fg-muted">
                  {t('lessonsDone', { done: course.completedLessons, total: course.totalLessons })} ·{' '}
                  {course.percent}%
                </p>
                {/* A bar rather than a number alone, but the number carries the meaning — the bar
                    is aria-hidden so a screen reader hears the sentence once, not twice. */}
                <div aria-hidden className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${course.percent}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="child-attendance-heading" className="mb-8">
        <h2 id="child-attendance-heading" className="mb-3 text-sm font-semibold text-fg">
          {t('attendance.title')}
        </h2>
        {child.attendance.present +
          child.attendance.late +
          child.attendance.absent +
          child.attendance.excused +
          child.attendance.unmarked ===
        0 ? (
          <p className="text-sm text-fg-muted">{t('attendance.none')}</p>
        ) : (
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="text-sm text-fg">
              {child.attendance.percent === null
                ? t('attendance.nothingMarked')
                : t('attendance.percent', { value: child.attendance.percent })}
            </p>
            <p className="mt-1 text-sm text-fg-muted">
              {t('attendance.counts', {
                present: child.attendance.present,
                late: child.attendance.late,
                absent: child.attendance.absent,
                excused: child.attendance.excused,
              })}
            </p>
            {/* Said out loud rather than folded into the percentage. A register nobody took is
                not an absence, and a parent has a right to know the difference. */}
            {child.attendance.unmarked > 0 ? (
              <p className="mt-1 text-sm text-fg-muted">
                {t('attendance.unmarked', { count: child.attendance.unmarked })}
              </p>
            ) : null}

            {child.attendance.recent.length > 0 ? (
              <ul className="mt-3 divide-y divide-border border-t border-border">
                {child.attendance.recent.map((entry) => (
                  <li key={entry.sessionId} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <span className="text-fg">
                      {entry.title}
                      <span className="block text-xs text-fg-muted">
                        {entry.courseTitle} · {new Date(entry.startsAt).toLocaleString()}
                      </span>
                    </span>
                    <span className="text-fg-muted">
                      {entry.status === null
                        ? t('attendance.status.UNMARKED')
                        : t(`attendance.status.${entry.status}`)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </section>

      <section aria-labelledby="child-grades-heading">
        <h2 id="child-grades-heading" className="mb-3 text-sm font-semibold text-fg">
          {t('marks')}
        </h2>
        {child.grades.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('noMarks')}</p>
        ) : (
          <div className="space-y-4">
            {child.grades.map((course) => (
              <div key={course.courseId} className="rounded-lg border border-border bg-surface p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-fg">{course.courseTitle}</p>
                  <p className="text-sm text-fg-muted">
                    {course.percent === null
                      ? t('nothingMarked')
                      : t('outOf', { total: course.total, outOf: course.outOf, percent: course.percent })}
                  </p>
                </div>
                <ul className="mt-3 space-y-1">
                  {course.items.map((item, index) => {
                    const cell = course.cells[index];
                    return (
                      <li
                        key={`${item.kind}-${item.id}`}
                        className="flex flex-wrap justify-between gap-2 text-sm"
                      >
                        <span className="text-fg">{item.title}</span>
                        <span className="text-fg-muted">
                          {cell?.finalMarks === null || cell === undefined
                            ? (cell?.pending ?? t('notMarked'))
                            : `${cell.finalMarks} / ${item.maxMarks}`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
