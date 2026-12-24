'use client';

import { useEffect, useRef, useState } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Icon } from '../ui/icon';

export interface SessionUser {
  name: string;
  email: string;
}

function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Account menu in the topbar.
 *
 * `user` comes from the BFF session (`/api/session`). While that route is still a
 * stub returning no user, the menu renders a "Sign in" affordance instead of a
 * fabricated identity — honest empty state (CLAUDE.md rule 16), wired for real the
 * moment the session route returns a profile.
 */
export function UserMenu({ user }: { user: SessionUser | null }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) {
    return (
      <Link
        href="/login"
        className="rounded-md px-3 py-1.5 text-sm font-medium text-brand-600 hover:bg-surface-muted"
      >
        {t('auth.signIn')}
      </Link>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={user.name}
        className="flex items-center gap-2 rounded-full p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand-600">
          {initials(user.name)}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute end-0 z-40 mt-2 w-56 overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-lg"
        >
          <div className="border-b border-border px-3 py-2">
            <p className="truncate text-sm font-medium text-fg">{user.name}</p>
            <p className="truncate text-xs text-fg-muted">{user.email}</p>
          </div>
          <MenuLink href="/profile" icon="User" label={t('userMenu.profile')} onSelect={() => setOpen(false)} />
          <MenuLink href="/settings" icon="Settings" label={t('userMenu.settings')} onSelect={() => setOpen(false)} />
          <div className="my-1 border-t border-border" />
          {/* A plain anchor, not <Link>: signing out must be a full page load so the client
              router cache and React Query state of the signed-in user are thrown away, and a
              soft navigation into the (auth) group did not reliably reach the page at all. */}
          <a
            href="/logout"
            role="menuitem"
            className="flex items-center gap-3 px-3 py-2 text-sm text-danger-text hover:bg-surface-muted"
          >
            <Icon name="LogOut" size={16} />
            {t('auth.signOut')}
          </a>
        </div>
      )}
    </div>
  );
}

function MenuLink({
  href,
  icon,
  label,
  onSelect,
}: {
  href: string;
  icon: string;
  label: string;
  onSelect: () => void;
}) {
  return (
    <Link
      href={href as Route}
      onClick={onSelect}
      role="menuitem"
      className="flex items-center gap-3 px-3 py-2 text-sm text-fg hover:bg-surface-muted"
    >
      <Icon name={icon} size={16} className="text-fg-muted" />
      {label}
    </Link>
  );
}
