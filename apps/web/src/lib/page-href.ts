/**
 * Builds the href for page N of a filtered list.
 *
 * Every paginated screen needs this and every one of them can get it wrong the same way: paging
 * drops the filters, so "next" on a search for "physics" returns page 2 of *everything*. Writing
 * it once, with tests, is the only way five screens agree about it.
 *
 * Page one is emitted without a `page` parameter, so a list has exactly one first-page URL rather
 * than two that render identically — which matters for Back, for bookmarks and for `aria-current`.
 */
export function pageHref(
  pathname: string,
  params: Record<string, string | null | undefined>,
  page: number,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    // Empty string is how "no filter" arrives from a `<select>`, so it is dropped like null. A
    // `?stage=` in the URL would otherwise be sent to the API as a filter matching nothing.
    if (value) search.set(key, value);
  }
  if (page > 1) search.set('page', String(page));
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** The number of pages a list has, given the envelope every list endpoint returns. */
export function pageCountOf(list: { total: number; pageSize: number }): number {
  // `pageSize` is server-supplied and validated (`min(1)`), but a zero here would be an infinite
  // page count rendered as `Infinity` links, so it is not worth trusting on a division.
  if (list.pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(list.total / list.pageSize));
}
