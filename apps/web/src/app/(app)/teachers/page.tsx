import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Button, controlClass, EmptyState, ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { TeachersTable } from './teachers-table';

/**
 * The teacher directory — the other Phase 1 `<ModuleStub />`.
 *
 * Built from role keys rather than membership, so somebody who both teaches and studies appears
 * in this list *and* in `/students`, which is the truth about them.
 *
 * The course count is `Course.createdBy` and nothing more. There is no instructor-assignment
 * table in this product, and inferring one from who marks the work would be a guess presented as
 * a fact — so the column says "authored", which is what the data actually knows.
 */
export default async function TeachersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const { q } = await searchParams;
  const t = await getTranslations('teachers');

  try {
    const directory = await apiClient.listTeachers(session.accessToken, { q });

    return (
      <section aria-labelledby="teachers-heading" className="mx-auto w-full max-w-4xl">
        <header className="mb-6">
          <h1 id="teachers-heading" className="text-xl font-semibold text-fg">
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
            <label htmlFor="teacher-q" className="block text-sm font-medium text-fg">
              {t('searchLabel')}
            </label>
            <input
              id="teacher-q"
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
                ? { label: t('empty.clear'), href: '/teachers' }
                : { label: t('empty.action'), href: '/admin/users' }
            }
          />
        ) : (
          <TeachersTable directory={directory} />
        )}

        <p className="mt-4 text-sm">
          <Link href="/hr/staff" className="text-brand hover:underline">
            {t('staffLink')}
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
