import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Button, controlClass, EmptyState, ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { LearnersTable } from './learners-table';

/**
 * The learner directory — the nav destination that had been a `<ModuleStub />` since Phase 1.
 *
 * **Not a second copy of `/admin/users`.** That answers "who belongs here and what may they do";
 * this answers the teaching question — how many courses is this learner on, and how far through
 * are they. Administering a person stays a link away, in the directory that owns it.
 *
 * The learning columns render only when the API says it included them (`includesLearning`), which
 * it decides from the caller's own grants. Somebody who may look a person up but not read
 * enrolments sees the people and no invented zeroes.
 */
export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const { q } = await searchParams;
  const t = await getTranslations('learners');

  try {
    const directory = await apiClient.listLearners(session.accessToken, { q });

    return (
      <section aria-labelledby="learners-heading" className="mx-auto w-full max-w-4xl">
        <header className="mb-6">
          <h1 id="learners-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </header>

        <form
          method="get"
          role="search"
          aria-label={t('searchLabel')}
          className="mb-4 flex flex-wrap items-end gap-2"
        >
          <div className="space-y-1.5">
            <label htmlFor="learner-q" className="block text-sm font-medium text-fg">
              {t('searchLabel')}
            </label>
            <input
              id="learner-q"
              name="q"
              type="search"
              defaultValue={q ?? ''}
              className={controlClass('md', 'w-64')}
            />
          </div>
          {/* Was a hand-styled `<button>` at h-10 — off `Button`'s scale, so it never quite lined
              up with the control beside it. `md` is h-11, which is what `controlClass('md')` is. */}
          <Button type="submit" variant="secondary">
            {t('search')}
          </Button>
        </form>

        {directory.items.length === 0 ? (
          <EmptyState
            title={q ? t('empty.filteredTitle') : t('empty.title')}
            description={q ? t('empty.filteredBody') : t('empty.body')}
            action={
              q
                ? { label: t('empty.clear'), href: '/students' }
                : { label: t('empty.action'), href: '/admin/users' }
            }
          />
        ) : (
          /*
            `<DataTable>` replaces ~60 lines of hand-written `<table>` here. It keeps everything
            that markup already got right — `scope="col"`, `scope="row"`, and the focusable
            scroll region that axe's `scrollable-region-focusable` rule had caught — and adds
            what it did not have: sortable columns, a sticky header, and a card layout below
            `sm` instead of sideways scrolling through a desktop grid on a phone.
          */
          <LearnersTable directory={directory} />
        )}
        <p className="mt-4 text-sm">
          <Link href="/admin/users" className="text-brand hover:underline">
            {t('manageLink')}
          </Link>
        </p>
      </section>
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
