'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import type { AuditChainVerification, AuditLogEntry, AuditLogPage, RestorePreview } from '@akechi/contracts';
import { Button, controlClass, EmptyState, useCan } from '@akechi/ui';
import { diffSnapshots, formatAction, formatValue } from '../../../../lib/audit-diff';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

interface Filters {
  entityType: string;
  actorId: string;
  entityId: string;
}

/**
 * The audit log.
 *
 * Cursor paging, not offset: the log only grows at the head, and an offset page 2 read a
 * second later shows a row twice. Each row expands into a field-level diff of what the
 * mutation changed — the data has been captured since Phase 1 and this is the first thing
 * that reads it.
 */
export function AuditClient({
  initial,
  verification,
  filters,
}: {
  initial: AuditLogPage;
  verification: AuditChainVerification | null;
  filters: Filters;
}) {
  const t = useTranslations('audit');
  const router = useRouter();
  const { can } = useCan();
  const [items, setItems] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(filters);

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ cursor });
      if (filters.entityType) params.set('entityType', filters.entityType);
      if (filters.actorId) params.set('actorId', filters.actorId);
      if (filters.entityId) params.set('entityId', filters.entityId);
      const res = await fetch(`/api/audit-logs?${params.toString()}`);
      if (!res.ok) throw new Error(await problemMessage(res));
      const page = (await res.json()) as AuditLogPage;
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('loadError'));
    } finally {
      setBusy(false);
    }
  }

  function applyFilters() {
    const params = new URLSearchParams();
    // Typed entries: `Object.entries` widens the values to `any` under the strict rules, and a
    // filter object is exactly where a silently-any value would go unnoticed.
    for (const [key, value] of Object.entries(draft) as [keyof Filters, string][]) {
      if (value.trim()) params.set(key, value.trim());
    }
    const qs = params.toString();
    router.push(qs ? `/admin/audit?${qs}` : '/admin/audit');
  }

  const filtered = Object.values(filters).some((v) => v !== '');

  // The export carries the *applied* filters, not the draft, so the file matches what is on
  // screen rather than what someone has half-typed into the form.
  const exportQuery = (() => {
    const q = new URLSearchParams();
    if (filters.entityType) q.set('entityType', filters.entityType);
    if (filters.actorId) q.set('actorId', filters.actorId);
    return q.size > 0 ? `?${q.toString()}` : '';
  })();
  const inputClass = controlClass('md');

  return (
    <section aria-labelledby="audit-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="audit-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {verification && (
        <div
          role={verification.valid ? 'status' : 'alert'}
          className={
            verification.valid
              ? 'mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-fg-muted'
              : 'mb-4 rounded-lg border border-border px-4 py-3 text-sm text-danger'
          }
          style={
            verification.valid
              ? undefined
              : { backgroundColor: 'color-mix(in srgb, var(--danger) 12%, transparent)' }
          }
        >
          {verification.valid
            ? t('chainValid', { count: verification.verified })
            : t('chainBroken', { count: verification.verified, id: verification.brokenAt ?? '' })}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          applyFilters();
        }}
        className="mb-4 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-3"
      >
        <div className="space-y-1.5">
          <label htmlFor="filter-entity-type" className="block text-sm font-medium text-fg">
            {t('entityTypeLabel')}
          </label>
          <input
            id="filter-entity-type"
            value={draft.entityType}
            onChange={(e) => setDraft({ ...draft, entityType: e.target.value })}
            placeholder="course"
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="filter-entity-id" className="block text-sm font-medium text-fg">
            {t('entityIdLabel')}
          </label>
          <input
            id="filter-entity-id"
            value={draft.entityId}
            onChange={(e) => setDraft({ ...draft, entityId: e.target.value })}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="filter-actor-id" className="block text-sm font-medium text-fg">
            {t('actorIdLabel')}
          </label>
          <input
            id="filter-actor-id"
            value={draft.actorId}
            onChange={(e) => setDraft({ ...draft, actorId: e.target.value })}
            className={inputClass}
          />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-3">
          <Button type="submit" variant="secondary">
            {t('applyFilters')}
          </Button>
          {/* Export is its own permission (`audit.log.export`), because producing a file of
              who-did-what that leaves the system is a different act from paging through it on
              screen. A plain link, not a fetch: the browser handles the download, so there is no
              blob to hold in memory and no filename invented on this side. The current filters
              are carried so the file matches what is being looked at. */}
          {can('audit.log.export') && (
            <a
              href={`/api/audit-logs/export${exportQuery}`}
              className="inline-flex h-10 items-center rounded-md border border-border bg-surface-muted px-4 text-sm font-medium text-fg hover:bg-surface"
            >
              {t('exportCsv')}
            </a>
          )}
          {filtered && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft({ entityType: '', actorId: '', entityId: '' });
                router.push('/admin/audit');
              }}
            >
              {t('clearFilters')}
            </Button>
          )}
        </div>
      </form>

      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      {items.length === 0 ? (
        <EmptyState
          title={filtered ? t('emptyFiltered') : t('empty')}
          description={filtered ? t('emptyFilteredHint') : t('emptyHint')}
          action={
            filtered
              ? { label: t('clearFilters'), href: '/admin/audit' }
              : { label: t('backToDashboard'), href: '/dashboard' }
          }
        />
      ) : (
        <ul className="space-y-2" data-testid="audit-list">
          {items.map((entry) => (
            <AuditRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}

      {cursor && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={() => void loadMore()} disabled={busy}>
            {busy ? t('loading') : t('loadMore')}
          </Button>
        </div>
      )}
    </section>
  );
}

function AuditRow({ entry }: { entry: AuditLogEntry }) {
  const t = useTranslations('audit');
  const format = useFormatter();
  const changes = diffSnapshots(entry.before, entry.after);

  return (
    <li className="rounded-lg border border-border bg-surface">
      <details>
        <summary className="cursor-pointer px-4 py-3">
          <span className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-medium text-fg">{formatAction(entry.action)}</span>
            <span className="text-xs text-fg-muted">
              {format.dateTime(new Date(entry.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </span>
          <span className="mt-0.5 block text-xs text-fg-muted">
            {entry.entityType}
            {entry.entityId ? ` · ${entry.entityId}` : ''}
            {entry.actorId ? ` · ${t('byActor', { id: entry.actorId })}` : ` · ${t('bySystem')}`}
          </span>
        </summary>

        <div className="border-t border-border px-4 py-3">
          {changes.length === 0 ? (
            <p className="text-xs text-fg-muted">{t('noFieldChanges')}</p>
          ) : (
            <dl className="space-y-2">
              {changes.map((change) => (
                <div key={change.field} className="text-xs">
                  <dt className="font-medium text-fg">{change.field}</dt>
                  <dd className="mt-0.5 text-fg-muted">
                    {change.kind === 'added' ? (
                      <span>{t('addedValue', { value: change.after ?? '' })}</span>
                    ) : change.kind === 'removed' ? (
                      <span>{t('removedValue', { value: change.before ?? '' })}</span>
                    ) : (
                      <span>
                        <span className="line-through">{change.before}</span>
                        {' → '}
                        <span className="text-fg">{change.after}</span>
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          <dl className="mt-3 grid gap-1 border-t border-border pt-3 text-caption text-fg-muted">
            {entry.ip && (
              <div className="flex gap-2">
                <dt>{t('ip')}</dt>
                <dd>{entry.ip}</dd>
              </div>
            )}
            {entry.correlationId && (
              <div className="flex gap-2">
                <dt>{t('correlationId')}</dt>
                <dd>
                  <code>{entry.correlationId}</code>
                </dd>
              </div>
            )}
            <div className="flex gap-2">
              <dt>{t('hash')}</dt>
              <dd>
                {/* The first 12 characters are enough to compare two rows by eye; the whole
                    digest is in the title for a copy. */}
                <code title={entry.hash}>{entry.hash.slice(0, 12)}…</code>
              </dd>
            </div>
            {entry.impersonatedBy && (
              <div className="flex gap-2">
                <dt>{t('impersonatedBy')}</dt>
                <dd>{entry.impersonatedBy}</dd>
              </div>
            )}
            {formatValue(entry.after) === null && formatValue(entry.before) === null && (
              <div className="flex gap-2">
                <dt>{t('noSnapshot')}</dt>
              </div>
            )}
          </dl>

          <RestorePanel entry={entry} />
        </div>
      </details>
    </li>
  );
}

/**
 * A restorable field's value as text. The API only ever puts scalars here — the registry skips
 * anything else — but the contract types them `unknown`, and stringifying an unknown by hand is
 * how a page ends up rendering "[object Object]" at a person.
 */
function scalarText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value || '—';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/**
 * Put a record back the way this entry recorded it (`audit.log.restore`).
 *
 * Two steps on purpose: **preview, then apply**. A restore writes into a live record, and the
 * operator has to see which fields move and from what before it happens — the log itself only
 * shows the *request body* as "before", which is intent, not the record's prior state.
 *
 * Which types and fields can be restored is decided by the API's registry, never re-listed here:
 * asking for a preview is how the client learns, and a type that cannot be restored comes back
 * as a plain sentence rather than a button that fails. The row expands only when someone opens
 * it, so nothing is fetched until it is wanted.
 */
function RestorePanel({ entry }: { entry: AuditLogEntry }) {
  const t = useTranslations('audit');
  const { refresh, refreshing } = useRefresh();
  const { can } = useCan();
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!can('audit.log.restore') || !entry.entityId) return null;

  async function send(method: 'GET' | 'POST') {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/audit-logs/${entry.id}/restore`, { method });
      if (!res.ok) throw new Error(await problemMessage(res));
      const next = (await res.json()) as RestorePreview;
      setPreview(next);
      if (next.applied) {
        setMessage(t('restoreDone', { label: next.label }));
        // The restore appended its own entry to the chain; the list on screen predates it.
        refresh();
      }
    } catch (err) {
      setMessage(err instanceof Error && err.message ? err.message : t('restoreFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-border pt-3">
      {!preview && (
        <Button type="button" variant="ghost" disabled={busy || refreshing} onClick={() => void send('GET')}>
          {busy ? t('loading') : t('restorePreview')}
        </Button>
      )}

      {preview && !preview.applied && (
        <div className="space-y-2">
          <p className="text-xs text-fg-muted">
            {preview.changedCount === 0
              ? t('restoreNoChange', { label: preview.label })
              : t('restoreIntro', { label: preview.label, count: preview.changedCount })}
          </p>
          {preview.deleted && <p className="text-xs text-fg">{t('restoreUndeletes')}</p>}
          <dl className="space-y-1">
            {preview.fields
              .filter((field) => field.changed)
              .map((field) => (
                <div key={field.field} className="text-xs">
                  <dt className="font-medium text-fg">{field.field}</dt>
                  <dd className="mt-0.5 text-fg-muted">
                    <span className="line-through">{scalarText(field.current)}</span>
                    {' → '}
                    <span className="text-fg">{scalarText(field.restored)}</span>
                  </dd>
                </div>
              ))}
          </dl>
          {(preview.changedCount > 0 || preview.deleted) && (
            <Button type="button" disabled={busy || refreshing} onClick={() => void send('POST')}>
              {busy ? t('loading') : t('restoreApply')}
            </Button>
          )}
        </div>
      )}

      {message && (
        <p role="status" className="mt-2 text-xs text-fg-muted">
          {message}
        </p>
      )}
    </div>
  );
}
