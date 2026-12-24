'use client';

import { useTranslations } from 'next-intl';
import { Pagination } from '@akechi/ui';
import { pageHref } from '../../lib/page-href';
import { RouteLink } from './route-link';

/**
 * `<Pagination>` with this app's link and this app's labels already supplied.
 *
 * The design-system component takes a `linkAs` and five label strings because it cannot depend on
 * Next or on next-intl. Repeating those seven props at five call sites is how one screen ends up
 * saying "Previous" and another "Prev", and how one of them quietly loses `aria-current`. So the
 * wiring lives here once and a call site passes what actually differs: where it is, how many pages,
 * and how to build a URL.
 *
 * `label` names *this* pagination for a screen-reader user moving between landmarks — a page with
 * a table and a list has two, and "Pages" twice tells them apart from nothing.
 *
 * ### Two ways to say where the pages are, and why
 *
 * This is a Client Component, so **a Server Component cannot pass `hrefFor`.** Functions are not
 * serializable and React refuses them across that boundary: *"Functions cannot be passed directly to
 * Client Components."* It is an error, not a warning — the nearest error boundary catches it and the
 * screen renders its failure state instead of its content.
 *
 * That is not hypothetical. The learner course catalog — `(app)/courses/page.tsx`, a server
 * component by design, because the API decides which courses are published and whether the reader is
 * enrolled — passed `hrefFor={(n) => pageHref('/courses', { q, level, categoryId }, n)}` and so threw
 * on every render. The catalog was dark: no course list, no empty state, just the boundary. Three
 * specs across `catalog`, `assessment` and `attempt` had been failing on it, on main, because nothing
 * in CI ran Playwright.
 *
 * So a caller says where the pages are in whichever way it *can*:
 *
 * - `basePath` + `params` — plain strings, serializable, usable from a server component. The href is
 *   built here with the same `pageHref` every call site was already using, so paging keeps the
 *   filters exactly as before.
 * - `hrefFor` — for client components, where a closure costs nothing and some callers need a shape
 *   `pageHref` does not produce.
 *
 * Exactly one of the two, enforced by the union below: a server component that reaches for `hrefFor`
 * out of habit now fails to typecheck rather than at render, which is the whole point.
 */
type PagesAt =
  | {
      /** Serializable — safe to pass from a Server Component. */
      basePath: string;
      params: Record<string, string | null | undefined>;
      hrefFor?: never;
    }
  | {
      /** Client components only. A Server Component passing this throws at render. */
      hrefFor: (page: number) => string;
      basePath?: never;
      params?: never;
    };

export function ListPagination({
  page,
  pageCount,
  label,
  className,
  ...pagesAt
}: {
  page: number;
  pageCount: number;
  label?: string;
  className?: string;
} & PagesAt) {
  const t = useTranslations('common');

  const hrefFor = pagesAt.hrefFor ?? ((n: number) => pageHref(pagesAt.basePath, pagesAt.params, n));

  return (
    <Pagination
      page={page}
      pageCount={pageCount}
      hrefFor={hrefFor}
      linkAs={RouteLink}
      className={className}
      labels={{
        nav: label ?? t('pagination.label'),
        previous: t('previous'),
        next: t('next'),
        page: (n) => t('pagination.goToPage', { page: n }),
        status: (n, pages) => t('pagination.status', { page: n, pages }),
      }}
    />
  );
}
