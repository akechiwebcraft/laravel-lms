import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { Route } from 'next';
import { money, format as formatMoney } from '@akechi/contracts';
import { Can, EmptyState, ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { pageCountOf } from '../../../lib/page-href';
import { Icon } from '../../../components/ui/icon';
import { ListPagination } from '../../../components/ui/list-pagination';
import { CatalogFilters } from './catalog-filters';

/**
 * The course catalog (E8.8) — the surface behind `course.catalog.view`, which the role templates
 * have granted students since Phase 1 with nothing behind it. Until now a learner could only be
 * put into a course by staff or by pasting an invite code; this is the first place they can see
 * what the institute teaches.
 *
 * A server component: the API decides which courses are listed (published only) and whether the
 * reader is already enrolled. Search and filters live in the URL, so the list is shareable,
 * bookmarkable and server-rendered — never a client-side filter over a page-sized slice, which
 * would quietly search only what happened to be loaded.
 */
export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; level?: string; categoryId?: string; page?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('catalog');
  const { q, level, categoryId, page } = await searchParams;

  let data;
  let categories: { id: string; name: string }[] = [];
  try {
    data = await apiClient.catalog(session.accessToken, {
      q,
      level: level as 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | undefined,
      categoryId,
      page: page ? Number(page) : 1,
    });
    // The category filter is a nicety: a learner without `course.category.view` gets search and
    // level, not an error page.
    categories = (await apiClient.listCategories(session.accessToken).catch(() => [])).map((c) => ({
      id: c.id,
      name: c.name,
    }));
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  const pageCount = pageCountOf(data);
  const filtered = Boolean(q || level || categoryId);

  return (
    <section aria-labelledby="catalog-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="catalog-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle', { count: data.total })}</p>
        </div>
        {/*
          The catalog itself stays read-only (see the class comment) — this hands staff
          straight to the real create flow on /admin/courses rather than duplicating its
          form and validation here. `?create=1` opens that page's create dialog on arrival
          (see CoursesClient's `autoCreate`), so this reads as one action, not a detour.
        */}
        <Can permission="course.course.create">
          <Link
            href="/admin/courses?create=1"
            className="inline-flex h-11 shrink-0 items-center rounded bg-brand px-4 text-sm font-medium text-fg-inverse hover:bg-brand-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {t('createCourse')}
          </Link>
        </Can>
      </header>

      <CatalogFilters q={q ?? ''} level={level ?? ''} categoryId={categoryId ?? ''} categories={categories} />

      {data.items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={filtered ? t('empty.filtered') : t('empty.body')}
          action={
            filtered
              ? { label: t('empty.clear'), href: '/courses' }
              : { label: t('empty.cta'), href: '/learn' }
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.items.map((c) => (
            <li
              key={c.id}
              className="rounded-lg border border-border bg-surface transition-colors hover:border-brand"
            >
              <Link href={`/courses/${c.id}` as Route} className="flex h-full flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-sm font-semibold text-fg">{c.title}</h2>
                  {c.enrolled ? (
                    // Neutral chip + icon, never colour alone: --success does not reach AA as text.
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">
                      <Icon name="ClipboardCheck" size={12} className="text-brand" aria-hidden />
                      {t('enrolled')}
                    </span>
                  ) : null}
                </div>
                {c.summary ? <p className="text-sm text-fg-muted">{c.summary}</p> : null}
                <p className="mt-auto flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded bg-surface-muted px-1.5 py-0.5 text-fg">
                    {t(`level.${c.level}`)}
                  </span>
                  {c.categoryName ? <span className="text-fg-muted">{c.categoryName}</span> : null}
                  <span className="ml-auto tabular-nums text-fg">
                    {c.priceMinor === 0 ? t('free') : formatMoney(money(c.priceMinor, c.currency))}
                  </span>
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/*
        Numbered, not just Prev/Next. An institute with 200 courses paginates to 17 pages, and
        reaching page 12 was eleven clicks — while "go to the last page", the second most common
        paging action, had no affordance at all short of editing the query string.
      */}
      {/*
        `basePath` + `params`, not `hrefFor`. This is a server component and `ListPagination` is a
        client one, so a function prop is not a style choice — React cannot serialize it, and the
        render throws into the nearest error boundary. See the note in `list-pagination.tsx`.
      */}
      <ListPagination
        page={data.page}
        pageCount={pageCount}
        label={t('pagination')}
        basePath="/courses"
        params={{ q, level, categoryId }}
      />
    </section>
  );
}
