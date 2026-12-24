'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  DigestFrequency,
  NotificationChannel,
  NotificationPreferences,
  NotifiableKind,
} from '@akechi/contracts';
import { controlClass } from '@akechi/ui';

const FREQUENCIES: DigestFrequency[] = ['IMMEDIATE', 'DAILY', 'WEEKLY'];

/**
 * Notification channel toggles (E11.3). One switch per kind × channel; a toggle
 * saves immediately through the BFF and the server's fresh matrix replaces local
 * state (optimistic flip, rolled back on failure). Switches are real `role="switch"`
 * buttons ≥24×24px with visible labels — WCAG 2.2 §2.5.8 / §1.3.1.
 */
export function NotificationPreferencesPanel({ initial }: { initial: NotificationPreferences }) {
  const t = useTranslations('settings');
  const [matrix, setMatrix] = useState(initial);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (kind: NotifiableKind, channel: NotificationChannel, enabled: boolean) => {
    const key = `${kind}:${channel}`;
    setBusy(key);
    setFailed(false);
    const before = matrix;
    // Optimistic flip…
    setMatrix({
      ...matrix,
      preferences: matrix.preferences.map((p) =>
        p.kind === kind ? { ...p, channels: { ...p.channels, [channel]: enabled } } : p,
      ),
    });
    try {
      const res = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind, channel, enabled }),
      });
      if (!res.ok) throw new Error(String(res.status));
      // …confirmed by the server's fresh matrix.
      setMatrix((await res.json()) as NotificationPreferences);
    } catch {
      setMatrix(before);
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  /**
   * Email cadence (E11.8). A plain `<select>`: three mutually exclusive values with a
   * default is exactly what a select is for, and it needs no custom keyboard handling to
   * be accessible. Saving is immediate — the panel has no Save button anywhere, so adding
   * one here would make this the only control that behaves differently.
   */
  const setFrequency = async (frequency: DigestFrequency) => {
    setBusy('digest');
    setFailed(false);
    const before = matrix;
    setMatrix({ ...matrix, digest: { ...matrix.digest, frequency } });
    try {
      const res = await fetch('/api/notifications/preferences/digest', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ frequency }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setMatrix((await res.json()) as NotificationPreferences);
    } catch {
      setMatrix(before);
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const channels: NotificationChannel[] = ['IN_APP', 'EMAIL'];
  // next-intl nests on dots, so kind keys are stored dash-separated in the catalog.
  const kindLabel = (kind: NotifiableKind) => t(`notifications.kinds.${kind.replaceAll('.', '-')}`);

  return (
    <section
      aria-labelledby="notification-prefs-heading"
      className="rounded-lg border border-border bg-surface"
    >
      <div className="border-b border-border px-4 py-3">
        <h2 id="notification-prefs-heading" className="text-sm font-semibold text-fg">
          {t('notifications.title')}
        </h2>
        <p className="mt-0.5 text-xs text-fg-muted">{t('notifications.hint')}</p>
      </div>

      {failed && (
        <p role="alert" className="border-b border-border px-4 py-2 text-xs text-danger-text">
          {t('notifications.saveError')}
        </p>
      )}

      <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <span>
          <label htmlFor="digest-frequency" className="block text-sm text-fg">
            {t('notifications.digest.label')}
          </label>
          <span className="mt-0.5 block text-xs text-fg-muted">{t('notifications.digest.hint')}</span>
        </span>
        <select
          id="digest-frequency"
          value={matrix.digest.frequency}
          disabled={busy === 'digest'}
          onChange={(e) => void setFrequency(e.target.value as DigestFrequency)}
          className={controlClass('sm', 'w-auto')}
        >
          {FREQUENCIES.map((f) => (
            <option key={f} value={f}>
              {t(`notifications.digest.frequency.${f}`)}
            </option>
          ))}
        </select>
      </div>

      <ul>
        {matrix.preferences.map((pref) => (
          <li
            key={pref.kind}
            className="flex flex-col gap-2 border-b border-border px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="text-sm text-fg">{kindLabel(pref.kind)}</span>
            <span className="flex items-center gap-4">
              {channels.map((channel) => {
                const enabled = pref.channels[channel] ?? true;
                const key = `${pref.kind}:${channel}`;
                return (
                  <label key={channel} className="flex items-center gap-2 text-xs text-fg-muted">
                    {t(`notifications.channels.${channel}`)}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`${kindLabel(pref.kind)} — ${t(`notifications.channels.${channel}`)}`}
                      disabled={busy === key}
                      data-testid={`pref-${pref.kind}-${channel}`}
                      onClick={() => void toggle(pref.kind, channel, !enabled)}
                      className={`relative h-6 w-11 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 ${
                        enabled ? 'bg-brand-600' : 'bg-border'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                          enabled ? 'start-[22px]' : 'start-0.5'
                        }`}
                      />
                    </button>
                  </label>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
