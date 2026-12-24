'use client';

import { useEffect, useRef, useState } from 'react';
import type { Membership } from '@akechi/contracts';
import { Icon } from '../ui/icon';
import { useRefresh } from '../../lib/use-refresh';

/**
 * Switches the active institute for a multi-tenant user.
 *
 * A single-institute user sees a plain label (no menu — nothing to switch to). Selecting
 * another institute posts to the BFF, which swaps the session cookie to a token scoped to
 * that tenant, then we refresh so every server component re-renders under the new tenant.
 */
export function TenantSwitcher({
  memberships,
  activeTenantId,
}: {
  memberships: Membership[];
  activeTenantId: string;
}) {
  const { refresh, refreshing } = useRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const active = memberships.find((m) => m.tenantId === activeTenantId);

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

  async function switchTo(tenantId: string) {
    if (tenantId === activeTenantId) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/switch-tenant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tenantId }),
      });
      if (res.ok) {
        setOpen(false);
        refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const label = active?.tenantName ?? '—';

  // Nothing to switch between: render a static label, not a dead dropdown.
  if (memberships.length < 2) {
    return (
      <div className="flex items-center gap-2 px-2 text-sm font-medium text-fg">
        <Icon name="Building2" size={16} className="text-fg-muted" />
        <span className="max-w-[10rem] truncate">{label}</span>
      </div>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy || refreshing}
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-fg hover:bg-surface-muted disabled:opacity-60"
      >
        <Icon name="Building2" size={16} className="text-fg-muted" />
        <span className="max-w-[10rem] truncate">{label}</span>
        <Icon name="ChevronDown" size={14} className="text-fg-muted" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute start-0 z-40 mt-2 w-64 overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-lg"
        >
          <p className="px-3 py-1.5 text-xs font-medium uppercase tracking-wide text-fg-muted">
            {label ? 'Institutes' : ''}
          </p>
          {memberships.map((m) => {
            const isActive = m.tenantId === activeTenantId;
            return (
              <button
                key={m.tenantId}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                onClick={() => void switchTo(m.tenantId)}
                className="flex w-full items-center justify-between px-3 py-2 text-sm text-fg hover:bg-surface-muted"
              >
                <span className="truncate">{m.tenantName}</span>
                {isActive && <Icon name="ClipboardCheck" size={15} className="text-brand-600" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
