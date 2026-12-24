'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { BulkEnrollOutcome, BulkEnrollResult } from '@akechi/contracts';
import { BULK_ENROLL_MAX, isEmailLike, parseEmailList } from '@akechi/contracts';
import { Button } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * Bulk enrolment (E8.4) — paste a list of emails and enrol them all at once.
 *
 * The pasted blob is parsed and split into "worth sending" (valid addresses) and "skipped"
 * (malformed) with the shared `parseEmailList`/`isEmailLike` helpers, so one bad token doesn't
 * 400 the whole batch — only well-formed addresses reach the server, which still resolves each
 * to a real member and reports what happened per row. Rendered inside the roster panel, so it is
 * already behind `learn.enrollment.create` and only shown for a published course.
 *
 * Results are grouped under text headings rather than colour-coded per row: `--success` (~3.4:1)
 * and `--danger` (~4.4:1) both fall under AA on white, so status is carried by the heading text
 * (high-contrast `text-fg`), never by colour alone.
 */
const OUTCOME_ORDER: BulkEnrollOutcome[] = ['ENROLLED', 'ALREADY_ENROLLED', 'NOT_A_MEMBER'];

export function BulkEnroll({ courseId }: { courseId: string }) {
  const t = useTranslations('enrollments.bulk');
  const { refresh, refreshing } = useRefresh();
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkEnrollResult | null>(null);

  const tokens = parseEmailList(raw);
  const emails = tokens.filter(isEmailLike);
  const skipped = tokens.length - emails.length;
  const tooMany = emails.length > BULK_ENROLL_MAX;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (emails.length === 0 || tooMany) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(`/api/enrollments/courses/${courseId}/enrollments/bulk`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emails }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data: BulkEnrollResult };
      setResult(body.data);
      setRaw('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-4 rounded-md border border-border bg-surface">
      <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-fg">
        {t('toggle')}
      </summary>
      <div className="border-t border-border p-3">
        <form onSubmit={(e) => void submit(e)}>
          <label htmlFor="bulk-emails" className="mb-1 block text-xs font-medium text-fg">
            {t('label')}
          </label>
          <textarea
            id="bulk-emails"
            rows={4}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={t('placeholder')}
            aria-describedby="bulk-help bulk-count"
            className="w-full rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          <p id="bulk-help" className="mt-1 text-xs text-fg-muted">
            {t('help')}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              type="submit"
              loading={busy || refreshing}
              disabled={emails.length === 0 || tooMany}
            >
              <Icon name="Plus" size={14} />
              {t('submit', { count: emails.length })}
            </Button>
            <span id="bulk-count" className="text-xs text-fg-muted">
              {t('parsed', { count: emails.length })}
              {skipped > 0 ? ` · ${t('skipped', { count: skipped })}` : ''}
            </span>
          </div>
          {tooMany ? (
            <p className="mt-2 text-xs text-danger" role="alert">
              {t('tooMany', { max: BULK_ENROLL_MAX })}
            </p>
          ) : null}
        </form>

        {error ? (
          <p className="mt-2 text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}

        {result ? (
          <div className="mt-3" role="status" aria-live="polite">
            <p className="text-xs font-medium text-fg">
              {t('summary', {
                enrolled: result.enrolled,
                already: result.alreadyEnrolled,
                notMember: result.notMembers,
              })}
            </p>
            {OUTCOME_ORDER.map((outcome) => {
              const rows = result.rows.filter((r) => r.outcome === outcome);
              if (rows.length === 0) return null;
              return (
                <div key={outcome} className="mt-2">
                  <h4 className="text-xs font-semibold text-fg">
                    {t(`outcome.${outcome}`)} ({rows.length})
                  </h4>
                  <ul className="mt-1 rounded-md border border-border">
                    {rows.map((r) => (
                      <li
                        key={r.email}
                        className="truncate border-b border-border px-2 py-1 font-mono text-xs text-fg-muted last:border-b-0"
                      >
                        {r.email}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </details>
  );
}
