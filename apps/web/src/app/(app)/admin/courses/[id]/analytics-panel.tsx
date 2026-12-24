'use client';

import { useTranslations } from 'next-intl';
import type { CourseProgressAnalytics } from '@akechi/contracts';
import { completionPercent } from '@akechi/contracts';

/**
 * Course progress analytics (E7) — a staff-only, read-only view of how enrolled learners are moving
 * through the course. Purely presentational: the data is fetched server-side (the course page) with
 * the session bearer, so there is no BFF proxy and no client mutation. Every number is a real count
 * from the API; completion rates are derived here with the shared `completionPercent` helper.
 *
 * Accessibility: each lesson's progress bar is decorative (`aria-hidden`) — the "{done} of {total} ·
 * {pct}%" text beside it carries the meaning, so nothing depends on colour (WCAG 2.2 AA).
 */
export function AnalyticsPanel({ analytics }: { analytics: CourseProgressAnalytics }) {
  const t = useTranslations('analytics');
  const { totalEnrolled, completedCount, lessons } = analytics;
  const coursePct = completionPercent(completedCount, totalEnrolled);

  return (
    <section aria-labelledby="analytics-heading" className="mx-auto mt-8 w-full max-w-3xl">
      <h2 id="analytics-heading" className="mb-1 text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mb-3 text-xs text-fg-muted">{t('subtitle')}</p>

      <dl className="mb-4 grid grid-cols-3 gap-2">
        <Stat label={t('enrolled')} value={String(totalEnrolled)} />
        <Stat label={t('completedCourse')} value={String(completedCount)} />
        <Stat label={t('completionRate')} value={`${coursePct}%`} />
      </dl>

      {lessons.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-fg-muted">
          {t('noLessons')}
        </p>
      ) : totalEnrolled === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-fg-muted">
          {t('noLearners')}
        </p>
      ) : (
        <ul className="space-y-2">
          {lessons.map((l) => {
            const pct = completionPercent(l.completedCount, totalEnrolled);
            return (
              <li key={l.lessonId} className="rounded-lg border border-border bg-surface p-3">
                <div className="mb-1 flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-fg">{l.title}</span>
                  <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                    {t('doneOf', { done: l.completedCount, total: totalEnrolled })} · {pct}%
                  </span>
                </div>
                <p className="mb-1.5 truncate text-xs text-fg-muted">
                  {l.moduleTitle} › {l.unitTitle}
                </p>
                <div className="h-1.5 w-full overflow-hidden rounded bg-surface-muted" aria-hidden>
                  <div className="h-full rounded bg-brand" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold tabular-nums text-fg">{value}</dd>
    </div>
  );
}
