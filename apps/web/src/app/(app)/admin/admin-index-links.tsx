'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useCan } from '@akechi/ui';

/**
 * The permission filter has to run on the client: grants live in the `PermissionProvider`
 * context that the app shell installs, which is where the sidebar reads them too. Same source,
 * same answer — the index cannot advertise a section the sidebar hides.
 */
export function AdminIndexLinks({
  items,
}: {
  items: { key: string; href: string; label: string; permission: string | null }[];
}) {
  const { can } = useCan();
  const visible = items.filter((item) => item.permission === null || can(item.permission));

  return (
    <ul className="space-y-2">
      {visible.map((item) => (
        <li key={item.key}>
          <Link
            href={item.href as Route}
            className="flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3 text-sm font-medium text-fg hover:border-brand"
          >
            {item.label}
            <span aria-hidden="true" className="text-fg-muted">
              →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
