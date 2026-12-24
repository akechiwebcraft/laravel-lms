'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button, controlClass } from '@akechi/ui';

/**
 * The directory's search box. A real form with a submit, not a debounced keystroke listener:
 * the query lives in the URL so the result is linkable and the back button behaves, and a
 * URL that changes on every keypress fills the history with noise.
 */
export function MemberSearch({ initialQuery }: { initialQuery: string }) {
  const t = useTranslations('members');
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = query.trim();
        router.push(trimmed ? `/admin/users?q=${encodeURIComponent(trimmed)}` : '/admin/users');
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <label htmlFor="member-search" className="block text-sm font-medium text-fg">
          {t('searchLabel')}
        </label>
        <input
          id="member-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className={controlClass('md', 'w-full')}
        />
      </div>
      <Button type="submit" variant="secondary">
        {t('search')}
      </Button>
    </form>
  );
}
