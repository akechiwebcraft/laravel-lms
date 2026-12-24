'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';

/**
 * Sign out.
 *
 * The account menu and the idle warning both send the browser here. The BFF logout route only
 * answers POST — a GET that ends a session can be triggered by any cross-site link or image — so
 * this page makes the POST and then leaves for /login. The cookie is cleared by the route even
 * when the API revoke fails, so /login is the right destination whatever the response.
 */
export default function LogoutPage() {
  const t = useTranslations('auth');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/logout', { method: 'POST' })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) window.location.replace('/login');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <p role="status" aria-live="polite" className="text-center text-sm text-fg-muted">
      {t('signingOut')}
    </p>
  );
}
