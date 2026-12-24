'use client';

import { useCallback, useEffect, useState } from 'react';
import { flush, pendingCompletions, queuedCount } from './offline-queue';

/**
 * The player's view of the offline queue (E9.8): how many writes are waiting, what they claim
 * about lesson completion, and a flush that runs the moment the browser says it is back.
 *
 * `navigator.onLine` is only a hint — it reports a link, not a working route to the API — so it is
 * used to *trigger* a flush, never to decide whether a write is worth attempting. Every write is
 * tried for real first and only queued when it actually fails; a captive portal that reports
 * "online" while swallowing requests therefore still queues correctly.
 */
export function useOfflineQueue(onSynced?: () => void) {
  const [pending, setPending] = useState(0);
  const [overlay, setOverlay] = useState<Record<string, boolean>>({});
  // Start optimistic: rendering an "offline" banner during hydration, before the browser has told
  // us anything, would be a lie on every first paint.
  const [online, setOnline] = useState(true);

  const reread = useCallback(async () => {
    setPending(await queuedCount());
    setOverlay(await pendingCompletions());
  }, []);

  const sync = useCallback(async () => {
    const result = await flush();
    await reread();
    // Only disturb the page when something actually landed — a failed flush must not trigger a
    // refresh that would replace the learner's offline ticks with stale server state.
    if (result.applied > 0) onSynced?.();
    return result;
  }, [reread, onSynced]);

  useEffect(() => {
    setOnline(navigator.onLine);
    void reread();
    // A queue can outlive the tab that made it: flush whatever a previous session left behind.
    void sync();

    const goOnline = () => {
      setOnline(true);
      void sync();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
    // Intentionally mount-only: `sync` and `reread` are recreated on every render, so listing them
    // here would tear down the listeners and re-flush on a loop.
  }, []);

  return { pending, overlay, online, sync, reread };
}
