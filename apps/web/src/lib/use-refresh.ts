'use client';

import { useCallback, useTransition } from 'react';
import { useRouter } from 'next/navigation';

/**
 * `router.refresh()`, with a pending flag that stays true until the new server render arrives.
 *
 * ### The bug this fixes
 *
 * `router.refresh()` returns `void` and cannot be awaited, but it is not synchronous: it asks the
 * server for a fresh render of the current route and swaps it in when that arrives. The pattern it
 * was used in throughout this app was:
 *
 * ```ts
 * setBusy(true);
 * try {
 *   const res = await fetch(url, { method: 'DELETE' });
 *   if (res.ok) router.refresh();   // fire-and-forget
 * } finally {
 *   setBusy(false);                 // runs now — the new data has not arrived
 * }
 * ```
 *
 * `setBusy(false)` runs in the same microtask as the fetch resolving, so **the spinner stops while
 * the screen still shows the old data**. The deleted row is still there. The new record is not. On
 * a fast connection that is a flicker; on a coaching-centre 3G connection it is seconds of a button
 * that has visibly finished and a screen that has visibly not changed.
 *
 * The natural response to that is to press the button again. For a delete, the second request 404s
 * and is merely confusing. **For a create, it makes a second record** — which is how duplicate
 * invoices, duplicate enrolments and duplicate leads get into a database.
 *
 * ### The fix
 *
 * `startTransition` is React's answer, and the piece the App Router is designed around: a
 * `router.refresh()` called inside a transition keeps `isPending` true until the server render has
 * been applied. So `busy || refreshing` covers the whole operation rather than only its first half.
 *
 * ```ts
 * const { refresh, refreshing } = useRefresh();
 * // …
 * if (res.ok) refresh();
 * // …
 * <Button loading={busy || refreshing}>
 * ```
 *
 * ### Why not React Query
 *
 * Because these pages have no client cache to invalidate. Lists are rendered on the server and
 * passed in as props, so the server render *is* the cache, and `router.refresh()` is the
 * invalidation. Adding a second cache in front of it would mean two sources of truth for the same
 * rows and a new class of bug where they disagree.
 *
 * That reasoning covers server-rendered lists only. Whether a genuinely client-fetched surface
 * should use a query cache is left open — see
 * `docs/adr/0015-server-refresh-over-client-cache.md`.
 */
export function useRefresh(): { refresh: () => void; refreshing: boolean } {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();

  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
  }, [router]);

  return { refresh, refreshing };
}
