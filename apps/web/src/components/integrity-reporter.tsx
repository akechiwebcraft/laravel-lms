'use client';

import { useEffect, useRef } from 'react';
import type { AttemptEventKind } from '@akechi/contracts';

/** How often a batch is sent. Long enough that a flurry of tab switches is one request. */
const FLUSH_MS = 15_000;

/**
 * Report what the browser sees during a sitting (E28).
 *
 * Mounted on the attempt screen while a sitting is in progress. It watches four things a browser
 * can honestly observe — focus, blur, paste, copy — batches them, and posts them through the BFF.
 *
 * Three deliberate properties:
 *
 *  - **It never blocks anything.** No event prevents a paste, ends the sitting or warns the
 *    candidate. The signals go to a human marker, who decides what they mean.
 *  - **A failed send is dropped, not retried forever.** These are supporting signals; a queue that
 *    grew across a two-hour paper on a bad connection would cost the candidate the memory their
 *    exam is running in.
 *  - **The screen tells the candidate it is happening.** The attempt page says so in words — a
 *    silent observer during an exam is the kind of thing that should never be a surprise.
 */
export function IntegrityReporter({ attemptId, active }: { attemptId: string; active: boolean }) {
  const pending = useRef<{ kind: AttemptEventKind; occurredAt: string }[]>([]);

  useEffect(() => {
    if (!active) return;

    const record = (kind: AttemptEventKind) => {
      // Bounded: a page left open overnight must not accumulate a megabyte of blur events.
      if (pending.current.length >= 50) return;
      pending.current.push({ kind, occurredAt: new Date().toISOString() });
    };

    const onBlur = () => record('BLURRED');
    const onFocus = () => record('FOCUSED');
    const onPaste = () => record('PASTED');
    const onCopy = () => record('COPIED');
    const onFullscreen = () => {
      if (!document.fullscreenElement) record('FULLSCREEN_EXITED');
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('paste', onPaste);
    document.addEventListener('copy', onCopy);
    document.addEventListener('fullscreenchange', onFullscreen);

    const flush = () => {
      const batch = pending.current;
      if (batch.length === 0) return;
      pending.current = [];
      void fetch(`/api/assess/attempts/${attemptId}/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: batch }),
        keepalive: true,
      }).catch(() => undefined);
    };

    const timer = window.setInterval(flush, FLUSH_MS);

    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.clearInterval(timer);
      // One last send on the way out: `keepalive` is what lets it survive the navigation, and a
      // sitting's last few events are the ones a marker is most likely to ask about.
      flush();
    };
  }, [attemptId, active]);

  return null;
}
