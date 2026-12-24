'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Course, MarketplaceImport, MarketplaceListing } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const INPUT = controlClass('sm');

/**
 * The course marketplace (E28).
 *
 * Three things the screen says out loud, because each is a decision somebody would otherwise
 * discover the hard way: a copy is **a copy** and stays yours after the publisher withdraws it;
 * it arrives as a **draft**, because nobody here has read it yet; and it is **free**, because
 * there is no cross-tenant settlement in this product and a price would be a number nobody could
 * pay.
 */
export function MarketplaceClient({
  listings,
  imports,
  courses,
}: {
  listings: MarketplaceListing[];
  imports: MarketplaceImport[];
  courses: Course[];
}) {
  const t = useTranslations('marketplace');
  const { refresh, refreshing } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);

  async function send(path: string, method: string, body?: unknown, fallback = t('actionError')) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/marketplace/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || fallback);
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const importedListings = new Set(imports.map((row) => row.listingId));

  return (
    <section aria-labelledby="marketplace-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="marketplace-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="marketplace.listing.publish">
          <Button type="button" onClick={() => setPublishing((open) => !open)}>
            {publishing ? t('cancel') : t('publish')}
          </Button>
        </Can>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {publishing && (
        <form
          className="mb-6 space-y-3 rounded-lg border border-border bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void send('marketplace/listings', 'POST', {
              courseId: text(form, 'courseId'),
              title: text(form, 'title'),
              summary: text(form, 'summary') || null,
            }).then((ok) => {
              if (ok) setPublishing(false);
            });
          }}
        >
          {courses.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('form.noCourses')}</p>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="listing-course" className="block text-sm font-medium text-fg">
                  {t('form.course')}
                </label>
                <select id="listing-course" name="courseId" className={INPUT}>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="listing-title" className="block text-sm font-medium text-fg">
                  {t('form.title')}
                </label>
                <input id="listing-title" name="title" required maxLength={160} className={INPUT} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="listing-summary" className="block text-sm font-medium text-fg">
                  {t('form.summary')}
                </label>
                <input id="listing-summary" name="summary" maxLength={500} className={INPUT} />
              </div>
              <p className="text-xs text-fg-muted">{t('form.note')}</p>
              <Button type="submit" disabled={busy || refreshing}>
                {t('form.save')}
              </Button>
            </>
          )}
        </form>
      )}

      {listings.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.cta'), href: '/admin/courses' }}
        />
      ) : (
        <ul className="space-y-3">
          {listings.map((listing) => (
            <li key={listing.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-fg">{listing.title}</p>
                  <p className="text-xs text-fg-muted">
                    {listing.publisherName} · {listing.level} · {t('lessons', { count: listing.lessonCount })}
                    {listing.isMine && ` · ${t('yours')}`}
                    {listing.status !== 'PUBLISHED' &&
                      ` · ${t(`status.${listing.status}` as 'status.DRAFT')}`}
                  </p>
                  {listing.summary && <p className="mt-1 text-sm text-fg-muted">{listing.summary}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  {listing.isMine ? (
                    <Can permission="marketplace.listing.publish">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy || listing.status === 'WITHDRAWN'}
                        onClick={() => void send(`marketplace/listings/${listing.id}`, 'DELETE')}
                      >
                        {t('withdraw')}
                      </Button>
                    </Can>
                  ) : (
                    <Can permission="marketplace.listing.import">
                      <Button
                        type="button"
                        disabled={busy || importedListings.has(listing.id)}
                        onClick={() => void send(`marketplace/listings/${listing.id}/import`, 'POST', {})}
                      >
                        {importedListings.has(listing.id) ? t('requested') : t('take')}
                      </Button>
                    </Can>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {imports.length > 0 && (
        <>
          <h2 className="mb-2 mt-8 text-sm font-semibold uppercase tracking-wide text-fg-muted">
            {t('copies.title')}
          </h2>
          <ul className="space-y-2">
            {imports.map((row) => (
              <li key={row.id} className="rounded-lg border border-border bg-surface p-3">
                <p className="font-medium text-fg">{row.listingTitle}</p>
                <p className="text-xs text-fg-muted">
                  {t(`copyStatus.${row.status}` as 'copyStatus.PENDING')} ·{' '}
                  {new Date(row.createdAt).toLocaleString('en-IN')}
                </p>
                {row.error && <p className="mt-1 text-xs text-danger-text">{row.error}</p>}
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="mt-6 text-xs text-fg-muted">{t('honesty')}</p>
    </section>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
