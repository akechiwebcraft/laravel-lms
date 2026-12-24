'use client';

import { useTranslations } from 'next-intl';
import type { MyGradesList } from '@akechi/contracts';
import { EmptyState } from '@akechi/ui';

/**
 * A learner's own grades, one card per course. Blank entries carry the reason rather than a dash,
 * and the total is over what has been marked — the same arithmetic the staff grid uses, from the
 * same shared function, so the two can never disagree.
 */
export function MyGradesClient({ grades }: { grades: MyGradesList }) {
  const t = useTranslations('gradebook');

  if (grades.courses.length === 0) {
    return (
      <EmptyState
        title={t('mine.empty.title')}
        description={t('mine.empty.body')}
        action={{ label: t('mine.empty.action'), href: '/learn' }}
      />
    );
  }

  return (
    <section aria-labelledby="my-grades-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="my-grades-heading" className="text-xl font-semibold text-fg">
          {t('mine.title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('mine.subtitle')}</p>
        {/* Shown only when at least one course reports grade points — a GPA of "—" tells a learner
            nothing, and a GPA drawn from one of four courses would tell them something false. */}
        {grades.gradePointAverage !== null ? (
          <p className="mt-2 text-sm font-medium text-fg">
            {t('mine.gpa', { gpa: grades.gradePointAverage })}
          </p>
        ) : null}
      </header>

      <ul className="space-y-4">
        {grades.courses.map((course) => (
          <li key={course.courseId} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-fg">{course.courseTitle}</h2>
              <p className="text-sm text-fg-muted">
                {course.total} / {course.outOf}
                {course.percent !== null ? ` · ${course.percent}%` : ''}
                {course.award ? (
                  <span
                    className={course.award.isPass ? ' font-medium text-fg' : ' font-medium text-danger-text'}
                  >
                    {' · '}
                    {course.award.label}
                    {course.award.gradePoints !== null ? ` (${course.award.gradePoints})` : ''}
                  </span>
                ) : null}
              </p>
            </div>
            {course.items.length === 0 ? (
              <p className="mt-2 text-sm text-fg-muted">{t('mine.nothingYet')}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {course.items.map((item, index) => {
                  const cell = course.cells[index];
                  return (
                    <li
                      key={`${item.kind}-${item.id}`}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="text-sm text-fg">{item.title}</span>
                      <span className="text-sm text-fg-muted">
                        {cell && cell.finalMarks !== null
                          ? `${cell.finalMarks} / ${item.maxMarks}`
                          : (cell?.pending ?? '')}
                        {cell?.overrideReason ? ` · ${cell.overrideReason}` : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
