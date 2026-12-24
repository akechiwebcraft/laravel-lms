'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { SavedSearch } from '@akechi/contracts';
import { Button, useCan, useConfirm } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';

/**
 * Manage saved searches (E10.5).
 *
 * The palette is where a saved search is *created and used*; this is where it is renamed,
 * shared, or thrown away — deliberately not in the palette, where a stray click would delete
 * something while the user was mid-search.
 *
 * Only the caller's own searches are editable. The server decides that (`isMine`) and enforces
 * it; the controls here follow the flag rather than re-deriving it, so a shared search from a
 * colleague is listed and runnable but has no edit or delete affordance at all.
 */
export function SavedSearchesPanel({ initial }: { initial: SavedSearch[] }) {
  const t = useTranslations('savedSearches');
  const tc = useTranslations('common');
  const { can } = useCan();
  const confirm = useConfirm();
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const canUpdate = can('search.saved.update');
  const canDelete = can('search.saved.delete');

  async function patch(id: string, body: Record<string, unknown>) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/saved-searches/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError((await problemMessage(res)) || t('saveError'));
        return;
      }
      const updated = (await res.json()) as SavedSearch;
      setItems((prev) => prev.map((s) => (s.id === id ? updated : s)));
      setEditing(null);
    } catch {
      setError(t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    const ok = await confirm({
      // The name comes from the list rather than the caller: every one of these rows looks the
      // same in a browser dialog, and "Delete this saved search?" is the same sentence for all
      // of them.
      title: t('removeTitle', { name: items.find((s) => s.id === id)?.name ?? '' }),
      description: t('removeConfirm'),
      confirmLabel: t('remove'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/saved-searches/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        setError(t('saveError'));
        return;
      }
      setItems((prev) => prev.filter((s) => s.id !== id));
    } catch {
      setError(t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      aria-labelledby="saved-searches-heading"
      className="rounded-lg border border-border bg-surface p-4"
    >
      <h2 id="saved-searches-heading" className="text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mt-1 text-xs text-fg-muted">{t('subtitle')}</p>

      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      )}

      {items.length === 0 ? (
        <div className="mt-3 rounded-md border border-dashed border-border px-3 py-6 text-center">
          <p className="text-sm text-fg-muted">{t('empty')}</p>
          <p className="mt-1 text-xs text-fg-muted">{t('emptyHint')}</p>
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((s) => (
            <li
              key={s.id}
              data-testid={`saved-search-${s.id}`}
              className="rounded-md border border-border px-3 py-2"
            >
              {editing === s.id ? (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void patch(s.id, { name: editName });
                  }}
                >
                  <label htmlFor={`rename-${s.id}`} className="sr-only">
                    {t('renameLabel')}
                  </label>
                  <input
                    id={`rename-${s.id}`}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-sm text-fg focus:outline-none focus:ring-1 focus:ring-brand-600"
                  />
                  <Button size="sm" type="submit" loading={busy === s.id}>
                    {t('save')}
                  </Button>
                  <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(null)}>
                    {t('cancel')}
                  </Button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Icon name="Search" size={14} className="shrink-0 text-fg-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-fg">{s.name}</span>
                    <span className="block truncate text-xs text-fg-muted">
                      {s.ownerName ? t('sharedBy', { name: s.ownerName, query: s.query }) : s.query}
                    </span>
                  </span>

                  {s.isMine && canUpdate ? (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={s.visibility === 'SHARED'}
                      data-testid={`share-${s.id}`}
                      disabled={busy === s.id}
                      onClick={() =>
                        void patch(s.id, { visibility: s.visibility === 'SHARED' ? 'PRIVATE' : 'SHARED' })
                      }
                      className="shrink-0 rounded border border-border px-2 py-1.5 text-xs text-fg disabled:opacity-50"
                    >
                      {s.visibility === 'SHARED' ? t('shared') : t('private')}
                    </button>
                  ) : (
                    <span className="shrink-0 rounded border border-border px-2 py-1.5 text-xs text-fg-muted">
                      {s.visibility === 'SHARED' ? t('shared') : t('private')}
                    </span>
                  )}

                  {s.isMine && canUpdate && (
                    <button
                      type="button"
                      aria-label={t('rename')}
                      disabled={busy === s.id}
                      onClick={() => {
                        setEditing(s.id);
                        setEditName(s.name);
                      }}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-fg disabled:opacity-50"
                    >
                      <Icon name="FileEdit" size={14} />
                    </button>
                  )}
                  {s.isMine && canDelete && (
                    <button
                      type="button"
                      aria-label={t('remove')}
                      data-testid={`delete-${s.id}`}
                      disabled={busy === s.id}
                      onClick={() => void remove(s.id)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger-text disabled:opacity-50"
                    >
                      <Icon name="Trash2" size={14} />
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
