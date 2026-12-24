'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Course, InviteCode } from '@akechi/contracts';
import { Button, Can, controlClass, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { formatDate } from '../../../../../lib/format';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * Invite codes (E8.3) — shareable codes a learner redeems to self-enrol. Generate a code (with an
 * optional use limit and expiry), copy it to share, and revoke it. The API only allows codes for a
 * PUBLISHED course; writes go through the allowlisted /api/invites BFF proxy.
 */
export function InvitesPanel({ course, invites }: { course: Course; invites: InviteCode[] }) {
  const t = useTranslations('invites');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { refresh, refreshing } = useRefresh();
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const published = course.status === 'PUBLISHED';

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: { maxUses: number | null; expiresAt: string | null } = {
      maxUses: maxUses.trim() ? Number(maxUses) : null,
      // The date input gives a local calendar day; send it as an end-of-day ISO instant.
      expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
    };
    try {
      const res = await fetch(`/api/invites/courses/${course.id}/invites`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setMaxUses('');
      setExpiresAt('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('genericError'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    const ok = await confirm({
      title: t('revoke'),
      description: t('revokeConfirm'),
      confirmLabel: t('revoke'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/invites/invites/${id}`, { method: 'DELETE' });
    if (res.ok) refresh();
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied((c) => (c === code ? null : c)), 1500);
    } catch {
      // Clipboard can be unavailable (no permission / insecure context); the code is on screen.
    }
  }

  return (
    <section aria-labelledby="invites-heading" className="mx-auto mt-8 w-full max-w-3xl">
      <h2 id="invites-heading" className="mb-1 text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mb-3 text-xs text-fg-muted">{t('subtitle')}</p>

      {error ? (
        <p className="mb-3 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {invites.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-fg-muted">
          {t('empty')}
        </p>
      ) : (
        <ul className="space-y-2">
          {invites.map((i) => {
            const used = i.maxUses !== null ? `${i.uses} / ${i.maxUses}` : String(i.uses);
            const revoked = i.status === 'REVOKED';
            return (
              <li
                key={i.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <code
                  className={`rounded bg-surface-muted px-1.5 py-0.5 font-mono tracking-widest ${revoked ? 'text-fg-muted line-through' : 'text-fg'}`}
                >
                  {i.code}
                </code>
                {!revoked ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void copy(i.code)}
                    aria-label={`${t('copy')}: ${i.code}`}
                  >
                    <Icon name={copied === i.code ? 'ClipboardCheck' : 'FileEdit'} size={13} />
                    {copied === i.code ? t('copied') : t('copy')}
                  </Button>
                ) : (
                  <span className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg-muted">
                    {t('status.REVOKED')}
                  </span>
                )}
                <span className="flex-1" />
                <span className="text-xs text-fg-muted">{t('usesLabel', { used })}</span>
                <span className="text-xs text-fg-muted">
                  {i.expiresAt ? t('expiresOn', { date: formatDate(i.expiresAt) }) : t('noExpiry')}
                </span>
                {!revoked ? (
                  <Can permission="learn.invite.delete">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${t('revoke')}: ${i.code}`}
                      onClick={() => void revoke(i.id)}
                    >
                      <Icon name="Trash2" size={13} />
                    </Button>
                  </Can>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Can permission="learn.invite.create">
        {published ? (
          <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => void generate(e)}>
            <div className="flex flex-col">
              <label htmlFor="invite-max" className="mb-1 text-xs text-fg-muted">
                {t('maxUsesLabel')}
              </label>
              <input
                id="invite-max"
                type="number"
                min={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder={t('maxUsesPlaceholder')}
                className={controlClass('sm', 'w-28')}
              />
            </div>
            <div className="flex flex-col">
              <label htmlFor="invite-expires" className="mb-1 text-xs text-fg-muted">
                {t('expiresLabel')}
              </label>
              <input
                id="invite-expires"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className={controlClass('sm')}
              />
            </div>
            <Button size="sm" type="submit" loading={busy || refreshing}>
              <Icon name="Plus" size={14} />
              {t('generate')}
            </Button>
          </form>
        ) : (
          <p className="mt-3 text-xs text-fg-muted">{t('publishFirst')}</p>
        )}
      </Can>
    </section>
  );
}
