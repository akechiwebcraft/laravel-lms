'use client';

import { useEffect } from 'react';

/**
 * Register the service worker (E28).
 *
 * Production only. In development the worker would sit between the browser and the dev server's
 * navigations, which is the fastest way to spend an afternoon debugging a page that was cached
 * three edits ago — and there is nothing to gain, since the only thing it caches is the offline
 * page.
 *
 * A failed registration is swallowed deliberately. The worker is an improvement to a page that
 * works without it; a console error on every load for a browser that does not support it, or a
 * context that is not secure, would be noise about nothing.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;

    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    };

    // After load, so registering never competes with the first render for bandwidth.
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });

    return () => window.removeEventListener('load', register);
  }, []);

  return null;
}
