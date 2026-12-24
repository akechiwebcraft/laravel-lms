'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@akechi/ui';
import { IDLE_LIMIT_SECONDS } from '../../lib/server/session-codec';

/** How long before the deadline to warn. Two minutes is enough to finish a sentence and act. */
const WARN_BEFORE_SECONDS = 120;
/** How often to re-check. The countdown only needs whole seconds. */
const TICK_MS = 1_000;

/**
 * Tell someone their session is about to end, before it does.
 *
 * The server enforces the idle limit (`middleware.ts`); this is the humane half of it. Without a
 * warning the first sign of a timeout is a redirect to the sign-in page taking a half-written
 * assignment, a marking session or a filled-in form with it — which teaches people that the
 * product loses work, and is a far worse experience than the timeout itself.
 *
 * **The countdown is a rendering, not the rule** — the same discipline as the assessment
 * sitting's clock. The server decides; this only predicts, from the same constant, so a browser
 * clock that is minutes out shows a wrong number for at most one interaction rather than keeping
 * a session alive that the server has already ended.
 *
 * "Stay signed in" makes a real request. Its only job is to be *activity*, which the middleware
 * records — so the button cannot claim to have extended anything it did not.
 */
export function IdleWarning() {
  const t = useTranslations('auth');
  const tc = useTranslations('common');
  const [remaining, setRemaining] = useState<number | null>(null);
  const [extending, setExtending] = useState(false);
  /** Unix ms of the last activity this tab saw. */
  const lastActivity = useRef(Date.now());

  const markActive = useCallback(() => {
    lastActivity.current = Date.now();
    setRemaining(null);
  }, []);

  /*
   * What counts as activity.
   *
   * Deliberately the same events a person generates, and deliberately NOT scroll or mousemove:
   * a phone in a pocket and a cat on a keyboard both produce those, and an idle timeout that
   * any stray movement resets is not enforcing anything. `visibilitychange` is included because
   * returning to a tab is a genuine act of attention.
   *
   * `passive` and `capture` so this never interferes with anything downstream, and one listener
   * per event rather than a wrapper component, because this must observe the whole document.
   */
  useEffect(() => {
    const events: (keyof DocumentEventMap)[] = ['keydown', 'pointerdown', 'visibilitychange'];
    const onEvent = () => {
      if (document.visibilityState === 'hidden') return;
      markActive();
    };
    events.forEach((event) => document.addEventListener(event, onEvent, { passive: true, capture: true }));
    return () => events.forEach((event) => document.removeEventListener(event, onEvent, { capture: true }));
  }, [markActive]);

  useEffect(() => {
    const timer = setInterval(() => {
      const idleFor = Math.floor((Date.now() - lastActivity.current) / 1000);
      const left = IDLE_LIMIT_SECONDS - idleFor;

      if (left > WARN_BEFORE_SECONDS) {
        // Only clear when something is showing — setting state every second would re-render the
        // whole shell once a second for the entire session.
        setRemaining((current) => (current === null ? current : null));
        return;
      }

      /*
       * Past the deadline: reload rather than redirect.
       *
       * A plain reload goes through the middleware, which is the thing that actually decides —
       * so if the server disagrees (another tab kept the session alive, and the cookie is
       * shared) the page simply carries on. Redirecting to /login from here would sign someone
       * out on this tab's opinion alone.
       */
      if (left <= 0) {
        window.location.reload();
        return;
      }

      setRemaining(left);
    }, TICK_MS);

    return () => clearInterval(timer);
  }, []);

  async function extend() {
    setExtending(true);
    try {
      // Any authenticated request is activity as far as the middleware is concerned; this one is
      // the cheapest, and its response also tells us whether the session is still real.
      const res = await fetch('/api/session', { cache: 'no-store' });
      if (!res.ok) {
        window.location.reload();
        return;
      }
      markActive();
    } catch {
      // Offline. Leave the warning up: the session is still counting down on the server, and
      // pretending otherwise is the one thing this component must not do.
    } finally {
      setExtending(false);
    }
  }

  if (remaining === null) return null;

  return (
    <ConfirmDialog
      open
      onCancel={() => {
        // Signing out now is the honest second option — the alternative is waiting to be
        // signed out, which is what they are trying to avoid.
        window.location.assign('/logout');
      }}
      onConfirm={() => void extend()}
      title={t('idleWarningTitle')}
      description={t('idleWarningBody', { seconds: remaining })}
      confirmLabel={t('staySignedIn')}
      cancelLabel={tc('signOutNow')}
      loading={extending}
    />
  );
}
