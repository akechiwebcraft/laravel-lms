'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  JobApplication,
  JobPost,
  PlacementDrive,
  PlacementFunnel,
  PlacementStage,
} from '@akechi/contracts';
import { formatCell } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const INPUT = controlClass('sm');

const MOVABLE: PlacementStage[] = [
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEWED',
  'OFFERED',
  'JOINED',
  'REJECTED',
  'WITHDRAWN',
];

/**
 * Placements (E22).
 *
 * The same screen for a learner and for the placement cell, because the API already answers
 * differently for each. What varies here is which controls are offered, and every one of them is
 * behind `<Can>` — nav gating is UX, and so is this, but a button nobody can press is a support
 * ticket waiting to be raised.
 *
 * Stage moves are a `<select>` rather than a board: the funnel is an order, not a set of columns
 * a candidate is dragged between, and a select works from a keyboard and on a phone.
 */
export function PlacementsClient({
  jobs,
  applications,
  funnel,
  drives,
}: {
  jobs: JobPost[];
  applications: JobApplication[];
  funnel: PlacementFunnel | null;
  drives: PlacementDrive[];
}) {
  const t = useTranslations('placements');
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  async function send(path: string, method: string, body?: unknown, fallback = t('actionError')) {
    setError(null);
    try {
      const res = await fetch(`/api/placement/${path}`, {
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
    }
  }

  return (
    <section aria-labelledby="placements-heading" className="mx-auto w-full max-w-5xl">
      <header className="mb-6">
        <h1 id="placements-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {funnel && <Funnel funnel={funnel} />}

      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('jobs.title')}</h2>
        <Can permission="placement.job.create">
          <Button type="button" variant="secondary" onClick={() => setPosting((open) => !open)}>
            {posting ? t('cancel') : t('jobs.add')}
          </Button>
        </Can>
      </div>

      {posting && (
        <JobForm
          drives={drives}
          onCancel={() => setPosting(false)}
          onSubmit={async (values) => {
            if (await send('placement/jobs', 'POST', values)) setPosting(false);
          }}
        />
      )}

      {jobs.length === 0 ? (
        <EmptyState
          title={t('jobs.empty.title')}
          description={t('jobs.empty.body')}
          action={{ label: t('jobs.add'), onClick: () => setPosting(true) }}
        />
      ) : (
        <ul className="mb-8 space-y-3">
          {jobs.map((job) => (
            <li key={job.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-fg">
                    {job.title} · <span className="text-fg-muted">{job.company}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {t(`status.${job.status}` as 'status.OPEN')}
                    {job.location && ` · ${job.location}`}
                    {job.ctcMinor !== null && ` · ${job.currency} ${formatCell(job.ctcMinor, 'money')}`}
                    {job.minPercent !== null && ` · ${t('jobs.minPercent', { percent: job.minPercent })}`}
                    {job.driveName && ` · ${job.driveName}`}
                  </p>
                  {job.eligibleCourses.length > 0 && (
                    <p className="mt-1 text-xs text-fg-muted">
                      {t('jobs.openTo', { courses: job.eligibleCourses.map((c) => c.title).join(', ') })}
                    </p>
                  )}
                  {job.description && <p className="mt-2 text-sm text-fg-muted">{job.description}</p>}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-2">
                  <Can permission="placement.application.view">
                    <span className="text-xs text-fg-muted">
                      {t('jobs.applicants', { count: job.applicationCount })}
                    </span>
                  </Can>

                  {/* The learner's own side. `myStage` comes from the API — the page never guesses
                      whether somebody has applied. */}
                  {job.myStage ? (
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs text-fg-muted">
                      {t(`stage.${job.myStage}` as 'stage.APPLIED')}
                    </span>
                  ) : (
                    <Can permission="placement.application.apply">
                      <Button
                        type="button"
                        disabled={busy === job.id || job.status !== 'OPEN'}
                        onClick={() => {
                          setBusy(job.id);
                          void send(`placement/jobs/${job.id}/apply`, 'POST', {}).finally(() =>
                            setBusy(null),
                          );
                        }}
                      >
                        {t('jobs.apply')}
                      </Button>
                    </Can>
                  )}

                  <Can permission="placement.job.update">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() =>
                        void send(`placement/jobs/${job.id}/status`, 'POST', {
                          status: job.status === 'OPEN' ? 'CLOSED' : 'OPEN',
                        })
                      }
                    >
                      {job.status === 'OPEN' ? t('jobs.close') : t('jobs.open')}
                    </Button>
                  </Can>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-fg-muted">
        {t('applications.title')}
      </h2>

      {applications.length === 0 ? (
        <EmptyState
          title={t('applications.empty.title')}
          description={t('applications.empty.body')}
          action={{ label: t('applications.empty.cta'), href: '/placements' }}
        />
      ) : (
        <ul className="space-y-2">
          {applications.map((application) => (
            <li
              key={application.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-fg">{application.candidateName ?? application.jobTitle}</p>
                <p className="text-xs text-fg-muted">
                  {application.jobTitle} · {application.company} ·{' '}
                  {new Date(application.appliedAt).toLocaleDateString('en-IN')}
                </p>
              </div>
              <Can
                permission="placement.application.update"
                fallback={
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs text-fg-muted">
                    {t(`stage.${application.stage}` as 'stage.APPLIED')}
                  </span>
                }
              >
                <label className="flex items-center gap-2 text-xs text-fg-muted">
                  <span className="sr-only">{t('applications.moveTo', { name: application.jobTitle })}</span>
                  <select
                    className={`${INPUT} w-40`}
                    value={application.stage}
                    onChange={(event) =>
                      void send(`placement/applications/${application.id}/stage`, 'POST', {
                        stage: event.target.value,
                      })
                    }
                  >
                    {MOVABLE.map((stage) => (
                      <option key={stage} value={stage}>
                        {t(`stage.${stage}` as 'stage.APPLIED')}
                      </option>
                    ))}
                  </select>
                </label>
              </Can>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The funnel (FR-PLC-2). Bars are widths relative to the first stage — the shape is the point,
 * and the number is always printed beside it so nobody has to read a bar.
 */
function Funnel({ funnel }: { funnel: PlacementFunnel }) {
  const t = useTranslations('placements');
  const applied = funnel.stages[0]?.reached ?? 0;

  return (
    <section aria-labelledby="funnel-heading" className="mb-8 rounded-lg border border-border bg-surface p-4">
      <h2 id="funnel-heading" className="text-sm font-semibold uppercase tracking-wide text-fg-muted">
        {t('funnel.title')}
      </h2>
      <ul className="mt-3 space-y-2">
        {funnel.stages.map((stage) => (
          <li key={stage.stage} className="flex items-center gap-3">
            <span className="w-28 shrink-0 text-sm text-fg-muted">
              {t(`stage.${stage.stage}` as 'stage.APPLIED')}
            </span>
            <span className="h-3 flex-1 overflow-hidden rounded-full bg-surface-muted">
              <span
                className="block h-full rounded-full bg-brand"
                style={{ width: applied === 0 ? '0%' : `${Math.round((stage.reached / applied) * 100)}%` }}
              />
            </span>
            <span className="w-10 shrink-0 text-end text-sm tabular-nums text-fg">{stage.reached}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-fg-muted">
        {/* A rate over nobody is not 0% — the API sends null and this says so. */}
        {funnel.placementRate === null
          ? t('funnel.noRate')
          : t('funnel.rate', { percent: funnel.placementRate })}
        {' · '}
        {t('funnel.exits', { rejected: funnel.rejected, withdrawn: funnel.withdrawn })}
      </p>
      <p className="mt-1 text-xs text-fg-muted">{t('funnel.note')}</p>
    </section>
  );
}

function JobForm({
  drives,
  onCancel,
  onSubmit,
}: {
  drives: PlacementDrive[];
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
}) {
  const t = useTranslations('placements');
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="mb-6 space-y-4 rounded-lg border border-border bg-surface p-4"
      aria-label={t('jobs.add')}
      action={async (form) => {
        setSaving(true);
        const ctc = text(form, 'ctc');
        const closesAt = text(form, 'closesAt');
        const minPercent = text(form, 'minPercent');
        await onSubmit({
          driveId: text(form, 'driveId') || null,
          company: text(form, 'company'),
          title: text(form, 'title'),
          description: text(form, 'description') || null,
          location: text(form, 'location') || null,
          // Money is entered in major units and stored in minor ones. The conversion happens here
          // and nowhere else on this screen.
          ctcMinor: ctc ? Math.round(Number(ctc) * 100) : null,
          currency: 'INR',
          minPercent: minPercent ? Number(minPercent) : null,
          eligibleCourseIds: [],
          closesAt: closesAt ? new Date(closesAt).toISOString() : null,
        });
        setSaving(false);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="job-company" className="block text-sm font-medium text-fg">
            {t('jobs.company')}
          </label>
          <input id="job-company" name="company" required maxLength={160} className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="job-title" className="block text-sm font-medium text-fg">
            {t('jobs.role')}
          </label>
          <input id="job-title" name="title" required maxLength={160} className={INPUT} />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="job-description" className="block text-sm font-medium text-fg">
          {t('jobs.description')}
        </label>
        <textarea
          id="job-description"
          name="description"
          rows={4}
          className="w-full rounded-md border border-border bg-surface p-2 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <label htmlFor="job-location" className="block text-sm font-medium text-fg">
            {t('jobs.location')}
          </label>
          <input id="job-location" name="location" maxLength={160} className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="job-ctc" className="block text-sm font-medium text-fg">
            {t('jobs.ctc')}
          </label>
          <input id="job-ctc" name="ctc" type="number" min={0} step="0.01" className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="job-min" className="block text-sm font-medium text-fg">
            {t('jobs.minimum')}
          </label>
          <input id="job-min" name="minPercent" type="number" min={0} max={100} className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="job-closes" className="block text-sm font-medium text-fg">
            {t('jobs.closes')}
          </label>
          <input id="job-closes" name="closesAt" type="datetime-local" className={INPUT} />
        </div>
      </div>

      {drives.length > 0 && (
        <div className="space-y-1.5">
          <label htmlFor="job-drive" className="block text-sm font-medium text-fg">
            {t('jobs.drive')}
          </label>
          <select id="job-drive" name="driveId" className={INPUT} defaultValue="">
            <option value="">{t('jobs.noDrive')}</option>
            {drives.map((drive) => (
              <option key={drive.id} value={drive.id}>
                {drive.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <p className="text-xs text-fg-muted">{t('jobs.draftNote')}</p>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? t('saving') : t('jobs.save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
