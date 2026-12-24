'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Assignment, LatePolicy, RubricCriterion, Submission, SubmissionList } from '@akechi/contracts';
import { Button, Can, controlClass } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { Attachments } from '../../../../components/attachments';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const POLICIES: LatePolicy[] = ['BLOCKED', 'PENALISED', 'ALLOWED'];

/**
 * The assignment editor and its grading queue.
 *
 * A marker enters the mark **the work earned**; the late penalty is the system's to apply, and
 * the row shows both numbers so nobody has to reverse-engineer the deduction. Returning a
 * submission records the mark and reopens the door — it is a request for more work, not a grade.
 */
export function AssignmentDetailClient({
  assignment,
  submissions,
}: {
  assignment: Assignment;
  submissions: SubmissionList | null;
}) {
  const t = useTranslations('assignments');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    dueAt: assignment.dueAt ? toLocalInput(assignment.dueAt) : '',
    latePolicy: assignment.latePolicy,
    latePenaltyPercentPerDay: String(assignment.latePenaltyPercentPerDay),
    allowResubmission: assignment.allowResubmission,
    maxMarks: String(assignment.maxMarks),
  });

  async function send(path: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assign/${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const inputClass = controlClass('md');

  return (
    <section aria-labelledby="assignment-heading" className="mx-auto w-full max-w-3xl">
      <Link
        href="/assignments"
        className="mb-4 inline-flex items-center gap-1 rounded text-sm text-fg-muted hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon name="ChevronDown" size={14} className="rotate-90" aria-hidden />
        {t('backToList')}
      </Link>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 id="assignment-heading" className="text-xl font-semibold text-fg">
            {assignment.title}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {assignment.courseTitle ?? ''} · {t(`type.${assignment.type}`)} ·{' '}
            {t('outOf', { marks: assignment.maxMarks })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
            {t(`status.${assignment.status}`)}
          </span>
          <Can permission="assign.assignment.publish">
            {assignment.status === 'DRAFT' ? (
              <Button
                loading={busy || refreshing}
                onClick={() => void send(`assignments/${assignment.id}/publish`, 'POST')}
              >
                {t('publish')}
              </Button>
            ) : null}
            {assignment.status === 'PUBLISHED' ? (
              <Button
                variant="secondary"
                loading={busy || refreshing}
                onClick={() => void send(`assignments/${assignment.id}/close`, 'POST')}
              >
                {t('close')}
              </Button>
            ) : null}
          </Can>
        </div>
      </header>

      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <section
        aria-labelledby="rules-heading"
        className="mb-6 rounded-lg border border-border bg-surface p-4"
      >
        <h2 id="rules-heading" className="mb-3 text-sm font-semibold text-fg">
          {t('rules.heading')}
        </h2>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(`assignments/${assignment.id}`, 'PATCH', {
              dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
              latePolicy: form.latePolicy,
              latePenaltyPercentPerDay: Number(form.latePenaltyPercentPerDay),
              allowResubmission: form.allowResubmission,
              maxMarks: Number(form.maxMarks),
            });
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="due-at" className="block text-sm font-medium text-fg">
              {t('rules.dueAt')}
            </label>
            <input
              id="due-at"
              type="datetime-local"
              value={form.dueAt}
              onChange={(e) => setForm((prev) => ({ ...prev, dueAt: e.target.value }))}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="late-policy" className="block text-sm font-medium text-fg">
              {t('rules.latePolicy')}
            </label>
            <select
              id="late-policy"
              value={form.latePolicy}
              onChange={(e) => setForm((prev) => ({ ...prev, latePolicy: e.target.value as LatePolicy }))}
              className={inputClass}
            >
              {POLICIES.map((policy) => (
                <option key={policy} value={policy}>
                  {t(`policy.${policy}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="late-penalty" className="block text-sm font-medium text-fg">
              {t('rules.penaltyPerDay')}
            </label>
            <input
              id="late-penalty"
              type="number"
              min={0}
              max={100}
              value={form.latePenaltyPercentPerDay}
              disabled={form.latePolicy !== 'PENALISED'}
              onChange={(e) => setForm((prev) => ({ ...prev, latePenaltyPercentPerDay: e.target.value }))}
              className={`${inputClass} disabled:opacity-60`}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="max-marks" className="block text-sm font-medium text-fg">
              {t('rules.maxMarks')}
            </label>
            <input
              id="max-marks"
              type="number"
              min={0.5}
              step="0.5"
              value={form.maxMarks}
              onChange={(e) => setForm((prev) => ({ ...prev, maxMarks: e.target.value }))}
              className={inputClass}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-fg sm:col-span-2">
            <input
              type="checkbox"
              checked={form.allowResubmission}
              onChange={(e) => setForm((prev) => ({ ...prev, allowResubmission: e.target.checked }))}
              className="h-4 w-4 rounded border-border text-brand focus:ring-brand"
            />
            {t('rules.allowResubmission')}
          </label>
          <Can permission="assign.assignment.update">
            <div className="sm:col-span-2 sm:justify-self-end">
              <Button type="submit" loading={busy || refreshing}>
                {tc('save')}
              </Button>
            </div>
          </Can>
        </form>
      </section>

      <RubricPanel assignment={assignment} send={send} busy={busy} />

      {submissions ? <Grading submissions={submissions} rubric={assignment.rubric} /> : null}
    </section>
  );
}

/**
 * The rubric (FR-ASG-4): the lines the work is judged on, and what each is worth.
 *
 * Editing it is editing the assignment — same permission, same panel style — and the total is
 * shown as it is being typed, because that total *becomes* what the assignment is out of. The
 * whole rubric is sent in one PUT: half-applied criteria would leave the assignment marked out of
 * a number nobody chose.
 */
function RubricPanel({
  assignment,
  send,
  busy,
}: {
  assignment: Assignment;
  send: (path: string, method: string, body?: unknown) => Promise<boolean>;
  busy: boolean;
}) {
  const t = useTranslations('assignments');
  const tc = useTranslations('common');
  const [rows, setRows] = useState(
    assignment.rubric.map((criterion) => ({
      title: criterion.title,
      description: criterion.description ?? '',
      maxMarks: String(criterion.maxMarks),
    })),
  );

  const total = rows.reduce((sum, row) => sum + (Number(row.maxMarks) || 0), 0);
  const inputClass = controlClass('md');

  return (
    <section aria-labelledby="rubric-heading" className="mb-6 rounded-lg border border-border bg-surface p-4">
      <h2 id="rubric-heading" className="text-sm font-semibold text-fg">
        {t('rubric.heading')}
      </h2>
      <p className="mb-3 mt-1 text-xs text-fg-muted">{t('rubric.hint')}</p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(`assignments/${assignment.id}/rubric`, 'PUT', {
            criteria: rows
              .filter((row) => row.title.trim())
              .map((row) => ({
                title: row.title.trim(),
                description: row.description.trim() || null,
                maxMarks: Number(row.maxMarks),
                levels: [],
              })),
          });
        }}
        className="space-y-3"
      >
        {rows.length === 0 ? <p className="text-sm text-fg-muted">{t('rubric.none')}</p> : null}
        {rows.map((row, index) => (
          <div key={index} className="grid gap-2 sm:grid-cols-[1fr_6rem_auto]">
            <div className="space-y-1.5">
              <label htmlFor={`criterion-${index}`} className="block text-xs font-medium text-fg">
                {t('rubric.criterion', { no: index + 1 })}
              </label>
              <input
                id={`criterion-${index}`}
                value={row.title}
                onChange={(e) =>
                  setRows((prev) => prev.map((r, i) => (i === index ? { ...r, title: e.target.value } : r)))
                }
                className={inputClass}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`criterion-marks-${index}`} className="block text-xs font-medium text-fg">
                {t('rubric.outOf')}
              </label>
              <input
                id={`criterion-marks-${index}`}
                type="number"
                min={0.01}
                step="0.5"
                value={row.maxMarks}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((r, i) => (i === index ? { ...r, maxMarks: e.target.value } : r)),
                  )
                }
                className={inputClass}
              />
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`${t('rubric.remove')}: ${row.title || index + 1}`}
                onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
              >
                <Icon name="X" size={16} />
              </Button>
            </div>
          </div>
        ))}

        <Can permission="assign.assignment.update">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setRows((prev) => [...prev, { title: '', description: '', maxMarks: '5' }])}
            >
              <Icon name="Plus" size={16} />
              {t('rubric.add')}
            </Button>
            <div className="flex items-center gap-3">
              {rows.length > 0 ? (
                <span className="text-xs text-fg-muted">{t('rubric.total', { total })}</span>
              ) : null}
              <Button type="submit" loading={busy}>
                {tc('save')}
              </Button>
            </div>
          </div>
        </Can>
      </form>
    </section>
  );
}

function Grading({ submissions, rubric }: { submissions: SubmissionList; rubric: RubricCriterion[] }) {
  const t = useTranslations('assignments');
  return (
    <section aria-labelledby="submissions-heading">
      <h2 id="submissions-heading" className="mb-3 text-sm font-semibold text-fg">
        {t('submissions.heading', { count: submissions.items.length })}
      </h2>
      {submissions.items.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('submissions.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {submissions.items.map((submission) => (
            <SubmissionRow
              key={submission.id}
              submission={submission}
              maxMarks={submissions.maxMarks}
              rubric={rubric}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function SubmissionRow({
  submission,
  maxMarks,
  rubric,
}: {
  submission: Submission;
  maxMarks: number;
  rubric: RubricCriterion[];
}) {
  const t = useTranslations('assignments');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [awarded, setAwarded] = useState(submission.awarded === null ? '' : String(submission.awarded));
  const [feedback, setFeedback] = useState(submission.feedback ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One box per rubric line, seeded from what was given last time (FR-ASG-4).
  const [lines, setLines] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      rubric.map((criterion) => [
        criterion.id,
        String(submission.criterionMarks.find((mark) => mark.criterionId === criterion.id)?.awarded ?? ''),
      ]),
    ),
  );

  const hasRubric = rubric.length > 0;
  // With a rubric the total is the sum of the lines, shown live — the marker never types it, so
  // seeing it add up as they go is the only way they know where they have got to.
  const rubricTotal = rubric.reduce((sum, criterion) => sum + (Number(lines[criterion.id]) || 0), 0);
  const rubricComplete = rubric.every((criterion) => (lines[criterion.id] ?? '') !== '');
  const canGrade = hasRubric ? rubricComplete : awarded !== '';

  async function grade(returnForRevision: boolean) {
    if (!canGrade) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assign/submissions/${submission.id}/grade`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          hasRubric
            ? {
                criteria: rubric.map((criterion) => ({
                  criterionId: criterion.id,
                  awarded: Number(lines[criterion.id]),
                  comment: null,
                })),
                feedback: feedback || null,
                returnForRevision,
              }
            : { awarded: Number(awarded), feedback: feedback || null, returnForRevision },
        ),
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
          <p className="text-sm font-medium text-fg">{submission.learnerRef}</p>
          <p className="mt-1 text-xs text-fg-muted">
            {t('submissions.submittedAt', { date: new Date(submission.submittedAt).toLocaleString() })}
            {submission.late ? ` · ${t('submissions.late', { days: submission.daysLate })}` : ''}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
          {t(`submissionStatus.${submission.status}`)}
        </span>
      </div>

      {submission.text ? (
        <p className="mt-3 whitespace-pre-wrap rounded-md border border-border p-3 text-sm text-fg">
          {submission.text}
        </p>
      ) : null}
      {submission.url ? (
        <p className="mt-3 text-sm">
          <a
            href={submission.url}
            rel="noreferrer noopener"
            target="_blank"
            className="text-brand underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {submission.url}
          </a>
        </p>
      ) : null}
      {submission.files.length > 0 ? (
        <div className="mt-3">
          <h4 className="mb-2 text-xs font-medium uppercase tracking-wide text-fg-muted">{t('files')}</h4>
          {/*
            Read-only for the marker: no upload target and no delete target, so the same component
            that lets a learner manage their own hand-in cannot be used to alter it here. The
            download goes through the submission it belongs to, which is what the API authorised.
          */}
          <Attachments
            items={submission.files}
            downloadUrl={(file) => `/api/assign/submissions/${submission.id}/files/${file.id}/content`}
            emptyLabel={t('noFiles')}
          />
        </div>
      ) : null}

      {submission.awarded !== null ? (
        <p className="mt-3 text-sm text-fg">
          {t('submissions.awarded', {
            awarded: submission.awarded,
            max: maxMarks,
            final: submission.finalMarks ?? 0,
          })}
          {submission.penaltyPercent > 0
            ? ` · ${t('submissions.penalty', { percent: submission.penaltyPercent })}`
            : ''}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <Can permission="assign.submission.grade">
        {hasRubric ? (
          <div className="mt-3 space-y-2">
            {rubric.map((criterion) => (
              <div key={criterion.id} className="grid gap-2 sm:grid-cols-[1fr_7rem]">
                <div>
                  <p className="text-sm text-fg">{criterion.title}</p>
                  {criterion.description ? (
                    <p className="text-caption text-fg-muted">{criterion.description}</p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor={`criterion-${submission.id}-${criterion.id}`}
                    className="block text-xs font-medium text-fg"
                  >
                    {t('submissions.mark', { max: criterion.maxMarks })}
                  </label>
                  <input
                    id={`criterion-${submission.id}-${criterion.id}`}
                    type="number"
                    min={0}
                    max={criterion.maxMarks}
                    step="0.5"
                    value={lines[criterion.id] ?? ''}
                    onChange={(e) => setLines((prev) => ({ ...prev, [criterion.id]: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>
            ))}
            <p aria-live="polite" className="text-xs text-fg-muted">
              {t('submissions.rubricTotal', { total: rubricTotal, max: maxMarks })}
            </p>
          </div>
        ) : null}

        <div className="mt-3 grid gap-3 sm:grid-cols-[7rem_1fr_auto]">
          {hasRubric ? null : (
            <div className="space-y-1.5">
              <label htmlFor={`awarded-${submission.id}`} className="block text-xs font-medium text-fg">
                {t('submissions.mark', { max: maxMarks })}
              </label>
              <input
                id={`awarded-${submission.id}`}
                type="number"
                min={0}
                max={maxMarks}
                step="0.5"
                value={awarded}
                onChange={(e) => setAwarded(e.target.value)}
                className={inputClass}
              />
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor={`feedback-${submission.id}`} className="block text-xs font-medium text-fg">
              {t('submissions.feedback')}
            </label>
            <input
              id={`feedback-${submission.id}`}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex items-end gap-2">
            <Button
              size="sm"
              loading={busy || refreshing}
              disabled={!canGrade}
              onClick={() => void grade(false)}
            >
              {t('submissions.save')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={busy || refreshing}
              disabled={!canGrade}
              onClick={() => void grade(true)}
            >
              {t('submissions.return')}
            </Button>
          </div>
        </div>
      </Can>
    </li>
  );
}

function toLocalInput(iso: string): string {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
