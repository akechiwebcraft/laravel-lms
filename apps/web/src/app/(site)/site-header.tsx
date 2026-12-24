'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { siteNavigation } from '../../config/site-navigation';
import { Icon } from '../../components/ui/icon';
import { RouteLink } from '../../components/ui/route-link';
import { ThemeToggle } from '../../components/theme/theme-toggle';

/**
 * The commercial site's header.
 *
 * Client-side only for the disclosure state of the small-screen menu. The one thing it must *not*
 * decide for itself is where the primary action points: `entryHref` and `entryLabel` are resolved
 * on the server from the httpOnly session cookie and passed down. Asking the browser would mean a
 * round trip to `/api/session` on every page view to learn something already known at render time,
 * and it would flash "Sign in" at a signed-in visitor while it did.
 */
export function SiteHeader({ entryHref, entryLabel }: { entryHref: string; entryLabel: string }) {
  const t = useTranslations('marketing');
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // A navigation with the panel still open leaves the menu covering the page it just opened.
  useEffect(() => setOpen(false), [pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface-bg/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
        <RouteLink
          href="/"
          className="flex items-center gap-2 rounded-md text-base font-semibold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand text-fg-inverse">
            <Icon name="GraduationCap" size={18} />
          </span>
          {t('brand')}
        </RouteLink>

        <nav aria-label={t('nav.label')} className="ms-auto hidden md:block">
          <ul className="flex items-center gap-1">
            {siteNavigation.map((item) => {
              const active = pathname === item.href;
              return (
                <li key={item.key}>
                  <RouteLink
                    href={item.href}
                    className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                      active ? 'text-fg' : 'text-fg-muted hover:text-fg'
                    }`}
                  >
                    {t(item.labelKey)}
                  </RouteLink>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ms-auto flex items-center gap-2 md:ms-0">
          <ThemeToggle />
          <RouteLink
            href={entryHref}
            className="hidden min-h-11 items-center rounded-md bg-brand px-4 text-sm font-medium text-fg-inverse transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-bg sm:inline-flex"
          >
            {entryLabel}
          </RouteLink>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="site-menu"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
          >
            <Icon name={open ? 'X' : 'Menu'} size={20} />
            <span className="sr-only">{open ? t('nav.close') : t('nav.open')}</span>
          </button>
        </div>
      </div>

      {/* Rendered only when open: a hidden-but-present menu is still in the tab order of every
          reader who does not have the CSS, and this is the surface most likely to be met on a
          slow connection. */}
      {open && (
        <div id="site-menu" className="border-t border-border md:hidden">
          <nav aria-label={t('nav.label')} className="mx-auto w-full max-w-5xl px-4 py-2 sm:px-6">
            <ul className="flex flex-col">
              {siteNavigation.map((item) => (
                <li key={item.key}>
                  <RouteLink
                    href={item.href}
                    className="flex min-h-11 items-center rounded-md px-2 text-sm text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    {t(item.labelKey)}
                  </RouteLink>
                </li>
              ))}
              <li className="py-2 sm:hidden">
                <RouteLink
                  href={entryHref}
                  className="flex min-h-11 items-center justify-center rounded-md bg-brand px-4 text-sm font-medium text-fg-inverse hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {entryLabel}
                </RouteLink>
              </li>
            </ul>
          </nav>
        </div>
      )}
    </header>
  );
}
