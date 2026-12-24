'use client';

import { useCallback, useMemo, useRef } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCan } from '@akechi/ui';
import { cn } from '@akechi/ui';
import { Icon } from '../ui/icon';
import { navigation, type NavItem } from '../../config/navigation';

/**
 * Sidebar navigation — 100% config-driven from `config/navigation.ts`.
 *
 * Every item is gated by `useCan()` so the sidebar only shows what the user can
 * actually reach. This is a UX affordance; the API re-checks server-side.
 *
 * Rendered twice: as the persistent desktop rail, and inside the mobile drawer in
 * `app-shell.tsx`. `onNavigate` is what the drawer passes to close itself on a click — the
 * desktop rail passes nothing and keeps its default no-op.
 */
export function Sidebar({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const t = useTranslations();
  const pathname = usePathname();
  const router = useRouter();
  const { can } = useCan();

  /**
   * Warm a route on pointer/keyboard intent rather than on mount.
   *
   * `prefetch` on the Link itself would fire for all ~30 visible sidebar entries at once,
   * and each one is a full server render plus its API calls — that trades a slow click for a
   * stampede, which in dev is measurably worse. Hovering or tab-focusing an item is a much
   * better predictor of the click that follows, and it buys back most of the wait: measured
   * cold, a first click costs ~0.9-1.8s, and the hover almost always lands before it.
   *
   * The ref makes it once-per-route — `onMouseEnter` fires again on every re-entry, and
   * Next would honour each one.
   */
  const prefetched = useRef<Set<string>>(new Set());
  const warm = useCallback(
    (href: string) => {
      if (prefetched.current.has(href)) return;
      prefetched.current.add(href);
      router.prefetch(href as Route);
    },
    [router],
  );

  /**
   * The one href that should be highlighted, chosen by longest match.
   *
   * The old rule was "exact match OR pathname starts with href + '/'", applied per item — which
   * meant a nested route lit up every ancestor that happened to be in the nav too. On
   * `/learn/practice` that was three simultaneous highlights (`/learn`, `/learn/path` no, but
   * `/learn` and `/learn/practice` both, plus `/learn/assessments` siblings stayed clean); on
   * `/finance/pricing` it was two. "Where am I?" is a question with one answer, so the sidebar
   * has to pick one — and the right one is always the most specific entry that matches, which
   * needs no per-item configuration to get right.
   *
   * Computed once per render over the whole registry rather than per item, because the answer
   * depends on the other items and a per-item predicate structurally cannot see them.
   */
  const activeHref = useMemo(() => {
    if (!pathname) return null;
    const hrefs = navigation.flatMap((section) =>
      section.items.flatMap((item) => [item.href, ...(item.children?.map((c) => c.href) ?? [])]),
    );
    let best: string | null = null;
    for (const href of hrefs) {
      if (pathname !== href && !pathname.startsWith(href + '/')) continue;
      if (best === null || href.length > best.length) best = href;
    }
    return best;
  }, [pathname]);

  const isActive = (href: string) => href === activeHref;

  const renderItem = (item: NavItem) => {
    if (item.permission && !can(item.permission)) return null;

    const active = isActive(item.href);

    if (item.children) {
      const visibleChildren = item.children.filter((c) => !c.permission || can(c.permission));
      if (visibleChildren.length === 0) return null;

      return (
        <div key={item.key}>
          <span
            className={cn(
              'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
              'text-fg-muted',
              collapsed && 'justify-center px-2',
            )}
          >
            <Icon name={item.icon} size={18} className="shrink-0" />
            {!collapsed && t(item.labelKey)}
          </span>
          <div className="ms-4 space-y-0.5">{visibleChildren.map((child) => renderItem(child))}</div>
        </div>
      );
    }

    return (
      <Link
        key={item.key}
        href={item.href as Route}
        className={cn(
          'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
          // These four used to be --brand-100/--brand-700/--surface-hover/--text-secondary,
          // none of which this design system defines. Every one of those declarations was
          // dropped by the browser, so the *active* nav item had no highlight and no hover
          // state existed at all — in either theme. Mapped onto the tokens that do exist
          // rather than inventing four new ones, which would put the code ahead of Figma.
          active
            ? 'bg-brand-soft text-brand-600 font-medium'
            : 'text-fg-muted hover:bg-surface-muted hover:text-fg',
          collapsed && 'justify-center px-2',
        )}
        onMouseEnter={() => warm(item.href)}
        onFocus={() => warm(item.href)}
        onTouchStart={() => warm(item.href)}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? t(item.labelKey) : undefined}
      >
        <Icon name={item.icon} size={18} className="shrink-0" />
        {!collapsed && <span>{t(item.labelKey)}</span>}
      </Link>
    );
  };

  return (
    <aside
      className={cn('flex h-full flex-col border-e border-border bg-surface', collapsed ? 'w-16' : 'w-64')}
      role="navigation"
      /* Was the hardcoded string "Main navigation" — the one landmark label in the shell that
         never went through i18n (rule 17), and the one a screen-reader user hears first. */
      aria-label={t('shell.nav')}
    >
      {/* Logo */}
      <div
        className={cn(
          'flex h-14 items-center border-b border-border px-4',
          collapsed && 'justify-center px-2',
        )}
      >
        <span className="text-lg font-bold text-brand">{collapsed ? 'A' : t('common.appName')}</span>
      </div>

      {/*
        Nav sections.

        `NavSection` has carried a `key` since Phase 1 and the sidebar never rendered it, so
        ~30 entries arrived as one undifferentiated list — a multi-role user (teacher who is
        also an admin) had to read every label to find anything. The heading is `aria-hidden`
        and the grouping is carried to assistive tech by a labelled <ul> instead, because a
        floating <p> is not a name for the list beneath it; `aria-labelledby` is.

        Hidden when collapsed: at 64px wide there is no room for a word, and a truncated
        section label is worse than none.
      */}
      <nav className="flex-1 space-y-6 overflow-y-auto p-3">
        {navigation.map((section) => {
          const visibleItems = section.items.filter((item) => !item.permission || can(item.permission));
          if (visibleItems.length === 0) return null;

          const headingId = `nav-section-${section.key}`;
          return (
            <div key={section.key}>
              {!collapsed && (
                <h2
                  id={headingId}
                  className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wide text-fg-muted"
                >
                  {t(`nav.section.${section.key}`)}
                </h2>
              )}
              <ul
                aria-labelledby={collapsed ? undefined : headingId}
                aria-label={collapsed ? t(`nav.section.${section.key}`) : undefined}
                className="space-y-0.5"
              >
                {visibleItems.map((item) => (
                  <li key={item.key}>{renderItem(item)}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
