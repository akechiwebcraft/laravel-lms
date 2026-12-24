'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Route } from 'next';
import type { Application, ApplicationList, ApplicationStatus, ConversionResult } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { Attachments } from '../../../../components/attachments';
import { ListPagination } from '../../../../components/ui/list-pagination';
import { pageCountOf, pageHref } from '../../../../lib/page-href';
import { useRefresh } from '../../../../lib/use-refresh';

const INPUT = controlClass('sm');

const FILTERABLE: ApplicationStatus[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'ACCEPTED',
  'INVITED',
  'ENROLLED',
  'REJECTED',
  'WITHDRAWN',
];

/**
 * The admissions list.
 *
 * The convert button says which of the two things it will do — invite, or enrol — because the
 * outcome depends on whether the applicant already has an account, and a button whose effect the
 * user cannot predict is a button they will press twice. `hasAccount` comes from the API for
 * exactly this; the page does not guess.
 */
export function ApplicationsClient({
  applications,
  filters,
}: {
  applications: ApplicationList;
  filters: { status: string; q: string };
}) {
  const t = useTranslations('crm');

  return (
    <section aria-labelledby="applications-heading" className="mx-auto w-full max-w-5xl">
      <p className="mb-2 text-sm">
        <Link href="/crm" className="text-fg-muted hover:underline">
          ← {t('title')}
        </Link>
      </p>

      <header className="mb-6">
        <h1 id="applications-heading" className="text-xl font-semibold text-fg">
          {t('applications.title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('applications.subtitle')}</p>
      </header>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <label htmlFor="app-q" className="block text-sm font-medium text-fg">
            {t('filter.search')}
          </label>
          <input id="app-q" name="q" defaultValue={filters.q} className={`${INPUT} w-56`} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="app-status" className="block text-sm font-medium text-fg">
            {t('filter.status')}
          </label>
          <select id="app-status" name="status" defaultValue={filters.status} className={`${INPUT} w-44`}>
            <option value="">{t('filter.any')}</option>
            {FILTERABLE.map((status) => (
              <option key={status} value={status}>
                {t(`applicationStatus.${status}`)}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="secondary" size="sm">
          {t('filter.apply')}
        </Button>
      </form>

      {applications.items.length === 0 ? (
        <EmptyState
          title={t('applications.empty.title')}
          description={t('applications.empty.body')}
          action={{ label: t('title'), href: '/crm' }}
        />
      ) : (
        <ul className="space-y-3">
          {applications.items.map((application) => (
            <li key={application.id}>
              <ApplicationRow application={application} />
            </li>
          ))}
        </ul>
      )}

      <ListPagination
        page={applications.page}
        pageCount={pageCountOf(applications)}
        label={t('applications.pagination')}
        hrefFor={(n) => pageHref('/crm/applications', filters, n)}
      />
    </section>
  );
}

function ApplicationRow({ application }: { application: Application }) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const decidable = application.status !== 'ENROLLED' && application.status !== 'WITHDRAWN';
  const convertible = application.status === 'ACCEPTED' || application.status === 'INVITED';

  async function post(url: string, body?: unknown): Promise<unknown> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const parsed: unknown = await res.json().catch(() => null);
      refresh();
      return parsed;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function convert() {
    const result = (await post(`/api/crm/applications/${application.id}/convert`)) as ConversionResult | null;
    // The API's own sentence, not a re-derived one: it names the address an invitation went to.
    if (result?.message) setOutcome(result.message);
  }

  return (
    <article className="rounded-lg border border-border p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-fg">
            {application.applicantName}
            <span className="ms-2 font-normal text-fg-muted">{application.reference}</span>
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            {application.courseTitle} · {application.applicantEmail}
            {application.applicantPhone ? ` · ${application.applicantPhone}` : ''}
          </p>
          <p className="mt-0.5 text-xs text-fg-muted">
            {t('applications.submitted', { date: new Date(application.submittedAt).toLocaleDateString() })}
          </p>
        </div>
        <span className="rounded-full border border-border px-2 py-0.5 text-xs text-fg">
          {t(`applicationStatus.${application.status}`)}
        </span>
      </header>

      {application.decisionNote ? (
        <p className="mt-2 text-sm text-fg-muted">{application.decisionNote}</p>
      ) : null}
      {application.leadId ? (
        <p className="mt-2 text-xs">
          <Link href={`/crm/leads/${application.leadId}` as Route} className="text-fg-muted hover:underline">
            {t('applications.fromEnquiry')}
          </Link>
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      {outcome ? (
        <p role="status" className="mt-2 text-sm text-fg">
          {outcome}
        </p>
      ) : null}

      <div className="mt-3">
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-fg-muted">
          {t('applications.documents')}
        </h3>
        {/*
          Uploading and removing are `crm.application.update`; reading is `crm.application.view`,
          which every reader of this page already holds. `Can` decides whether the write controls
          render — the API decides whether they work.
        */}
        <Can
          permission="crm.application.update"
          fallback={
            <Attachments
              items={application.documents}
              downloadUrl={(file) => `/api/crm/applications/${application.id}/documents/${file.id}/content`}
              emptyLabel={t('applications.noDocuments')}
            />
          }
        >
          <Attachments
            items={application.documents}
            uploadUrl={`/api/crm/applications/${application.id}/documents`}
            downloadUrl={(file) => `/api/crm/applications/${application.id}/documents/${file.id}/content`}
            deleteUrl={(file) => `/api/crm/applications/${application.id}/documents/${file.id}`}
            uploadLabel={t('applications.addDocument')}
            emptyLabel={t('applications.noDocuments')}
          />
        </Can>
      </div>

      {decidable ? (
        <Can permission="crm.application.decide">
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <label htmlFor={`note-${application.id}`} className="block text-xs font-medium text-fg">
                {t('applications.note')}
              </label>
              <input
                id={`note-${application.id}`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={`${INPUT} w-64`}
              />
            </div>
            {(['ACCEPTED', 'REJECTED', 'WITHDRAWN'] as const).map((status) => (
              <Button
                key={status}
                type="button"
                size="sm"
                variant={status === 'ACCEPTED' ? 'primary' : 'ghost'}
                loading={busy || refreshing}
                onClick={() =>
                  void post(`/api/crm/applications/${application.id}/decision`, {
                    status,
                    note: note || null,
                  })
                }
              >
                {t(`applications.decide.${status}`)}
              </Button>
            ))}
          </div>
        </Can>
      ) : null}

      {convertible ? (
        <Can permission="crm.application.convert">
          <div className="mt-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={busy || refreshing}
              onClick={() => void convert()}
            >
              {application.hasAccount ? t('applications.enrol') : t('applications.invite')}
            </Button>
            <p className="mt-1 text-xs text-fg-muted">
              {application.hasAccount ? t('applications.enrolHelp') : t('applications.inviteHelp')}
            </p>
          </div>
        </Can>
      ) : null}
    </article>
  );
}
