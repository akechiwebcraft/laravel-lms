'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type {
  SavedSearch,
  SearchResponse,
  SearchResult,
  Suggestion,
  SuggestResponse,
} from '@akechi/contracts';
import { useCan } from '@akechi/ui';
import { Icon } from './ui/icon';
import { flattenNav, filterCommands, type Command } from '../lib/nav-commands';

/**
 * Global command palette (⌘K / Ctrl-K).
 *
 * Two result sources share one keyboard-driven list:
 * - navigation destinations the user is permitted to reach (same `useCan` gate as
 *   the sidebar), filtered as you type;
 * - live tenant search (E10): courses and lessons from `GET /api/search`, debounced,
 *   permission-trimmed by the API (staff see drafts, learners only their enrolled
 *   published courses). The response's `scope` picks the deep link — admin course
 *   page for staff, the learner player otherwise.
 *
 * Open/close is controlled by the parent (AppShell owns the shortcut) so the
 * trigger in the topbar and the ⌘K listener share one state.
 */

type Item =
  | { kind: 'nav'; key: string; command: Command }
  | { kind: 'search'; key: string; result: SearchResult; href: string }
  /** A saved search (E10.5) or a typeahead completion (E10.4): both *fill the box*, not navigate. */
  | { kind: 'query'; key: string; text: string; label: string; icon: 'Search' | ResultIcon };

type ResultIcon = 'BookOpen' | 'FileText' | 'Users' | 'Table';

const MIN_QUERY = 2;

/**
 * Where a hit opens (E10.5).
 *
 * A person goes to the people directory rather than to a course — they belong to none, which is
 * why the API sends `courseId: null` for them rather than an id that would land the reader
 * somewhere plausible and wrong. A batch opens the course it belongs to, which is where its
 * roster is.
 */
function hrefFor(result: SearchResult, courseBase: string): string {
  if (result.type === 'person') return `/admin/users?q=${encodeURIComponent(result.title)}`;
  return `${courseBase}/${result.courseId ?? ''}`;
}

/** The icon a hit carries, so the four kinds are distinguishable at a glance. */
function iconFor(type: SearchResult['type']): ResultIcon {
  if (type === 'course') return 'BookOpen';
  if (type === 'person') return 'Users';
  if (type === 'batch') return 'Table';
  return 'FileText';
}

const DEBOUNCE_MS = 250;
/** Suggestions only fill the gap below the search floor; above it, real results are better. */
const SUGGEST_DEBOUNCE_MS = 150;

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations();
  const router = useRouter();
  const { can } = useCan();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [saved, setSaved] = useState<SavedSearch[]>([]);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const saveNameRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const canSave = can('search.saved.create');
  const canListSaved = can('search.saved.view');

  const all = useMemo(() => flattenNav(), []);
  const commands = useMemo(() => filterCommands(all, query, can, (key) => t(key)), [all, query, can, t]);

  // Debounced live search once the query is long enough. Aborted on every keystroke
  // and on close so a slow response never overwrites a newer one.
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < MIN_QUERY) {
      setRemote(null);
      setSearching(false);
      setSearchFailed(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    setSearchFailed(false);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(String(res.status));
          setRemote((await res.json()) as SearchResponse);
          setSearching(false);
        } catch (err) {
          if ((err as Error).name === 'AbortError') return;
          setRemote(null);
          setSearching(false);
          setSearchFailed(true);
        }
      })();
    }, DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [open, query]);

  /**
   * Typeahead (E10.4) — only *below* the search floor. Between one character and two, search
   * refuses to run and the palette would otherwise show nothing at all; suggestions turn that
   * dead zone into a way to reach a real query. Above the floor, results beat completions, so
   * this deliberately stops.
   */
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length === 0 || q.length >= MIN_QUERY) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(q)}`, {
            signal: controller.signal,
          });
          if (!res.ok) return;
          setSuggestions(((await res.json()) as SuggestResponse).suggestions);
        } catch {
          // A typeahead is a convenience; its failure must never be an error state.
        }
      })();
    }, SUGGEST_DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [open, query]);

  /** Saved searches (E10.5), loaded once per opening — they change rarely. */
  const loadSaved = useCallback(async () => {
    if (!canListSaved) return;
    try {
      const res = await fetch('/api/saved-searches');
      if (!res.ok) return;
      setSaved((await res.json()) as SavedSearch[]);
    } catch {
      // The palette works without them.
    }
  }, [canListSaved]);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    // Saved searches lead when the box is empty: an empty palette is the moment a person is
    // most likely reaching for something they saved earlier.
    if (query.trim().length === 0) {
      for (const s of saved) {
        out.push({
          kind: 'query',
          key: `saved-${s.id}`,
          text: s.query,
          label: s.ownerName ? `${s.name} · ${s.ownerName}` : s.name,
          icon: 'Search',
        });
      }
    }
    for (const s of suggestions) {
      out.push({
        kind: 'query',
        key: `suggest-${s.type}-${s.text}`,
        text: s.text,
        label: s.text,
        icon: iconFor(s.type),
      });
    }
    out.push(...commands.map<Item>((command) => ({ kind: 'nav', key: `nav-${command.key}`, command })));
    if (remote) {
      const base = remote.scope === 'staff' ? '/admin/courses' : '/learn/courses';
      for (const result of remote.results) {
        out.push({
          kind: 'search',
          key: `search-${result.type}-${result.id}`,
          result,
          href: hrefFor(result, base),
        });
      }
    }
    return out;
  }, [commands, remote, saved, suggestions, query]);

  /**
   * Whatever had focus when the palette opened, so it can be handed back.
   *
   * This is deliberately *not* a `<Dialog>` — it is a combobox, with `aria-activedescendant`,
   * arrow-key navigation and an Escape that sometimes cancels an inner naming step rather than
   * the palette. Wrapping it in the generic dialog would fight all three. But it was missing the
   * one part of the contract that has nothing to do with any of that: ⌘K is reachable from
   * anywhere, including the middle of a long form, and dismissing with Escape dropped focus at
   * the top of the document — so escaping the palette cost a keyboard user their place in the
   * form they were filling in.
   */
  const returnTo = useRef<HTMLElement | null>(null);
  /**
   * Set by `go()` just before it closes, because the two ways out want opposite things.
   *
   * Dismissing (Escape, backdrop) should put focus back where it was — the palette was an
   * interruption and the user is returning to what they were doing. Navigating should not: the
   * page has changed, and dragging focus back to a control on the page they just left is worse
   * than leaving it alone. Checking `document.activeElement` cannot tell these apart, since both
   * end with focus on `<body>`.
   */
  const navigated = useRef(false);

  // Reset transient state whenever the palette opens, and focus the input.
  useEffect(() => {
    if (open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      navigated.current = false;
      setQuery('');
      setActive(0);
      setSavingName(null);
      setSavedError(null);
      void loadSaved();
      const id = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
    const target = returnTo.current;
    returnTo.current = null;
    // Queued rather than immediate: the palette has not unmounted yet, and focusing the trigger
    // while a descendant still holds focus lets the browser move it straight back.
    if (target && !navigated.current) queueMicrotask(() => target.focus());
  }, [open, loadSaved]);

  // Keep the active index in range as results shrink.
  useEffect(() => {
    setActive((a) => Math.min(a, Math.max(0, items.length - 1)));
  }, [items.length]);

  const go = useCallback(
    (item: Item | undefined) => {
      if (!item) return;
      // A saved search or a suggestion is a *query*, not a destination: it fills the box and
      // the palette stays open so the results can arrive. Closing here would make choosing a
      // saved search feel like it did nothing.
      if (item.kind === 'query') {
        setQuery(item.text);
        setActive(0);
        inputRef.current?.focus();
        return;
      }
      navigated.current = true;
      onClose();
      // Nav hrefs are validated at the registry, not against generated route types
      // (many are future pages), so cast past `typedRoutes` here.
      const href = item.kind === 'nav' ? item.command.href : item.href;
      router.push(href as Route);
    },
    [onClose, router],
  );

  /** Save the current query under a name (E10.5). Private — sharing is a deliberate second act. */
  const saveCurrent = useCallback(
    async (name: string) => {
      const q = query.trim();
      if (!name.trim() || q.length < MIN_QUERY) return;
      setSavedError(null);
      try {
        const res = await fetch('/api/saved-searches', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: name.trim(), query: q, visibility: 'PRIVATE' }),
        });
        if (!res.ok) {
          setSavedError(((await res.json()) as { error?: string }).error ?? t('palette.saveFailed'));
          return;
        }
        setSavingName(null);
        await loadSaved();
      } catch {
        setSavedError(t('palette.saveFailed'));
      }
    },
    [query, loadSaved, t],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (items.length ? (a + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (items.length ? (a - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(items[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  // Scroll the active row into view.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const statusBadge = (status: SearchResult['courseStatus']) => {
    if (status === 'DRAFT') return t('palette.draftBadge');
    if (status === 'IN_REVIEW') return t('palette.inReviewBadge');
    if (status === 'ARCHIVED') return t('palette.archivedBadge');
    return null;
  };

  // Group boundaries for headings: saved, suggestions, nav, course results, lesson results.
  const firstOf = (pred: (item: Item) => boolean) => items.findIndex(pred);
  const firstSaved = firstOf((i) => i.kind === 'query' && i.key.startsWith('saved-'));
  const firstSuggestion = firstOf((i) => i.kind === 'query' && i.key.startsWith('suggest-'));
  const firstNav = firstOf((i) => i.kind === 'nav');
  const firstCourse = firstOf((i) => i.kind === 'search' && i.result.type === 'course');
  const firstLesson = firstOf((i) => i.kind === 'search' && i.result.type === 'lesson');

  const showEmpty = items.length === 0 && !searching && !searchFailed;
  // Offering "save this search" for a query that search itself would refuse is a dead end.
  const canOfferSave = canSave && query.trim().length >= MIN_QUERY;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[10vh]"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.title')}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        {/* Search input */}
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Icon name="Search" size={18} className="shrink-0 text-fg-muted" />
          {/*
            The input needs its own name. It had only a placeholder, and a placeholder is not an
            accessible name — it is unreliably exposed and it disappears the moment you type, so
            the product's primary search surface announced itself as "combobox" and nothing else.
            The dialog's `aria-label` does not cover it: that names the container, not the control.

            `aria-expanded` was the literal string "true", so it could never be anything else. It
            now follows whether the listbox actually has options, which is what the attribute
            means — otherwise a search with no matches is announced as an expanded list of nothing.
          */}
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={t('palette.searchLabel')}
            aria-expanded={items.length > 0}
            aria-controls="command-list"
            aria-activedescendant={items[active] ? `command-${items[active].key}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('palette.placeholder')}
            className="h-12 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-muted focus:outline-none"
          />
          <kbd className="hidden rounded border border-border px-1.5 py-0.5 text-xs text-fg-muted sm:inline">
            Esc
          </kbd>
        </div>

        {/*
          Status lives OUTSIDE the listbox. A `role="listbox"` may only contain options, and a
          `role="presentation"` row inside it fails WCAG's aria-required-children — the element
          loses its own role and its text becomes an illegal direct child of the list. Keeping
          "no results" / "searching" / "error" as siblings also lets them be a live region
          without the list announcing every keystroke.
        */}
        {(showEmpty || (items.length === 0 && (searching || searchFailed))) && (
          <p aria-live="polite" className="px-3 py-6 text-center text-sm text-fg-muted">
            {showEmpty
              ? t('common.noResults')
              : searching
                ? t('palette.searching')
                : t('palette.searchError')}
          </p>
        )}

        {/* Results */}
        <ul
          id="command-list"
          ref={listRef}
          role="listbox"
          aria-label={t('palette.resultsLabel')}
          className="max-h-80 overflow-y-auto p-2"
        >
          {items.map((item, i) => {
            const heading =
              i === firstSaved
                ? t('palette.savedHeading')
                : i === firstSuggestion
                  ? t('palette.suggestionsHeading')
                  : i === firstNav && (firstCourse >= 0 || firstLesson >= 0)
                    ? t('palette.pagesHeading')
                    : i === firstCourse
                      ? t('palette.coursesHeading')
                      : i === firstLesson
                        ? t('palette.lessonsHeading')
                        : null;
            return (
              <li key={item.key} role="presentation">
                {heading && (
                  <div
                    aria-hidden="true"
                    className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-fg-muted"
                  >
                    {heading}
                  </div>
                )}
                <button
                  type="button"
                  id={`command-${item.key}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(item)}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm ${
                    i === active ? 'bg-brand-soft text-brand-600' : 'text-fg'
                  }`}
                >
                  {item.kind === 'query' ? (
                    <>
                      <Icon name={item.icon} size={16} className="shrink-0 text-fg-muted" />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    </>
                  ) : item.kind === 'nav' ? (
                    <>
                      <Icon name={item.command.icon} size={16} className="shrink-0 text-fg-muted" />
                      <span className="flex-1">
                        {item.command.parentLabelKey && (
                          <span className={i === active ? 'text-brand-600' : 'text-fg-muted'}>
                            {t(item.command.parentLabelKey)} /{' '}
                          </span>
                        )}
                        {t(item.command.labelKey)}
                      </span>
                    </>
                  ) : (
                    <>
                      <Icon name={iconFor(item.result.type)} size={16} className="shrink-0 text-fg-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{item.result.title}</span>
                        {/* Secondary text switches to brand-600 on the active row: the muted
                          grey misses AA (4.5:1) against the brand-soft highlight at 12px. */}
                        {item.result.subtitle && (
                          <span
                            className={`block truncate text-xs ${
                              i === active ? 'text-brand-600' : 'text-fg-muted'
                            }`}
                          >
                            {item.result.subtitle}
                          </span>
                        )}
                      </span>
                      {statusBadge(item.result.courseStatus) && (
                        <span
                          className={`shrink-0 rounded border border-border px-1.5 py-0.5 text-xs ${
                            i === active ? 'text-brand-600' : 'text-fg-muted'
                          }`}
                        >
                          {statusBadge(item.result.courseStatus)}
                        </span>
                      )}
                    </>
                  )}
                  {i === active && (
                    <Icon name="CornerDownLeft" size={14} className="shrink-0 text-fg-muted" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        {/*
          Save this search (E10.5). A footer rather than a list row: it is an action *about*
          the query, not one of the things the arrow keys are walking through, and mixing it
          into the list would make Enter ambiguous at exactly the moment the user is typing.
        */}
        {canOfferSave && (
          <div className="border-t border-border p-2">
            {savingName === null ? (
              <button
                type="button"
                data-testid="palette-save-search"
                onClick={() => {
                  setSavingName(query.trim());
                  requestAnimationFrame(() => saveNameRef.current?.select());
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-start text-sm text-fg"
              >
                <Icon name="Plus" size={16} className="shrink-0 text-fg-muted" />
                {t('palette.saveThisSearch')}
              </button>
            ) : (
              <form
                className="flex items-center gap-2 px-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveCurrent(savingName);
                }}
              >
                <label htmlFor="saved-search-name" className="sr-only">
                  {t('palette.saveNameLabel')}
                </label>
                <input
                  id="saved-search-name"
                  ref={saveNameRef}
                  value={savingName}
                  onChange={(e) => setSavingName(e.target.value)}
                  // Escape here cancels naming, not the palette — the outer handler would
                  // otherwise throw away the query the user is in the middle of saving.
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setSavingName(null);
                    }
                  }}
                  placeholder={t('palette.saveNamePlaceholder')}
                  className="h-9 flex-1 rounded-md border border-border bg-transparent px-2 text-sm text-fg focus:outline-none focus:ring-1 focus:ring-brand-600"
                />
                <button
                  type="submit"
                  data-testid="palette-save-confirm"
                  className="h-9 rounded-md border border-border px-3 text-sm text-fg"
                >
                  {t('palette.save')}
                </button>
              </form>
            )}
            {savedError && (
              <p role="alert" className="px-3 pt-1 text-xs text-danger-text">
                {savedError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
