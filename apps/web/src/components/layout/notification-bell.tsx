'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { Notification, NotificationList, UnreadCount } from '@akechi/contracts';
import { useNotificationText } from '../../lib/notification-text';
import { Icon } from '../ui/icon';

/**
 * Topbar notification bell (E11.1, live since E11.9).
 *
 * The unread badge is kept current by **long-polling** (ADR 0012): each request says
 * "tell me when the count is no longer N" and the server holds it until that happens or
 * ~25s pass, then the client asks again. The badge therefore updates within a couple of
 * seconds instead of up to a minute, using one held connection instead of a request a
 * minute. A failure falls back to plain polling, so a proxy that buffers or kills held
 * requests degrades to the old behaviour rather than to a dead badge.
 *
 * Clicking a notification marks it read and follows its link; "Mark all read" clears the
 * badge. All data flows through the BFF; the API only ever serves the session's own inbox.
 */

/** Fallback cadence once long-polling has failed — the pre-E11.9 behaviour. */
const FALLBACK_POLL_MS = 60_000;
/** Pause before re-establishing after a failure, so a broken server is not hammered. */
const RETRY_MS = 5_000;
const PAGE = 10;

export function NotificationBell() {
  const t = useTranslations();
  const notificationText = useNotificationText();
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[] | null>(null);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications/unread-count');
      if (!res.ok) return;
      setUnread(((await res.json()) as UnreadCount).unread);
    } catch {
      // Badge polling failures are silent — the popover surfaces errors when opened.
    }
  }, []);

  /**
   * The live loop. `unreadRef` rather than state in the dependency list: the effect must
   * not tear down and re-establish the connection every time the count changes, which is
   * precisely when it changes.
   */
  const unreadRef = useRef(0);
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let fallbackTimer: ReturnType<typeof setInterval> | undefined;

    const loop = async (): Promise<void> => {
      while (!cancelled) {
        try {
          const res = await fetch(`/api/notifications/unread-count?waitFor=${unreadRef.current}`, {
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(String(res.status));
          const { unread: next } = (await res.json()) as UnreadCount;
          if (cancelled) return;
          unreadRef.current = next;
          setUnread(next);
        } catch (err) {
          if (cancelled || (err as Error).name === 'AbortError') return;
          // Long-polling is unavailable (offline, a proxy that will not hold requests).
          // Fall back to the pre-E11.9 cadence rather than retrying in a tight loop.
          retryTimer = setTimeout(() => {
            void refreshCount();
            fallbackTimer = setInterval(() => void refreshCount(), FALLBACK_POLL_MS);
          }, RETRY_MS);
          return;
        }
      }
    };

    void loop();
    // A tab returning to the foreground gets an immediate answer rather than waiting out
    // the current hold — cheap, and it makes the badge feel instant on tab switch.
    const onFocus = () => void refreshCount();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      controller.abort();
      if (retryTimer) clearTimeout(retryTimer);
      if (fallbackTimer) clearInterval(fallbackTimer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshCount]);

  // Keep the ref in step with anything else that changes the count (mark-read, mark-all),
  // so the next long-poll waits on the value the user is actually looking at.
  useEffect(() => {
    unreadRef.current = unread;
  }, [unread]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next) {
      setFailed(false);
      setItems(null);
      try {
        const res = await fetch(`/api/notifications?limit=${PAGE}`);
        if (!res.ok) throw new Error(String(res.status));
        setItems(((await res.json()) as NotificationList).items);
      } catch {
        setFailed(true);
      }
    }
  };

  const openItem = async (item: Notification) => {
    setOpen(false);
    if (!item.readAt) {
      try {
        const res = await fetch(`/api/notifications/${item.id}/read`, { method: 'POST' });
        if (res.ok) setUnread(((await res.json()) as UnreadCount).unread);
      } catch {
        // Navigation still proceeds; the row stays unread for a retry.
      }
    }
    if (item.link) router.push(item.link as Route);
  };

  const markAll = async () => {
    try {
      const res = await fetch('/api/notifications/read-all', { method: 'POST' });
      if (!res.ok) return;
      setUnread(0);
      setItems((prev) => prev?.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) ?? prev);
    } catch {
      // Leave state as-is; the next open refetches.
    }
  };

  const label =
    unread > 0
      ? t('notificationsInbox.bellLabelUnread', { count: unread })
      : t('notificationsInbox.bellLabel');

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="true"
        data-testid="notification-bell"
        className="relative rounded-md p-2 text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <Icon name="Bell" size={18} />
        {unread > 0 && (
          <span
            aria-hidden="true"
            data-testid="notification-badge"
            className="absolute end-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-caption font-semibold leading-none text-white"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label={t('notificationsInbox.title')}
          className="absolute end-0 z-40 mt-1 w-80 overflow-hidden rounded-lg border border-border bg-surface shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-sm font-semibold text-fg">{t('notificationsInbox.title')}</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void markAll()}
                className="rounded px-2 py-1 text-xs text-brand-600 hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {t('notificationsInbox.markAllRead')}
              </button>
            )}
          </div>

          <ul className="max-h-96 overflow-y-auto">
            {items === null && !failed && (
              <li aria-live="polite" className="px-3 py-6 text-center text-sm text-fg-muted">
                {t('notificationsInbox.loading')}
              </li>
            )}
            {failed && (
              <li aria-live="polite" className="px-3 py-6 text-center text-sm text-fg-muted">
                {t('notificationsInbox.error')}
              </li>
            )}
            {items?.length === 0 && (
              <li className="px-3 py-8 text-center">
                <p className="text-sm font-medium text-fg">{t('notificationsInbox.empty')}</p>
                <p className="mt-1 text-xs text-fg-muted">{t('notificationsInbox.emptyHint')}</p>
              </li>
            )}
            {items?.map((item) => {
              const text = notificationText(item);
              return (
                <li key={item.id} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => void openItem(item)}
                    className="flex w-full items-start gap-2 px-3 py-2.5 text-start hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
                  >
                    {!item.readAt && (
                      <span
                        role="img"
                        aria-label={t('notificationsInbox.unreadDot')}
                        className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-600"
                      />
                    )}
                    <span className={`min-w-0 flex-1 ${item.readAt ? 'ps-4' : ''}`}>
                      <span className="block truncate text-sm font-medium text-fg">{text.title}</span>
                      {text.body && <span className="block truncate text-xs text-fg-muted">{text.body}</span>}
                      <span className="block text-xs text-fg-muted">
                        {new Date(item.createdAt).toLocaleString()}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
