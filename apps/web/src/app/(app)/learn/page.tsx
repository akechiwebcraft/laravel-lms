import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { Route } from 'next';
import { EmptyState, ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { Icon } from '../../../components/ui/icon';
import { formatDate } from '../../../lib/format';
import { RedeemCode } from './redeem-code';

/**
 * "My courses" (E8.1) — the first learner-facing surface in the product. Everything before
 * this was authoring-side.
 *
 * Server component: the API scopes the list by the token's own user id, so there is no user
 * id in the URL and nothing here to tamper with. A learner sees only their own enrolments.
 */
export default async function LearnPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('learn');

  let courses;
 
  try {
    courses = await apiClient.myEnrollments(session.accessToken);
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

 
  return (
    <section aria-labelledby="learn-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="learn-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle', { count: courses.length })}</p>
      </header>

      <RedeemCode />

      {courses.length === 0 ? (
        // The catalog exists now (E8.8), so the CTA leads somewhere a learner can act: browse
        // what the institute publishes and join anything left open.
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.cta'), href: '/courses' }}
        />
      ) : (
        <ul className="space-y-3">
          {courses.map((c) =>
            c.accessExpired ? (
              // Access validity ran out. Still listed — the learner should see what they had and
              // what to do — but not a link: the course would only answer "access expired".
              <li key={c.id} className="rounded-lg border border-border bg-surface-muted">
                <div className="flex items-start gap-3 p-4">
                  <Icon name="BookOpen" size={18} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold text-fg">{c.title}</h2>
                    <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-danger-text">
                      <Icon name="TriangleAlert" size={12} aria-hidden />
                      {t('accessExpired', { date: formatDate(c.expiresAt ?? c.enrolledAt) })}
                    </p>
                    <p className="mt-1 text-xs text-fg-muted">{t('accessExpiredHint')}</p>
                  </div>
                </div>
              </li>
            ) : (
            <li
              key={c.id}
              className="rounded-lg border border-border bg-surface transition-colors hover:border-brand"
            >
              <Link href={`/learn/courses/${c.courseId}` as Route} className="flex items-start gap-3 p-4">
                <Icon name="BookOpen" size={18} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-fg">{c.title}</h2>
                  {c.summary ? <p className="mt-1 text-sm text-fg-muted">{c.summary}</p> : null}
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-fg">
                      {t(`level.${c.level}`)}
                    </span>
                    {c.status === 'COMPLETED' ? (
                      // Neutral badge, not a green one: --success (~3.4:1) fails AA, so completion
                      // is carried by the icon + high-contrast text, never colour alone.
                      <span className="inline-flex items-center gap-1 rounded bg-surface-muted px-1.5 py-0.5 text-fg">
                        <Icon name="ClipboardCheck" size={12} className="text-brand" aria-hidden />
                        {c.completedAt
                          ? t('completedOn', { date: formatDate(c.completedAt) })
                          : t('completed')}
                      </span>
                    ) : (
                      <span className="text-fg-muted">
                        {t('enrolledOn', { date: formatDate(c.enrolledAt) })}
                      </span>
                    )}
                    {c.expiresAt && c.daysRemaining !== null ? (
                      // Days left, computed by the API (not this machine's clock). In the last week
                      // it is stated with an icon and stronger text — never colour alone (WCAG).
                      <span
                        className={
                          c.daysRemaining <= 7
                            ? 'inline-flex items-center gap-1 rounded bg-surface-muted px-1.5 py-0.5 font-medium text-danger-text'
                            : 'rounded bg-surface-muted px-1.5 py-0.5 text-fg'
                        }
                      >
                        {c.daysRemaining <= 7 ? <Icon name="TriangleAlert" size={12} aria-hidden /> : null}
                        {t('daysLeft', { count: c.daysRemaining })}
                        <span className="font-normal text-fg-muted">
                          {' · '}
                          {t('accessUntil', { date: formatDate(c.expiresAt) })}
                        </span>
                      </span>
                    ) : null}
                  </p>
                </div>
                <Icon
                  name="ChevronDown"
                  size={16}
                  className="mt-0.5 shrink-0 -rotate-90 text-fg-muted"
                  aria-hidden
                />
              </Link>
            </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
