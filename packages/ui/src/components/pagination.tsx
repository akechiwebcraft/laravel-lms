'use client';

import { cn } from '../lib/cn';
import { pageWindow } from '../lib/table';

/**
 * Numbered pagination for a list whose pages are URLs.
 *
 * The catalog offered Prev / Next and the sentence "Page 3 of 17". Reaching page 12 was eleven
 * clicks, and reaching the last page — the second most common paging action after "next" — had no
 * affordance at all. A visitor who wanted the newest courses had to edit the query string.
 *
 * `pageWindow` (`lib/table.ts`) decides which numbers to show and where the gaps fall; it is
 * already tested, and `DataTable` uses the same function, so the two cannot disagree about what
 * `1 … 4 5 6 … 20` should look like.
 *
 * ### Links, not buttons
 *
 * Each page is an `<a>` with a real href, because each page **is** a URL: it can be opened in a new
 * tab, bookmarked, and reached by Back. A button that pushed the route would take all three away.
 * The `Link` component is injected for the same reason as in `Breadcrumbs` — this package cannot
 * depend on Next.
 */
export interface PaginationProps {
  page: number;
  pageCount: number;
  /** Builds the href for a page. Keep the current filters in it — dropping them is the classic bug. */
  hrefFor: (page: number) => string;
  /** The app's Link. Falls back to `<a>`, which works but costs a full navigation. */
  linkAs?: React.ComponentType<{ href: string; className?: string; children: React.ReactNode }>;
  labels: {
    /** Names the whole control, e.g. "Course pages". */
    nav: string;
    previous: string;
    next: string;
    /** `(page) => string`, e.g. "Go to page 4". Each number needs a name of its own. */
    page: (page: number) => string;
    /** `(page, pageCount) => string`, e.g. "Page 3 of 17". */
    status: (page: number, pageCount: number) => string;
  };
  className?: string;
}

export function Pagination({ page, pageCount, hrefFor, linkAs, labels, className }: PaginationProps) {
  if (pageCount <= 1) return null;

  const Link = linkAs ?? 'a';
  const pages = pageWindow(page, pageCount);

  return (
    <nav
      aria-label={labels.nav}
      className={cn('mt-6 flex flex-wrap items-center justify-center gap-1', className)}
    >
      <Step
        Link={Link}
        href={hrefFor(page - 1)}
        disabled={page <= 1}
        label={labels.previous}
        className="me-1"
      />

      {pages.map((entry, i) =>
        entry === 'gap' ? (
          /*
            The ellipsis is `aria-hidden` and the list is not a list: to a screen reader this is a
            row of links whose names already say which page they go to, so announcing "…" between
            them adds a character and no information.
          */
          <span key={`gap-${i}`} aria-hidden="true" className="px-2 text-fg-muted">
            …
          </span>
        ) : (
          <Link
            key={entry}
            href={hrefFor(entry)}
            // `aria-current="page"` is what tells a screen-reader user *where they are*. Without
            // it the current page is distinguished by colour alone, which is not a channel
            // everyone receives (WCAG 1.4.1).
            {...(entry === page ? { 'aria-current': 'page' as const } : {})}
            aria-label={labels.page(entry)}
            className={cn(
              'inline-flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
              // `text-fg-inverse`, not `text-brand-fg`. The latter is the class round 1 of this
              // audit found on the catalog and learning-path CTAs resolving to *nothing* — there
              // is no `fg` key under `brand` in the preset, so it emitted no CSS and the label
              // inherited its parent's colour at 3.2:1 on the purple fill. Writing it again here
              // is how that would have come back; `tailwind-tokens.spec.ts` caught it.
              entry === page
                ? 'bg-brand font-semibold text-fg-inverse'
                : 'text-fg hover:bg-surface-muted hover:text-brand',
            )}
          >
            {entry}
          </Link>
        ),
      )}

      <Step
        Link={Link}
        href={hrefFor(page + 1)}
        disabled={page >= pageCount}
        label={labels.next}
        className="ms-1"
      />

      {/*
        The "Page 3 of 17" sentence stays, for screen readers only. The numbers above convey it
        visually; without this a non-sighted user has to infer the total from the highest link,
        which is guesswork once there are gaps in the middle.
      */}
      <span className="sr-only" role="status">
        {labels.status(page, pageCount)}
      </span>
    </nav>
  );
}

function Step({
  Link,
  href,
  disabled,
  label,
  className,
}: {
  Link: React.ComponentType<{ href: string; className?: string; children: React.ReactNode }> | 'a';
  href: string;
  disabled: boolean;
  label: string;
  className?: string;
}) {
  const shared = cn(
    'inline-flex h-9 items-center rounded-md px-3 text-sm font-medium',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
    className,
  );

  /*
    A disabled step is a <span>, not a greyed-out link. There is no such thing as a disabled
    anchor: `aria-disabled` on an `<a href>` still navigates on click and on Enter, so "Previous"
    on page one would quietly take the reader to page zero.
  */
  if (disabled) {
    return (
      <span aria-hidden="true" className={cn(shared, 'cursor-default text-fg-muted opacity-50')}>
        {label}
      </span>
    );
  }

  return (
    <Link href={href} className={cn(shared, 'text-fg hover:bg-surface-muted hover:text-brand')}>
      {label}
    </Link>
  );
}
