'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ChildList } from '@akechi/contracts';

/**
 * A guardian's children. One card each, with the single figure a parent actually asks for —
 * how much of the work is done — and a way through to the detail.
 *
 * The percentage pools lessons across courses rather than averaging the courses, so a long course
 * counts for more than a short one. A child with nothing enrolled shows no percentage at all;
 * "0%" would read as failure where the truth is that nothing has started.
 */
export function ChildrenClient({ children }: { children: ChildList }) {
  const t = useTranslations('family');

  return (
    <section aria-labelledby="family-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="family-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      <ul className="space-y-3">
        {children.items.map((child) => (
          <li key={child.userId} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-fg">{child.name}</h2>
                <p className="mt-1 text-sm text-fg-muted">
                  {child.relationship ?? t('noRelationship')} · {child.email}
                </p>
                <p className="mt-2 text-sm text-fg-muted">
                  {t('courseCount', { count: child.courseCount })}
                  {child.completedCount > 0
                    ? ` · ${t('completedCount', { count: child.completedCount })}`
                    : ''}
                </p>
              </div>
              <div className="shrink-0 text-end">
                {child.progressPercent === null ? (
                  <p className="text-sm text-fg-muted">{t('nothingStarted')}</p>
                ) : (
                  <p className="text-2xl font-semibold text-fg">
                    {child.progressPercent}
                    <span className="text-sm font-normal text-fg-muted">%</span>
                  </p>
                )}
                <Link
                  href={`/family/${child.userId}`}
                  className="mt-2 inline-block rounded text-sm text-brand underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {t('viewChild', { name: child.name })}
                </Link>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
