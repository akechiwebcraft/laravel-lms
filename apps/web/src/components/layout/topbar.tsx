'use client';

import { useTranslations } from 'next-intl';
import type { Membership } from '@akechi/contracts';
import { Icon } from '../ui/icon';
import { ThemeToggle } from '../theme/theme-toggle';
import { UserMenu, type SessionUser } from './user-menu';
import { TenantSwitcher } from './tenant-switcher';
import { NotificationBell } from './notification-bell';

/**
 * Top bar: sidebar toggle, tenant switcher, a search button that opens the command
 * palette, theme toggle, and the account menu.
 */
export function Topbar({
  onToggleSidebar,
  navOpen = false,
  onOpenPalette,
  user,
  memberships = [],
  activeTenantId,
}: {
  /**
   * Receives the button element so the shell can hand focus back to it when the mobile
   * drawer closes. Passing the node beats a shared ref here — the shell owns the drawer but
   * does not own this button, and reaching into another component's DOM to find it again is
   * the kind of coupling that breaks the next time this header is rearranged.
   */
  onToggleSidebar: (trigger: HTMLElement) => void;
  /** Drives `aria-expanded` — below `md` this button is a disclosure, not a toggle. */
  navOpen?: boolean;
  onOpenPalette: () => void;
  user: SessionUser | null;
  memberships?: Membership[];
  activeTenantId?: string;
}) {
  const t = useTranslations();

  return (
    <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={(e) => onToggleSidebar(e.currentTarget)}
          className="rounded-md p-2 text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          aria-label={t('shell.toggleSidebar')}
          aria-expanded={navOpen}
        >
          <Icon name="Menu" size={20} />
        </button>

        {activeTenantId && <TenantSwitcher memberships={memberships} activeTenantId={activeTenantId} />}

        {/* Search opens the command palette — the input is the palette trigger, not a
            separate search box, so there is one search surface. */}
        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden items-center gap-2 rounded-md border border-border bg-surface-bg py-2 ps-2.5 pe-2 text-sm text-fg-muted hover:border-brand md:flex"
          aria-label={t('palette.open')}
        >
          <Icon name="Search" size={16} />
          <span className="w-40 text-start">{t('common.search')}</span>
          <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 text-xs">⌘K</kbd>
        </button>
      </div>

      <div className="flex items-center gap-1">
        {/* Search icon for small screens */}
        <button
          type="button"
          onClick={onOpenPalette}
          className="rounded-md p-2 text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
          aria-label={t('palette.open')}
        >
          <Icon name="Search" size={18} />
        </button>
        <NotificationBell />
        <ThemeToggle />
        <UserMenu user={user} />
      </div>
    </header>
  );
}
