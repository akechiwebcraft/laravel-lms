'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { Membership } from '@akechi/contracts';
import { ConfirmProvider, ToastProvider } from '@akechi/ui';
import { CommandPalette } from '../command-palette';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import type { SessionUser } from './user-menu';
import { ImpersonationBanner } from './impersonation-banner';
import { IdleWarning } from './idle-warning';

/**
 * The application shell — sidebar + topbar + main content area.
 *
 * Owns three pieces of shell-wide UI state: the desktop sidebar collapse, the mobile
 * navigation drawer, and the command palette. The palette opens on ⌘K / Ctrl-K from
 * anywhere, and from the topbar search button.
 *
 * **Collapse and drawer are separate state on purpose.** They used to be one flag, and the
 * sidebar was wrapped in `hidden md:block` — so below 768px the element the hamburger
 * controlled was `display: none` and pressing it changed nothing anyone could see. There was
 * no drawer, no overlay and no bottom bar, which left a phone user with no way to reach
 * Courses, Learn, Grades, Certificates or Fees at all; the command palette was the entire
 * navigable surface. The 360px Playwright tests did not catch it because they assert axe
 * cleanliness, and an element that is `display: none` gives axe nothing to complain about.
 *
 * ThemeProvider is deliberately NOT here. It used to be, which scoped the theme to the
 * signed-in shell: /login, the password-reset and invitation pages and the public tenant
 * site had no provider and therefore no toggle, so a visitor on a dark-mode OS could not
 * reach light mode at all before signing in. It now sits in the root layout.
 */
export function AppShell({
  children,
  user = null,
  memberships = [],
  activeTenantId,
  impersonating = false,
}: {
  children: React.ReactNode;
  user?: SessionUser | null;
  memberships?: Membership[];
  activeTenantId?: string;
  /** True when the session carries an `imp` claim — a support session acting as someone else. */
  impersonating?: boolean;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  /** The control that opened the drawer, so focus can be handed back to it on close. */
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const closeNav = useCallback(() => {
    setNavOpen(false);
    // Returning focus is the half of a dialog people forget. Without it a keyboard user who
    // closes the drawer is dropped at the top of the document and has to tab back in.
    triggerRef.current?.focus();
  }, []);

  /**
   * Escape closes, and Tab is kept inside while it is open.
   *
   * A drawer is `aria-modal`, and that attribute is a promise to assistive tech that the rest
   * of the page is inert. Without a trap the promise is a lie: Tab walks straight out into the
   * page behind, where a screen-reader user has been told there is nothing.
   */
  useEffect(() => {
    if (!navOpen) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeNav();
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = drawerRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable.length === 0) return;
      const first = focusable.item(0);
      const last = focusable.item(focusable.length - 1);
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    // Move focus in, so the first Tab lands on a nav link rather than somewhere behind the overlay.
    drawerRef.current?.querySelector<HTMLElement>('a[href], button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [navOpen, closeNav]);

  /**
   * Close on navigation. Clicking a link already calls `onNavigate`, but the browser Back
   * button and the command palette both change the route without going through one — and a
   * drawer still covering the page you just navigated to is the classic mobile-nav bug.
   */
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  return (
    /*
      The toast provider wraps the whole shell so its live regions are mounted for the entire
      session. A region created at the same moment as its first message goes unannounced by
      several screen readers — which is the usual reason a hand-rolled toast is silent for
      exactly the people who cannot see it.
    */
    <ToastProvider dismissLabel={t('common.dismiss')}>
      {/*
        Inside the toast provider so a confirmed action can raise a toast from the same tree, and
        around everything for the same reason the toast layer is: the control that asked the
        question is frequently inside a row or a dialog that the ensuing refresh unmounts.
      */}
      <ConfirmProvider labels={{ confirm: t('common.confirm'), cancel: t('common.cancel') }}>
        <div className="flex h-dvh overflow-hidden">
          {/* Sidebar — hidden on mobile, toggled via topbar button */}
          <div className="hidden md:block">
            <Sidebar collapsed={collapsed} />
          </div>

          {/* Main area */}
          <div className="flex flex-1 flex-col overflow-hidden">
            <Topbar
              /*
               * One control, two jobs, decided by the viewport rather than by the caller: below
               * `md` the rail is not rendered at all, so "collapse" is meaningless there and the
               * only useful thing the button can do is open the drawer.
               */
              onToggleSidebar={(trigger) => {
                if (window.matchMedia('(min-width: 768px)').matches) {
                  setCollapsed((c) => !c);
                } else {
                  triggerRef.current = trigger;
                  setNavOpen(true);
                }
              }}
              navOpen={navOpen}
              onOpenPalette={() => setPaletteOpen(true)}
              user={user}
              memberships={memberships}
              activeTenantId={activeTenantId}
            />
            {/* Above the content and inside the scroll container's parent, so it stays visible
              rather than scrolling away from someone who needs to keep seeing it. */}
            {impersonating && user && <ImpersonationBanner name={user.name} />}
            {/*
            `relative` is not decoration — it is what keeps the shell from being scrolled off the
            screen.

            An absolutely positioned element resolves against its nearest *positioned* ancestor.
            This `<main>` was static, and so is everything above it up to `<html>`, so anything
            `position: absolute` inside a page escaped all the way to the initial containing block
            and staked out its static position in the **document**, not in this scroll box. The
            document then grew to reach it, and the window gained a scrollbar on a shell that is
            `h-dvh overflow-hidden` and is supposed to have exactly one.

            The everyday source of that is `sr-only`, which is `position: absolute` by necessity —
            the clip technique needs it. So every screen-reader-only line sitting below the fold of
            a long page pushed the document down by its own offset. `Pagination`'s "Page 2 of 2"
            status is one, at the very bottom of the list: `/assessments?page=2` scrolled the whole
            app **2,094px**, `/admin/courses` 2,309px, and the visible symptom is the sidebar and
            topbar sliding up off the screen with empty background underneath.

            It reproduced on 5 of the 50 signed-in routes and looked page-specific, which is why it
            read as a bug in those pages. It was not: `/students` has the same `sr-only` spans and
            never leaked, because its ones happen to land above the fold. The rule is that the
            scroll container must be the containing block — `e2e/no-page-scroll.spec.ts` now
            asserts the document never scrolls vertically, on every route.
          */}
            {/*
            `tabIndex={0}` because this element scrolls: a scrollable region with no focusable
            content inside it cannot be scrolled from a keyboard at all (WCAG 2.1.1, axe's
            `scrollable-region-focusable`). Most pages hide the problem by containing a link or a
            button; a page that is purely text — the learner's fees, for one — does not, which is
            how this surfaced. It is also the skip-link target, so the tab stop is one people
            already expect to land on.
          */}
            <main id="main" tabIndex={0} className="relative flex-1 overflow-y-auto p-6">
              {children}
            </main>
          </div>
        </div>

        {/*
        The mobile navigation drawer. `md:hidden` because above that breakpoint the rail is
        already on screen and a drawer would be a second copy of it.

        Rendered only while open rather than kept mounted and translated off-screen: a hidden
        copy of ~30 links stays in the tab order and in the accessibility tree unless every
        one of them is also managed, and managing them is more code than mounting on demand.
      */}
        {navOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <button
              type="button"
              aria-label={t('shell.closeNav')}
              className="absolute inset-0 bg-black/50"
              onClick={closeNav}
            />
            <div
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label={t('shell.nav')}
              className="absolute inset-y-0 start-0 w-72 max-w-[85vw] overflow-y-auto bg-surface shadow-xl"
            >
              <Sidebar onNavigate={closeNav} />
            </div>
          </div>
        )}

        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

        {/* In the shell so it watches the whole signed-in session, not one page of it. */}
        <IdleWarning />
      </ConfirmProvider>
    </ToastProvider>
  );
}
