'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { LeadDetail } from '@akechi/contracts';
import { LOGGABLE_ACTIVITY_KINDS } from '@akechi/contracts';
import { Button, Can, controlClass } from '@akechi/ui';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

const INPUT = controlClass('sm');

/**
 * One enquiry, end to end.
 *
 * The panels are ordered by what a counsellor does with the record rather than by how the data is
 * shaped: log what just happened, book the next thing, then — only if there is one — deal with the
 * duplicate. The duplicate panel is absent entirely when there is nothing to merge, because a
 * permanently visible "merge" control on a clean record invites somebody to go looking.
 */
export function LeadClient({
  detail,
  members,
  courses,
}: {
  detail: LeadDetail;
  members: { id: string; name: string }[];
  courses: { id: string; title: string }[];
}) {
  const t = useTranslations('crm');
  const { lead } = detail;

  return (
    <section aria-labelledby="lead-heading" className="mx-auto w-full max-w-4xl">
      <p className="mb-2 text-sm">
        <Link href="/crm" className="text-fg-muted hover:underline">
          ← {t('title')}
        </Link>
      </p>

      <header className="mb-6">
        <h1 id="lead-heading" className="text-xl font-semibold text-fg">
          {lead.name}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">
          {[lead.email, lead.phone].filter(Boolean).join(' · ') || t('noContact')}
        </p>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={t('column.stage')} value={lead.stageName} />
          <Fact label={t('column.owner')} value={lead.ownerName ?? t('unassigned')} />
          <Fact label={t('column.source')} value={t(`source.${lead.source}`)} />
          <Fact label={t('column.course')} value={lead.courseTitle ?? '—'} />
        </dl>
        {lead.lostReason ? (
          <p className="mt-3 rounded-md border border-border p-3 text-sm text-fg">
            <span className="font-medium">{t('lostReason')}: </span>
            {lead.lostReason}
          </p>
        ) : null}
        {lead.utmCampaign || lead.utmSource ? (
          <p className="mt-2 text-xs text-fg-muted">
            {t('attribution', {
              source: lead.utmSource ?? '—',
              medium: lead.utmMedium ?? '—',
              campaign: lead.utmCampaign ?? '—',
            })}
          </p>
        ) : null}
      </header>

      <Can permission="crm.lead.assign">
        <AssignPanel leadId={lead.id} ownerId={lead.ownerId} members={members} />
      </Can>

      {detail.duplicates.length > 0 ? <MergePanel detail={detail} /> : null}

      <Can permission="crm.application.create">
        <ApplicationPanel detail={detail} courses={courses} />
      </Can>

      <Can permission="crm.task.create">
        <TaskPanel detail={detail} members={members} />
      </Can>

      <Can permission="crm.activity.create">
        <LogPanel leadId={lead.id} />
      </Can>

      <Timeline detail={detail} />
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="text-sm text-fg">{value}</dd>
    </div>
  );
}

/** A small hook for the write panels below: one busy flag, one error, one refresh. */
function useAction() {
  const tc = useTranslations('common');
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(url: string, init: RequestInit, after?: () => void) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { headers: { 'content-type': 'application/json' }, ...init });
      if (!res.ok) throw new Error(await problemMessage(res));
      after?.();
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}

function Panel({
  title,
  help,
  error,
  children,
}: {
  title: string;
  help?: string;
  error: string | null;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-4 rounded-lg border border-border p-4">
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      {help ? <p className="mt-1 text-xs text-fg-muted">{help}</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      {children}
    </section>
  );
}

function AssignPanel({
  leadId,
  ownerId,
  members,
}: {
  leadId: string;
  ownerId: string | null;
  members: { id: string; name: string }[];
}) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { busy, error, run } = useAction();
  const [selected, setSelected] = useState(ownerId ?? '');

  return (
    <Panel title={t('assign.title')} help={t('assign.help')} error={error}>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label htmlFor="lead-owner" className="block text-sm font-medium text-fg">
            {t('column.owner')}
          </label>
          <select
            id="lead-owner"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className={`${INPUT} w-56`}
          >
            <option value="">{t('unassigned')}</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={() =>
            void run(`/api/crm/leads/${leadId}/assign`, {
              method: 'POST',
              body: JSON.stringify({ ownerId: selected || null }),
            })
          }
        >
          {tc('save')}
        </Button>
      </div>
    </Panel>
  );
}

/**
 * Merging (FR-CRM-6). The copy says what actually happens, because "merge" means different things
 * in different products: the history moves onto this record, the duplicates stop appearing, and
 * nothing is deleted.
 */
function MergePanel({ detail }: { detail: LeadDetail }) {
  const t = useTranslations('crm');
  const { busy, error, run } = useAction();
  const [chosen, setChosen] = useState<string[]>([]);

  function toggle(id: string) {
    setChosen((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  return (
    <Panel title={t('merge.title', { count: detail.duplicates.length })} help={t('merge.help')} error={error}>
      <ul className="mt-3 space-y-2">
        {detail.duplicates.map((duplicate) => (
          <li key={duplicate.id} className="flex items-center gap-3 rounded-md border border-border p-3">
            <input
              type="checkbox"
              id={`dup-${duplicate.id}`}
              checked={chosen.includes(duplicate.id)}
              onChange={() => toggle(duplicate.id)}
            />
            <label htmlFor={`dup-${duplicate.id}`} className="text-sm text-fg">
              {duplicate.name}
              <span className="block text-xs text-fg-muted">
                {[duplicate.email, duplicate.phone].filter(Boolean).join(' · ')} ·{' '}
                {new Date(duplicate.createdAt).toLocaleDateString()}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Can permission="crm.lead.merge">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="mt-3"
          disabled={chosen.length === 0}
          loading={busy}
          onClick={() =>
            void run(
              '/api/crm/leads/merge',
              {
                method: 'POST',
                body: JSON.stringify({ primaryId: detail.lead.id, duplicateIds: chosen }),
              },
              () => setChosen([]),
            )
          }
        >
          {t('merge.action', { count: chosen.length })}
        </Button>
      </Can>
    </Panel>
  );
}

/** Applications taken from this enquiry, and the button that takes another. */
function ApplicationPanel({
  detail,
  courses,
}: {
  detail: LeadDetail;
  courses: { id: string; title: string }[];
}) {
  const t = useTranslations('crm');
  const { busy, error, run } = useAction();
  const [courseId, setCourseId] = useState(detail.lead.courseId ?? '');

  return (
    <Panel title={t('applications.title')} help={t('applications.help')} error={error}>
      {detail.applications.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {detail.applications.map((application) => (
            <li key={application.id} className="rounded-md border border-border p-3 text-sm">
              <Link href="/crm/applications" className="font-medium text-fg hover:underline">
                {application.reference}
              </Link>
              <span className="block text-xs text-fg-muted">
                {application.courseTitle} · {t(`applicationStatus.${application.status}`)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {courses.length === 0 ? (
        <p className="mt-3 text-xs text-fg-muted">{t('applications.noCourses')}</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <label htmlFor="application-course" className="block text-sm font-medium text-fg">
              {t('newForm.course')}
            </label>
            <select
              id="application-course"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className={`${INPUT} w-64`}
            >
              <option value="">{t('applications.pickCourse')}</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={!courseId}
            loading={busy}
            onClick={() =>
              void run('/api/crm/applications', {
                method: 'POST',
                body: JSON.stringify({ leadId: detail.lead.id, courseId }),
              })
            }
          >
            {t('applications.create')}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function TaskPanel({ detail, members }: { detail: LeadDetail; members: { id: string; name: string }[] }) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { busy, error, run } = useAction();
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [assignee, setAssignee] = useState('');

  const open = detail.tasks.filter((task) => task.completedAt === null);

  return (
    <Panel title={t('tasks.title')} help={t('tasks.help')} error={error}>
      {open.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {open.map((task) => (
            <li
              key={task.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
            >
              <span className="text-sm text-fg">
                {task.title}
                <span className="block text-xs text-fg-muted">
                  {new Date(task.dueAt).toLocaleString()}
                  {task.assigneeName ? ` · ${task.assigneeName}` : ''}
                </span>
              </span>
              <Can permission="crm.task.update">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  loading={busy}
                  onClick={() =>
                    void run(`/api/crm/tasks/${task.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ completed: true }),
                    })
                  }
                >
                  {t('tasks.done')}
                </Button>
              </Can>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="task-title" className="block text-sm font-medium text-fg">
            {t('tasks.what')}
          </label>
          <input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="task-due" className="block text-sm font-medium text-fg">
            {t('tasks.when')}
          </label>
          <input
            id="task-due"
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className={INPUT}
          />
        </div>
        {members.length > 0 ? (
          <div className="space-y-1.5">
            <label htmlFor="task-assignee" className="block text-sm font-medium text-fg">
              {t('tasks.who')}
            </label>
            <select
              id="task-assignee"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              className={INPUT}
            >
              <option value="">{t('tasks.defaultAssignee')}</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="mt-3"
        disabled={!title || !dueAt}
        loading={busy}
        onClick={() =>
          void run(
            `/api/crm/leads/${detail.lead.id}/tasks`,
            {
              method: 'POST',
              body: JSON.stringify({
                title,
                dueAt: new Date(dueAt).toISOString(),
                assignedTo: assignee || null,
              }),
            },
            () => {
              setTitle('');
              setDueAt('');
            },
          )
        }
      >
        {tc('save')}
      </Button>
    </Panel>
  );
}

function LogPanel({ leadId }: { leadId: string }) {
  const t = useTranslations('crm');
  const { busy, error, run } = useAction();
  const [kind, setKind] = useState<string>('CALL');
  const [body, setBody] = useState('');
  const [minutes, setMinutes] = useState('');

  const timed = kind === 'CALL' || kind === 'MEETING';

  return (
    <Panel title={t('log.title')} help={t('log.help')} error={error}>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="log-kind" className="block text-sm font-medium text-fg">
            {t('log.kind')}
          </label>
          <select id="log-kind" value={kind} onChange={(e) => setKind(e.target.value)} className={INPUT}>
            {LOGGABLE_ACTIVITY_KINDS.map((option) => (
              <option key={option} value={option}>
                {t(`activityKind.${option}`)}
              </option>
            ))}
          </select>
        </div>
        {timed ? (
          <div className="space-y-1.5">
            <label htmlFor="log-minutes" className="block text-sm font-medium text-fg">
              {t('log.minutes')}
            </label>
            <input
              id="log-minutes"
              type="number"
              min={0}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              className={INPUT}
            />
          </div>
        ) : null}
      </div>
      <div className="mt-3 space-y-1.5">
        <label htmlFor="log-body" className="block text-sm font-medium text-fg">
          {t('log.body')}
        </label>
        <textarea
          id="log-body"
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="w-full rounded-md border border-border bg-surface p-2 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="mt-3"
        loading={busy}
        onClick={() =>
          void run(
            `/api/crm/leads/${leadId}/activities`,
            {
              method: 'POST',
              body: JSON.stringify({
                kind,
                body: body || null,
                durationMinutes: timed && minutes ? Number(minutes) : null,
              }),
            },
            () => {
              setBody('');
              setMinutes('');
            },
          )
        }
      >
        {t('log.action')}
      </Button>
    </Panel>
  );
}

/** Append-only: there is no edit and no delete, which is what makes it worth reading. */
function Timeline({ detail }: { detail: LeadDetail }) {
  const t = useTranslations('crm');

  return (
    <section className="rounded-lg border border-border p-4">
      <h2 className="text-sm font-semibold text-fg">{t('timeline.title')}</h2>
      {detail.activities.length === 0 ? (
        <p className="mt-2 text-xs text-fg-muted">{t('timeline.empty')}</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {detail.activities.map((activity) => (
            <li key={activity.id} className="border-s-2 border-border ps-3">
              <p className="text-sm text-fg">
                {activity.kind === 'STAGE_CHANGE'
                  ? t('timeline.moved', {
                      from: activity.fromStageName ?? '—',
                      to: activity.toStageName ?? '—',
                    })
                  : activity.kind === 'ASSIGNED'
                    ? t('timeline.assigned')
                    : t(`activityKind.${activity.kind}`)}
                {activity.durationMinutes !== null
                  ? ` · ${t('timeline.minutes', { minutes: activity.durationMinutes })}`
                  : ''}
              </p>
              {activity.body ? <p className="mt-0.5 text-sm text-fg-muted">{activity.body}</p> : null}
              <p className="mt-0.5 text-xs text-fg-muted">
                {new Date(activity.occurredAt).toLocaleString()}
                {activity.actorName ? ` · ${activity.actorName}` : ''}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
