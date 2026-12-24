'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  AttendanceStatus,
  LearnerLiveSession,
  LearnerLiveSessionList,
  LiveSession,
  LiveSessionList,
} from '@akechi/contracts';
import { Button, Can, controlClass, Dialog, EmptyState, Field, Input, Select, useConfirm } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { ListPagination } from '../../../components/ui/list-pagination';
import { pageCountOf, pageHref } from '../../../lib/page-href';
import { useFormErrors } from '../../../lib/use-form-errors';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const STATUSES: AttendanceStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];

/**
 * Live classes: the staff schedule with its register, or the learner's own list with a Join
 * button that only works when the door is open — and which opens the meeting in a new tab from
 * the link the server hands back, so the URL is never rendered into the page.
 */
export function LiveClient({
  staff,
  courses,
  learner,
}: {
  staff: LiveSessionList | null;
  courses: { id: string; title: string }[];
  learner: LearnerLiveSessionList | null;
}) {
  const t = useTranslations('live');
  const [open, setOpen] = useState(false);

  return (
    <section aria-labelledby="live-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="live-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{staff ? t('subtitleStaff') : t('subtitleLearner')}</p>
        </div>
        {staff ? (
          <Can permission="live.session.create">
            <Button onClick={() => setOpen(true)}>
              <Icon name="Plus" size={16} />
              {t('schedule')}
            </Button>
          </Can>
        ) : null}
      </header>

      {staff ? <StaffList sessions={staff} onSchedule={() => setOpen(true)} /> : null}
      {learner ? <LearnerList list={learner} /> : null}

      {open ? <ScheduleDialog courses={courses} onClose={() => setOpen(false)} /> : null}
    </section>
  );
}

function StaffList({ sessions, onSchedule }: { sessions: LiveSessionList; onSchedule: () => void }) {
  const t = useTranslations('live');

  if (sessions.items.length === 0) {
    return (
      <EmptyState
        title={t('empty.staffTitle')}
        description={t('empty.staffBody')}
        action={{ label: t('schedule'), onClick: onSchedule }}
      />
    );
  }

  return (
    <>
      <ul className="space-y-3">
        {sessions.items.map((session) => (
          <StaffRow key={session.id} session={session} />
        ))}
      </ul>
      <ListPagination
        page={sessions.page}
        pageCount={pageCountOf(sessions)}
        label={t('pagination')}
        hrefFor={(n) => pageHref('/live', {}, n)}
      />
    </>
  );
}

function StaffRow({ session }: { session: LiveSession }) {
  const t = useTranslations('live');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const confirm = useConfirm();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    // Naming the session in the title: `window.confirm` could only show one unstyled string, so
    // on a list of six sessions this asked "cancel this session?" with no way to tell which.
    const ok = await confirm({
      title: t('cancelTitle', { title: session.title }),
      description: t('cancelConfirm'),
      confirmLabel: t('cancel'),
      cancelLabel: tc('back'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/live/live/sessions/${session.id}/cancel`, { method: 'POST' });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  async function cancelSeries() {
    const ok = await confirm({
      title: t('cancelSeriesTitle', { title: session.title }),
      description: t('cancelSeriesConfirm'),
      confirmLabel: t('cancelSeries'),
      cancelLabel: tc('back'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/live/live/sessions/${session.id}/cancel-series`, { method: 'POST' });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg">{session.title}</h2>
          <p className="mt-1 text-sm text-fg-muted">
            {session.courseTitle ?? ''}
            {session.batchName ? ` · ${session.batchName}` : ` · ${t('wholeCourse')}`}
          </p>
          <p className="mt-2 text-xs text-fg-muted">
            {new Date(session.startsAt).toLocaleString()} – {new Date(session.endsAt).toLocaleTimeString()}
            {' · '}
            {t('attended', { present: session.presentCount, marked: session.attendanceMarked })}
            {session.room ? ` · ${session.room}` : ''}
            {session.hostName ? ` · ${t('hostedBy', { name: session.hostName })}` : ''}
            {session.seriesId ? ` · ${t('partOfSeries')}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
            {t(`status.${session.status}`)}
          </span>
          <Can permission="live.attendance.view">
            <Button size="sm" variant="secondary" onClick={() => setSheetOpen((value) => !value)}>
              {t('register')}
            </Button>
          </Can>
          {session.status === 'SCHEDULED' ? (
            <Can permission="live.session.update">
              <Button size="sm" variant="ghost" loading={busy || refreshing} onClick={() => void cancel()}>
                {t('cancel')}
              </Button>
              {/* Only for a class in a repeating set, and it calls off this one and everything
                  after it — never the weeks already held, which carry a register. */}
              {session.seriesId ? (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy || refreshing}
                  onClick={() => void cancelSeries()}
                >
                  {t('cancelSeries')}
                </Button>
              ) : null}
            </Can>
          ) : null}
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {sheetOpen ? (
        <>
          <CheckInCode session={session} />
          <Register sessionId={session.id} />
        </>
      ) : null}
    </li>
  );
}

/**
 * The self check-in code (FR-ATT-1) — the "QR" of the requirement, as a code that goes on the
 * screen in the room.
 *
 * It is shown beside the register rather than in the scheduling dialog because a code is set when
 * the class starts, not when it is planned, and because a code that lived on a saved record for a
 * fortnight before the class is a code that leaks. Clearing it closes self check-in.
 */
function CheckInCode({ session }: { session: LiveSession }) {
  const t = useTranslations('live');
  const tc = useTranslations('common');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(clear: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/live/live/sessions/${session.id}/check-in-code`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: clear ? null : code.trim().toUpperCase() }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setSaved(!clear);
      if (clear) setCode('');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Can permission="live.attendance.update">
      <div className="mt-3 rounded-md border border-border p-3">
        <p className="text-xs text-fg-muted">{t('checkIn.staffHelp')}</p>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {error}
          </p>
        ) : null}
        {saved ? <p className="mt-2 text-sm text-success">{t('checkIn.opened', { code })}</p> : null}
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <label htmlFor={`staff-code-${session.id}`} className="block text-xs font-medium text-fg">
              {t('checkIn.label')}
            </label>
            <input
              id={`staff-code-${session.id}`}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={controlClass('sm', 'w-32')}
            />
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={busy}
            disabled={code.trim().length < 4}
            onClick={() => void save(false)}
          >
            {t('checkIn.open')}
          </Button>
          <Button size="sm" variant="ghost" loading={busy} onClick={() => void save(true)}>
            {t('checkIn.close')}
          </Button>
        </div>
      </div>
    </Can>
  );
}

/**
 * The register, fetched when it is opened rather than with the list: a page of classes would
 * otherwise pull every enrolment on every course to render rows nobody has asked to see.
 */
function Register({ sessionId }: { sessionId: string }) {
  const t = useTranslations('live');
  const tc = useTranslations('common');
  const [rows, setRows] = useState<
    | {
        userId: string;
        name: string;
        email: string;
        status: AttendanceStatus | null;
        joinedAt: string | null;
      }[]
    | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/live/live/sessions/${sessionId}/attendance`);
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data: { rows: typeof rows } };
      setRows(body.data.rows ?? []);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  async function mark(userId: string, status: AttendanceStatus) {
    setBusy(true);
    try {
      const res = await fetch(`/api/live/live/sessions/${sessionId}/attendance`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entries: [{ userId, status }] }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data: { rows: typeof rows } };
      setRows(body.data.rows ?? []);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  if (rows === null) {
    return (
      <div className="mt-3">
        <Button size="sm" variant="secondary" loading={busy} onClick={() => void load()}>
          {t('loadRegister')}
        </Button>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-md border border-border p-3">
      {error ? (
        <p role="alert" className="mb-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('noLearners')}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.userId} className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm text-fg">{row.name}</p>
                <p className="text-xs text-fg-muted">
                  {row.joinedAt
                    ? t('joinedAt', { time: new Date(row.joinedAt).toLocaleTimeString() })
                    : t('neverJoined')}
                </p>
              </div>
              <Can permission="live.attendance.update">
                <div className="flex flex-wrap gap-1">
                  {STATUSES.map((status) => (
                    <Button
                      key={status}
                      size="sm"
                      variant={row.status === status ? 'primary' : 'ghost'}
                      loading={busy}
                      aria-pressed={row.status === status}
                      onClick={() => void mark(row.userId, status)}
                    >
                      {t(`attendance.${status}`)}
                    </Button>
                  ))}
                </div>
              </Can>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LearnerList({ list }: { list: LearnerLiveSessionList }) {
  const t = useTranslations('live');
  const tc = useTranslations('common');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function join(sessionId: string) {
    setBusyId(sessionId);
    setError(null);
    try {
      const res = await fetch(`/api/live/live/sessions/${sessionId}/join`, { method: 'POST' });
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data: { joinUrl: string } };
      // Opened rather than rendered: the link never becomes part of the page, and a new tab keeps
      // the learner's place in the LMS.
      window.open(body.data.joinUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusyId(null);
    }
  }

  if (list.items.length === 0) {
    return (
      <EmptyState
        title={t('empty.learnerTitle')}
        description={t('empty.learnerBody')}
        action={{ label: t('empty.action'), href: '/learn' }}
      />
    );
  }

  return (
    <>
      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <ul className="space-y-3">
        {list.items.map((session) => (
          <li key={session.id} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-fg">{session.title}</h2>
                <p className="mt-1 text-sm text-fg-muted">{session.courseTitle ?? ''}</p>
                <p className="mt-2 text-xs text-fg-muted">
                  {new Date(session.startsAt).toLocaleString()} –{' '}
                  {new Date(session.endsAt).toLocaleTimeString()}
                </p>
                {session.myAttendance ? (
                  <p className="mt-1 text-xs text-fg-muted">
                    {t('yourAttendance', { status: t(`attendance.${session.myAttendance}`) })}
                  </p>
                ) : null}
                {session.blockedReason ? (
                  <p className="mt-1 text-xs text-fg-muted">{session.blockedReason}</p>
                ) : null}
              </div>
              <Button
                loading={busyId === session.id}
                disabled={!session.canJoin}
                onClick={() => void join(session.id)}
              >
                {t('join')}
              </Button>
            </div>
            <LearnerAttendance session={session} />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The learner's own two attendance acts, on the class they belong to (FR-ATT-1/3).
 *
 * Check-in shows only while the class is running — a code box on a class next Tuesday is an
 * invitation to type a code that cannot work. Asking for a correction shows only once the class
 * is over, because a dispute about what a register says needs a register to have been taken.
 */
function LearnerAttendance({ session }: { session: LearnerLiveSession }) {
  const t = useTranslations('live');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const now = Date.now();
  const running = now >= Date.parse(session.startsAt) && now <= Date.parse(session.endsAt);
  const over = now > Date.parse(session.endsAt);

  const inputClass = controlClass('sm', 'w-auto');

  async function post(path: string, body: unknown, message: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setDone(message);
      setAsking(false);
      setReason('');
      setCode('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  if (!running && !over) return null;

  return (
    <div className="mt-3 border-t border-border pt-3">
      {error ? (
        <p role="alert" className="mb-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      {done ? <p className="mb-2 text-sm text-success">{done}</p> : null}

      {running ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <label htmlFor={`code-${session.id}`} className="block text-xs font-medium text-fg">
              {t('checkIn.label')}
            </label>
            <input
              id={`code-${session.id}`}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputClass} w-32`}
            />
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={busy || refreshing}
            disabled={code.trim().length === 0}
            onClick={() =>
              void post(
                `/api/live/live/sessions/${session.id}/check-in`,
                { code: code.trim() },
                t('checkIn.done'),
              )
            }
          >
            {t('checkIn.action')}
          </Button>
        </div>
      ) : null}

      {over ? (
        asking ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <label htmlFor={`reason-${session.id}`} className="block text-xs font-medium text-fg">
                {t('regularize.reason')}
              </label>
              <input
                id={`reason-${session.id}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={`${inputClass} w-full`}
              />
            </div>
            <Button
              size="sm"
              loading={busy || refreshing}
              disabled={reason.trim().length < 5}
              onClick={() =>
                void post(
                  `/api/live/live/sessions/${session.id}/regularizations`,
                  // A correction request always asks to be marked present; excusing someone is a
                  // judgement the decider makes, and offering it as a self-service dropdown would
                  // invite the wrong request.
                  { requestedStatus: 'PRESENT', reason: reason.trim() },
                  t('regularize.done'),
                )
              }
            >
              {tc('save')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {tc('cancel')}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
            {t('regularize.action')}
          </Button>
        )
      ) : null}
    </div>
  );
}

function ScheduleDialog({
  courses,
  onClose,
}: {
  courses: { id: string; title: string }[];
  onClose: () => void;
}) {
  const t = useTranslations('live');
  const tc = useTranslations('common');
  // The dialog unmounts on close, so nothing here watches the pending flag — but the refresh
  // still goes through the hook, so there is exactly one way to invalidate in this codebase.
  const { refresh } = useRefresh();
  const [form, setForm] = useState({
    courseId: courses[0]?.id ?? '',
    title: '',
    joinUrl: '',
    room: '',
    startsAt: '',
    endsAt: '',
    frequency: '' as '' | 'DAILY' | 'WEEKLY',
    count: '4',
  });
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();
  /**
   * Only offered after a clash has actually been reported. Presenting "schedule anyway" up
   * front invites somebody to tick it pre-emptively, which would turn the check off for
   * everyone who found the checkbox before they found a conflict.
   */
  const [clashed, setClashed] = useState(false);
  const [ignoreConflicts, setIgnoreConflicts] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    reset();
    try {
      const res = await fetch('/api/live/live/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          courseId: form.courseId,
          title: form.title,
          joinUrl: form.joinUrl,
          room: form.room.trim() || null,
          startsAt: new Date(form.startsAt).toISOString(),
          endsAt: new Date(form.endsAt).toISOString(),
          ...(form.frequency
            ? { repeat: { frequency: form.frequency, daysOfWeek: [], count: Number(form.count) || 2 } }
            : {}),
          ignoreConflicts,
        }),
      });
      if (!res.ok) {
        // 409 is the clash; it is the one failure the scheduler can choose to override.
        if (res.status === 409) setClashed(true);
        await capture(res);
        return;
      }
      onClose();
      refresh();
    } catch {
      fail(tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('form.title')}
      closeLabel={tc('close')}
      size="sm"
      footer={
        courses.length === 0 ? (
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('close')}
          </Button>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button
              type="submit"
              form="live-form"
              loading={busy}
              disabled={form.title.trim().length < 3 || !form.joinUrl}
            >
              {tc('save')}
            </Button>
          </>
        )
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {courses.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('form.noCourses')}</p>
      ) : (
        <form id="live-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          <Field label={t('form.name')} required error={fieldError('title')}>
            <Input
              required
              minLength={3}
              value={form.title}
              onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
            />
          </Field>
          <Field label={t('form.course')} error={fieldError('courseId')}>
            <Select
              value={form.courseId}
              onChange={(e) => setForm((prev) => ({ ...prev, courseId: e.target.value }))}
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </Field>
          {/* Each hint was a loose <p> next to its input — visible, but not announced with the
              field, because nothing connected the two. `<Field hint>` wires aria-describedby. */}
          <Field
            label={t('form.joinUrl')}
            hint={t('form.joinUrlHint')}
            required
            error={fieldError('joinUrl')}
          >
            <Input
              type="url"
              required
              placeholder="https://"
              value={form.joinUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, joinUrl: e.target.value }))}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('form.startsAt')} required error={fieldError('startsAt')}>
              <Input
                type="datetime-local"
                required
                value={form.startsAt}
                onChange={(e) => setForm((prev) => ({ ...prev, startsAt: e.target.value }))}
              />
            </Field>
            <Field label={t('form.endsAt')} required error={fieldError('endsAt')}>
              <Input
                type="datetime-local"
                required
                value={form.endsAt}
                onChange={(e) => setForm((prev) => ({ ...prev, endsAt: e.target.value }))}
              />
            </Field>
          </div>
          <Field label={t('form.room')} hint={t('form.roomHint')} error={fieldError('room')}>
            <Input
              value={form.room}
              onChange={(e) => setForm((prev) => ({ ...prev, room: e.target.value }))}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('form.repeat')} error={fieldError('repeat.frequency')}>
              <Select
                value={form.frequency}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, frequency: e.target.value as '' | 'DAILY' | 'WEEKLY' }))
                }
              >
                <option value="">{t('form.repeatNever')}</option>
                <option value="DAILY">{t('form.repeatDaily')}</option>
                <option value="WEEKLY">{t('form.repeatWeekly')}</option>
              </Select>
            </Field>
            {form.frequency ? (
              <Field
                label={t('form.repeatCount')}
                hint={t('form.repeatHint')}
                error={fieldError('repeat.count')}
              >
                <Input
                  type="number"
                  min={2}
                  max={60}
                  value={form.count}
                  onChange={(e) => setForm((prev) => ({ ...prev, count: e.target.value }))}
                />
              </Field>
            ) : null}
          </div>

          {clashed ? (
            <label className="flex items-start gap-2 text-sm text-fg">
              <input
                type="checkbox"
                className="mt-1"
                checked={ignoreConflicts}
                onChange={(e) => setIgnoreConflicts(e.target.checked)}
              />
              <span>{t('form.ignoreConflicts')}</span>
            </label>
          ) : null}
        </form>
      )}
    </Dialog>
  );
}
