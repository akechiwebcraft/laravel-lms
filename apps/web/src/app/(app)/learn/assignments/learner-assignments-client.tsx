'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { LearnerAssignment } from '@akechi/contracts';
import { Button, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { Attachments } from '../../../../components/attachments';
import { useRefresh } from '../../../../lib/use-refresh';

/**
 * The learner's assignments: what is due, what they handed in, and — once a marker has been —
 * what it earned, including the late deduction stated plainly rather than folded silently into
 * the number.
 */
export function LearnerAssignmentsClient({ items }: { items: LearnerAssignment[] }) {
  const t = useTranslations('myAssignments');

  return (
    <section aria-labelledby="my-assignments-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="my-assignments-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.action'), href: '/learn' }}
        />
      ) : (
        <ul className="space-y-4">
          {items.map((assignment) => (
            <AssignmentCard key={assignment.id} assignment={assignment} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AssignmentCard({ assignment }: { assignment: LearnerAssignment }) {
  const t = useTranslations('myAssignments');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const mine = assignment.mySubmission;
  const [text, setText] = useState(mine?.text ?? '');
  const [url, setUrl] = useState(mine?.url ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assign/assignments/${assignment.id}/submissions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(assignment.submissionKind === 'TEXT' ? { text } : { url }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  const inputClass = controlClass('md');

  return (
    <li className="rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg">{assignment.title}</h2>
          <p className="mt-1 text-sm text-fg-muted">{assignment.courseTitle ?? ''}</p>
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
            <span>{t('outOf', { marks: assignment.maxMarks })}</span>
            <span>
              {assignment.dueAt
                ? t('dueOn', { date: new Date(assignment.dueAt).toLocaleString() })
                : t('noDeadline')}
            </span>
            {assignment.latePolicy === 'PENALISED' ? (
              <span>{t('penalty', { percent: assignment.latePenaltyPercentPerDay })}</span>
            ) : null}
          </p>
        </div>
      </div>

      {assignment.description ? (
        <p className="mt-3 whitespace-pre-wrap text-sm text-fg-muted">{assignment.description}</p>
      ) : null}

      {mine ? (
        <div className="mt-3 rounded-md border border-border p-3">
          <p className="text-xs text-fg-muted">
            {t('handedIn', { date: new Date(mine.submittedAt).toLocaleString() })}
            {mine.late ? ` · ${t('late', { days: mine.daysLate })}` : ''}
          </p>
          {mine.finalMarks !== null ? (
            <p className="mt-2 text-sm font-medium text-fg">
              {t('marked', { final: mine.finalMarks, max: assignment.maxMarks })}
              {mine.penaltyPercent > 0 ? ` · ${t('deducted', { percent: mine.penaltyPercent })}` : ''}
            </p>
          ) : (
            <p className="mt-2 text-sm text-fg-muted">{t('awaitingMark')}</p>
          )}
          {mine.feedback ? (
            <p className="mt-2 text-sm text-fg-muted">{t('feedback', { feedback: mine.feedback })}</p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {/*
        A file assignment has no submit button, because uploading the work *is* handing it in —
        the API refuses the ordinary submit route for this kind. The files stay editable until a
        marker has been, which is exactly what `canSubmit` already tracks.
      */}
      {assignment.submissionKind === 'FILE' ? (
        <div className="mt-3 space-y-2">
          <h3 className="text-sm font-medium text-fg">{t('yourFiles')}</h3>
          <Attachments
            items={mine?.files ?? []}
            uploadUrl={
              assignment.canSubmit ? `/api/assign/learn/assignments/${assignment.id}/files` : undefined
            }
            downloadUrl={(file) => `/api/assign/learn/files/${file.id}/content`}
            deleteUrl={assignment.canSubmit ? (file) => `/api/assign/learn/files/${file.id}` : undefined}
            uploadLabel={t('addFile')}
            emptyLabel={t('noFiles')}
          />
          {assignment.canSubmit ? (
            <p className="text-xs text-fg-muted">{t('fileHint')}</p>
          ) : (
            <p className="text-sm text-fg-muted">{assignment.blockedReason}</p>
          )}
        </div>
      ) : assignment.canSubmit ? (
        <form onSubmit={(e) => void submit(e)} className="mt-3 space-y-2">
          {assignment.submissionKind === 'TEXT' ? (
            <>
              <label htmlFor={`text-${assignment.id}`} className="block text-sm font-medium text-fg">
                {t('yourWork')}
              </label>
              <textarea
                id={`text-${assignment.id}`}
                rows={6}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className={`${inputClass} min-h-[8rem] py-2`}
              />
            </>
          ) : (
            <>
              <label htmlFor={`url-${assignment.id}`} className="block text-sm font-medium text-fg">
                {t('yourLink')}
              </label>
              <input
                id={`url-${assignment.id}`}
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className={inputClass}
              />
            </>
          )}
          <div className="flex justify-end">
            <Button type="submit" loading={busy || refreshing}>
              {mine ? t('resubmit') : t('submit')}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-3 text-sm text-fg-muted">{assignment.blockedReason}</p>
      )}
    </li>
  );
}
