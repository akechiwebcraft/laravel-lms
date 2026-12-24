'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

/**
 * A permanent, unmissable notice that this is a support session, not your own.
 *
 * This is not decoration — it is the control that makes impersonation safe to offer. A session
 * that looks identical to a real one is how somebody takes an action believing they are
 * themselves, and every action here is recorded against *both* people.
 *
 * "Stop" signs out, and the button says so. That is the honest consequence of the single-cookie
 * design: the impersonation replaced the administrator's own session, so ending it cannot restore
 * something that is no longer held.
 */
export function ImpersonationBanner({ name }: { name: string }) {
  const t = useTranslations('impersonation');
  const [busy, setBusy] = useState(false);

  async function stop() {
    setBusy(true);
    // Through the BFF so the httpOnly cookie is cleared server-side; then a full navigation
    // rather than a router push, so no stale server-rendered page survives the sign-out.
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    window.location.href = '/login';
  }

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-2 text-sm"
      style={{ backgroundColor: 'color-mix(in srgb, var(--warning) 14%, transparent)' }}
    >
      <p className="text-fg">
        <strong className="font-semibold">{t('viewingAs', { name })}</strong>{' '}
        <span className="text-fg-muted">{t('recorded')}</span>
      </p>
      <button
        type="button"
        onClick={() => void stop()}
        disabled={busy}
        className="shrink-0 rounded-md border border-border bg-surface px-3 py-1.5 font-medium text-fg hover:bg-surface-muted disabled:opacity-60"
      >
        {busy ? t('stopping') : t('stopAndSignOut')}
      </button>
    </div>
  );
}
