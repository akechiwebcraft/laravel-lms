import { cn } from '../lib/cn';

/**
 * Where you are, and the way back up.
 *
 * There were no breadcrumbs anywhere in the product. `/admin/courses/[id]` and
 * `/admin/question-banks/[bankId]` sit three and four levels deep, and each detail page
 * hand-rolled its own single back link — with its own icon, its own rotation trick and its own
 * idea of where "back" went. That is fine until someone arrives from search or a notification
 * link, at which point one link up is not enough to orient anyone.
 *
 * **The last crumb is not a link.** It is the page you are on; making it clickable offers a
 * navigation that does nothing, and `aria-current="page"` is what tells a screen reader which
 * item is the destination rather than a step on the way.
 *
 * `Link` is injected rather than imported. This package cannot depend on `next/link` — Storybook
 * renders these components outside Next entirely — and a plain `<a>` would turn every breadcrumb
 * into a full page load, which is the one thing the App Router is there to avoid.
 */
export interface Crumb {
  label: string;
  /** Omit on the final crumb — the current page is not a link. */
  href?: string;
}

export interface BreadcrumbsProps {
  items: readonly Crumb[];
  /** Names the landmark. Defaults to "Breadcrumb", which is what assistive tech expects. */
  label?: string;
  /**
   * The router-aware link component, e.g. `next/link`. Falls back to `<a>` when omitted, which
   * is correct in Storybook and wrong in the app — so the app always passes one.
   */
  linkAs?: React.ComponentType<{ href: string; className?: string; children: React.ReactNode }>;
  className?: string;
}

export function Breadcrumbs({ items, label = 'Breadcrumb', linkAs, className }: BreadcrumbsProps) {
  if (items.length === 0) return null;
  const LinkComponent = linkAs ?? DefaultLink;

  return (
    <nav aria-label={label} className={cn('mb-4', className)}>
      <ol className="flex flex-wrap items-center gap-1 text-sm text-fg-muted">
        {items.map((crumb, i) => {
          const isLast = i === items.length - 1;
          return (
            <li key={`${crumb.label}-${i}`} className="flex items-center gap-1">
              {i > 0 ? (
                // aria-hidden: the separator is punctuation, and a screen reader announcing
                // "slash" between every crumb is noise the list structure already conveys.
                <span aria-hidden="true" className="select-none text-border">
                  /
                </span>
              ) : null}

              {isLast || !crumb.href ? (
                <span aria-current="page" className="font-medium text-fg">
                  {crumb.label}
                </span>
              ) : (
                <LinkComponent
                  href={crumb.href}
                  className="rounded hover:text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {crumb.label}
                </LinkComponent>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function DefaultLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}
