'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Can, controlClass } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

/**
 * Self-enrolment by invite code (E8.3). A learner types the code a teacher shared; the API
 * (`learn.enrollment.self`) validates it and enrols them, then the list refreshes to show the new
 * course. Gated behind `<Can>` so only a role that can self-enrol sees it — the server enforces
 * the same permission regardless.
 */
export function RedeemCode() {
  const t = useTranslations('learn');
  const { refresh, refreshing } = useRefresh();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    setJoined(false);
    try {
      const res = await fetch('/api/invites/invites/redeem', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setCode('');
      setJoined(true);
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('redeem.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Can permission="learn.enrollment.self">
      <div className="mb-6 rounded-lg border border-border bg-surface p-3">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void submit(e)}>
          <div className="flex flex-1 flex-col">
            <label htmlFor="redeem-code" className="mb-1 text-xs font-medium text-fg">
              {t('redeem.label')}
            </label>
            <input
              id="redeem-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('redeem.placeholder')}
              autoComplete="off"
              className={controlClass('sm', 'min-w-[12rem] font-mono uppercase tracking-widest')}
            />
          </div>
          <Button size="sm" type="submit" loading={busy || refreshing} disabled={!code.trim()}>
            <Icon name="Plus" size={14} />
            {t('redeem.join')}
          </Button>
        </form>
        {error ? (
          <p className="mt-2 text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}
        {joined ? (
          <p className="mt-2 text-xs text-fg" role="status">
            {t('redeem.success')}
          </p>
        ) : null}
      </div>
    </Can>
  );
}
