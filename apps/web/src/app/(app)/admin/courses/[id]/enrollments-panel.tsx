'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Course, Enrollment } from '@akechi/contracts';
import { Button, Can, controlClass, DataTable, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { formatDate } from '../../../../../lib/format';
import { BulkEnroll } from './bulk-enroll';
import { useRefresh } from '../../../../../lib/use-refresh';
import { useTableLabels } from '../../../../../lib/use-table-labels';

/**
 * Course roster (E8.1) — who is enrolled, and enrol/remove by email.
 *
 * Enrolment is by email because there is no user-picker API yet; the server resolves it to an
 * ACTIVE member of this tenant, so a typo or an outsider's address is rejected there rather
 * than validated here. Writes go through the allowlisted /api/enrollments BFF proxy.
 */
export function EnrollmentsPanel({ course, enrollments }: { course: Course; enrollments: Enrollment[] }) {
  const t = useTranslations('enrollments');
  const tableLabels = useTableLabels();
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { refresh, refreshing } = useRefresh();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const published = course.status === 'PUBLISHED';

  async function enroll(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/enrollments/courses/${course.id}/enrollments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setEmail('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('enrollError'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, name: string) {
    const ok = await confirm({
      title: t('removeConfirm', { name }),
      description: t('removeBody'),
      confirmLabel: t('remove'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/enrollments/enrollments/${id}`, { method: 'DELETE' });
      if (res.ok) refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="roster-heading" className="mx-auto mt-8 w-full max-w-3xl">
      <h2 id="roster-heading" className="mb-1 text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mb-3 text-xs text-fg-muted">{t('count', { count: enrollments.length })}</p>

      {enrollments.length === 0 ? (
        // Not an <EmptyState>: the enrol form directly below IS the next action, so a
        // centred empty state with its own CTA would just duplicate it.
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-fg-muted">
          {t('empty.body')}
        </p>
      ) : (
        <DataTable
          rows={enrollments}
          rowId={(e) => e.id}
          rowLabel={(e) => e.learnerName}
          caption={t('title')}
          captionHidden
          sortMode="client"
          labels={tableLabels}
          columns={[
            {
              key: 'learner',
              header: t('learner'),
              sortValue: (e) => e.learnerName,
              cell: (e) => e.learnerName,
            },
            {
              key: 'email',
              header: t('email'),
              hideBelow: 'md',
              sortValue: (e) => e.learnerEmail,
              cell: (e) => <span className="text-fg-muted">{e.learnerEmail}</span>,
            },
            {
              key: 'enrolled',
              header: t('enrolled'),
              hideBelow: 'lg',
              sortValue: (e) => e.enrolledAt,
              cell: (e) => <span className="text-fg-muted">{formatDate(e.enrolledAt)}</span>,
            },
            {
              // Access validity. Expired is stated in words with an icon, not colour alone (WCAG).
              // Enrolling the same learner again renews it.
              key: 'access',
              header: t('access'),
              hideBelow: 'md',
              sortValue: (e) => e.expiresAt ?? '9999',
              cell: (e) =>
                e.expiresAt === null ? (
                  <span className="text-fg-muted">{t('accessUnlimited')}</span>
                ) : e.accessExpired ? (
                  <span className="inline-flex items-center gap-1 font-medium text-danger-text">
                    <Icon name="TriangleAlert" size={13} aria-hidden />
                    {t('accessExpired', { date: formatDate(e.expiresAt) })}
                  </span>
                ) : (
                  <span className="text-fg-muted">{t('accessUntil', { date: formatDate(e.expiresAt) })}</span>
                ),
            },
            {
              key: 'status',
              header: t('statusLabel'),
              sortValue: (e) => e.status,
              cell: (e) =>
                e.status === 'COMPLETED' ? (
                  <span className="inline-flex items-center gap-1 text-fg">
                    <Icon name="ClipboardCheck" size={13} className="text-brand" aria-hidden />
                    {t(`status.${e.status}`)}
                  </span>
                ) : (
                  <span className="text-fg-muted">{t(`status.${e.status}`)}</span>
                ),
            },
            {
              key: 'actions',
              header: t('actions'),
              align: 'right',
              cell: (e) => (
                <Can permission="learn.enrollment.delete">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t('remove')}: ${e.learnerName}`}
                    onClick={() => void remove(e.id, e.learnerName)}
                  >
                    <Icon name="Trash2" size={14} />
                  </Button>
                </Can>
              ),
            },
          ]}
        />
      )}

      <Can permission="learn.enrollment.create">
        {published ? (
          <>
            <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => void enroll(e)}>
              <label className="sr-only" htmlFor="enroll-email">
                {t('emailLabel')}
              </label>
              <input
                id="enroll-email"
                type="email"
                required
                placeholder={t('emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={controlClass('sm', 'min-w-[16rem] flex-1')}
              />
              <Button size="sm" type="submit" loading={busy || refreshing}>
                <Icon name="Plus" size={14} />
                {t('enroll')}
              </Button>
            </form>
            <BulkEnroll courseId={course.id} />
          </>
        ) : (
          // Honest: the API refuses enrolment into an unpublished course, so say why here
          // rather than showing a form that will always fail.
          <p className="mt-3 text-xs text-fg-muted">{t('publishFirst')}</p>
        )}
      </Can>

      {error ? (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
