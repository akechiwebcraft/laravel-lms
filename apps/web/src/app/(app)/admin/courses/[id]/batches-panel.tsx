'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Batch, Course, DayOfWeek, Enrollment } from '@akechi/contracts';
import { clockToMinutes, dayOfWeekValues, minutesToClock } from '@akechi/contracts';
import { Button, Can, controlClass, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * Batches (E8.2) — a course's sections/cohorts. Create a batch, then place enrolled learners in
 * it. A learner belongs to at most one section of a course, so the "add" picker only offers
 * learners not already batched anywhere; the server enforces the same rule (and capacity) so the
 * UI is a convenience, not the guard. Writes go through the allowlisted /api/batches BFF proxy.
 */
export function BatchesPanel({
  course,
  enrollments,
  batches,
}: {
  course: Course;
  enrollments: Enrollment[];
  batches: Batch[];
}) {
  const t = useTranslations('batches');
  const { refresh, refreshing } = useRefresh();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [capacity, setCapacity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A learner is in at most one batch and waits for at most one, so the pickers exclude anyone
  // already placed OR already queued anywhere — leaving only learners free to add or waitlist.
  const takenIds = useMemo(
    () =>
      new Set(
        batches.flatMap((b) => [
          ...b.members.map((m) => m.enrollmentId),
          ...b.waitlist.map((w) => w.enrollmentId),
        ]),
      ),
    [batches],
  );
  const available = enrollments.filter((e) => !takenIds.has(e.id));

  async function send(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/batches/${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('genericError'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const cap = capacity.trim() ? Number(capacity) : null;
    const ok = await send(`courses/${course.id}/batches`, 'POST', {
      name: name.trim(),
      code: code.trim() || null,
      capacity: cap,
    });
    if (ok) {
      setName('');
      setCode('');
      setCapacity('');
    }
  }

  return (
    <section aria-labelledby="batches-heading" className="mx-auto mt-8 w-full max-w-3xl">
      <h2 id="batches-heading" className="mb-1 text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mb-3 text-xs text-fg-muted">{t('subtitle')}</p>

      {error ? (
        <p className="mb-3 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {batches.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-fg-muted">
          {t('empty')}
        </p>
      ) : (
        <ul className="space-y-3">
          {batches.map((b) => (
            <BatchCard
              key={b.id}
              batch={b}
              allBatches={batches}
              available={available}
              busy={busy}
              onSend={send}
            />
          ))}
        </ul>
      )}

      <Can permission="learn.batch.create">
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => void create(e)}>
          <div className="flex flex-col">
            <label htmlFor="batch-name" className="mb-1 text-xs text-fg-muted">
              {t('nameLabel')}
            </label>
            <input
              id="batch-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('namePlaceholder')}
              className={controlClass('sm', 'min-w-[12rem]')}
            />
          </div>
          <div className="flex flex-col">
            <label htmlFor="batch-code" className="mb-1 text-xs text-fg-muted">
              {t('codeLabel')}
            </label>
            <input
              id="batch-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('codePlaceholder')}
              className={controlClass('sm', 'w-24')}
            />
          </div>
          <div className="flex flex-col">
            <label htmlFor="batch-capacity" className="mb-1 text-xs text-fg-muted">
              {t('capacityLabel')}
            </label>
            <input
              id="batch-capacity"
              type="number"
              min={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder={t('capacityPlaceholder')}
              className={controlClass('sm', 'w-28')}
            />
          </div>
          <Button size="sm" type="submit" loading={busy || refreshing}>
            <Icon name="Plus" size={14} />
            {t('create')}
          </Button>
        </form>
      </Can>
    </section>
  );
}

const isFull = (b: Batch) => b.capacity !== null && b.members.length >= b.capacity;

function BatchCard({
  batch,
  allBatches,
  available,
  busy,
  onSend,
}: {
  batch: Batch;
  allBatches: Batch[];
  available: Enrollment[];
  busy: boolean;
  onSend: (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<boolean>;
}) {
  const t = useTranslations('batches');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [toAdd, setToAdd] = useState('');

  const full = isFull(batch);
  const count =
    batch.capacity !== null ? `${batch.members.length} / ${batch.capacity}` : String(batch.members.length);

  // Sections a member here could move to: any other ACTIVE section of this course with room to spare.
  const transferTargets = allBatches
    .filter((b) => b.id !== batch.id && b.status === 'ACTIVE' && !isFull(b))
    .map((b) => ({ id: b.id, name: b.name }));

  async function add() {
    if (!toAdd) return;
    if (await onSend(`batches/${batch.id}/members`, 'POST', { enrollmentId: toAdd })) setToAdd('');
  }

  return (
    <li className="rounded-lg border border-border bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-fg">{batch.name}</span>
        {batch.code ? (
          <span className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">{batch.code}</span>
        ) : null}
        <span
          className={`rounded px-1.5 py-0.5 text-xs ${batch.status === 'ARCHIVED' ? 'bg-surface-muted text-fg-muted' : 'bg-surface-muted text-fg'}`}
        >
          {t(`status.${batch.status}`)}
        </span>
        <span className="text-xs text-fg-muted">{t('memberCount', { count })}</span>
        <span className="flex-1" />
        <Can permission="learn.batch.update">
          <Button
            size="sm"
            variant="ghost"
            loading={busy}
            onClick={() =>
              void onSend(`batches/${batch.id}`, 'PATCH', {
                status: batch.status === 'ARCHIVED' ? 'ACTIVE' : 'ARCHIVED',
              })
            }
          >
            {batch.status === 'ARCHIVED' ? t('activate') : t('archive')}
          </Button>
        </Can>
        <Can permission="learn.batch.delete">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`${t('delete')}: ${batch.name}`}
            onClick={() => {
              void (async () => {
                const ok = await confirm({
                  title: t('deleteConfirm', { name: batch.name }),
                  description: t('deleteBody', { count: batch.members.length }),
                  confirmLabel: t('delete'),
                  cancelLabel: tc('cancel'),
                  tone: 'danger',
                });
                if (ok) await onSend(`batches/${batch.id}`, 'DELETE');
              })();
            }}
          >
            <Icon name="Trash2" size={14} />
          </Button>
        </Can>
      </div>

      {batch.members.length > 0 ? (
        <ul className="mb-2 space-y-1">
          {batch.members.map((m) => (
            <MemberRow
              key={m.id}
              batch={batch}
              member={m}
              targets={transferTargets}
              busy={busy}
              onSend={onSend}
            />
          ))}
        </ul>
      ) : (
        <p className="mb-2 text-xs text-fg-muted">{t('noMembers')}</p>
      )}

      <Can permission="learn.batch.assign">
        {full ? (
          <p className="text-xs text-fg-muted">{t('batchFullWaitlist')}</p>
        ) : available.length === 0 ? (
          <p className="text-xs text-fg-muted">{t('allAssigned')}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`add-${batch.id}`} className="sr-only">
              {t('addLearner')}
            </label>
            <select
              id={`add-${batch.id}`}
              value={toAdd}
              onChange={(e) => setToAdd(e.target.value)}
              className={controlClass('sm', 'min-w-[14rem] text-xs')}
            >
              <option value="">{t('choosePlaceholder')}</option>
              {available.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.learnerName} ({e.learnerEmail})
                </option>
              ))}
            </select>
            <Button size="sm" variant="secondary" disabled={!toAdd} loading={busy} onClick={() => void add()}>
              <Icon name="Plus" size={13} />
              {t('addLearner')}
            </Button>
          </div>
        )}
      </Can>

      <WaitlistPanel batch={batch} available={available} full={full} busy={busy} onSend={onSend} />
      <TimetableEditor batch={batch} busy={busy} onSend={onSend} />
    </li>
  );
}

/**
 * One learner on a section roster, with the staff controls behind `learn.batch.assign`: move them
 * to another section of the course, or remove them. The move picker only lists sections with room;
 * the server re-checks the same-course, one-section-per-learner and capacity rules, so this is a
 * convenience, not the guard. Both writes go through the allowlisted /api/batches proxy.
 */
function MemberRow({
  batch,
  member,
  targets,
  busy,
  onSend,
}: {
  batch: Batch;
  member: Batch['members'][number];
  targets: { id: string; name: string }[];
  busy: boolean;
  onSend: (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<boolean>;
}) {
  const t = useTranslations('batches');
  const [to, setTo] = useState('');

  async function move() {
    if (!to) return;
    if (
      await onSend(`batches/${to}/transfer`, 'POST', {
        enrollmentId: member.enrollmentId,
        fromBatchId: batch.id,
      })
    )
      setTo('');
  }

  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <Icon name="BookOpen" size={13} className="shrink-0 text-fg-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-fg">{member.learnerName}</span>
      <span className="truncate text-xs text-fg-muted">{member.learnerEmail}</span>
      <Can permission="learn.batch.assign">
        {targets.length > 0 ? (
          <span className="flex items-center gap-1">
            <label htmlFor={`move-${member.id}`} className="sr-only">
              {t('moveToLabel', { name: member.learnerName })}
            </label>
            <select
              id={`move-${member.id}`}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={controlClass('sm', 'max-w-[9rem] text-xs')}
            >
              <option value="">{t('moveToPlaceholder')}</option>
              {targets.map((tb) => (
                <option key={tb.id} value={tb.id}>
                  {tb.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!to || busy}
              aria-label={t('move', { name: member.learnerName })}
              onClick={() => void move()}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-brand disabled:opacity-40"
            >
              <Icon name="ArrowRightLeft" size={13} />
            </button>
          </span>
        ) : null}
        <button
          type="button"
          aria-label={`${t('remove')}: ${member.learnerName}`}
          onClick={() => void onSend(`batches/${batch.id}/members/${member.enrollmentId}`, 'DELETE')}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger"
        >
          <Icon name="Trash2" size={13} />
        </button>
      </Can>
    </li>
  );
}

/**
 * A batch's waitlist (E8). When a section is at capacity the "add learner" picker is replaced by a
 * waitlist queue: staff append interested learners here (FIFO) and **promote** them into a seat once
 * one opens (promote is disabled while the batch is still full — free a seat first, the card
 * re-reads). The queue also renders whenever it is non-empty, so a partly-drained waitlist stays
 * visible. All three writes go through the allowlisted /api/batches proxy behind `learn.batch.assign`.
 */
function WaitlistPanel({
  batch,
  available,
  full,
  busy,
  onSend,
}: {
  batch: Batch;
  available: Enrollment[];
  full: boolean;
  busy: boolean;
  onSend: (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<boolean>;
}) {
  const t = useTranslations('batches');
  const [toAdd, setToAdd] = useState('');
  const entries = batch.waitlist;

  // Nothing to show: a batch with room and no queue has no waitlist story yet.
  if (entries.length === 0 && !full) return null;

  async function add() {
    if (!toAdd) return;
    if (await onSend(`batches/${batch.id}/waitlist`, 'POST', { enrollmentId: toAdd })) setToAdd('');
  }

  return (
    <div className="mt-2 border-t border-border pt-2">
      <p className="mb-1 text-xs font-medium text-fg-muted">{t('waitlistTitle')}</p>

      {entries.length === 0 ? (
        <p className="text-xs text-fg-muted">{t('waitlistEmpty')}</p>
      ) : (
        <ul className="space-y-1">
          {entries.map((w, i) => (
            <li key={w.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-5 shrink-0 text-xs tabular-nums text-fg-muted">{i + 1}.</span>
              <span className="min-w-0 flex-1 truncate text-fg">{w.learnerName}</span>
              <span className="truncate text-xs text-fg-muted">{w.learnerEmail}</span>
              <Can permission="learn.batch.assign">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={full || busy}
                  title={full ? t('waitlistFullHint') : undefined}
                  onClick={() =>
                    void onSend(`batches/${batch.id}/waitlist/${w.enrollmentId}/promote`, 'POST')
                  }
                >
                  {t('promote')}
                </Button>
                <button
                  type="button"
                  aria-label={`${t('waitlistRemove')}: ${w.learnerName}`}
                  onClick={() => void onSend(`batches/${batch.id}/waitlist/${w.enrollmentId}`, 'DELETE')}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger"
                >
                  <Icon name="Trash2" size={13} />
                </button>
              </Can>
            </li>
          ))}
        </ul>
      )}

      {full ? (
        <Can permission="learn.batch.assign">
          {available.length === 0 ? (
            <p className="mt-1 text-xs text-fg-muted">{t('waitlistAllQueued')}</p>
          ) : (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <label htmlFor={`wait-${batch.id}`} className="sr-only">
                {t('waitlistAdd')}
              </label>
              <select
                id={`wait-${batch.id}`}
                value={toAdd}
                onChange={(e) => setToAdd(e.target.value)}
                className={controlClass('sm', 'min-w-[14rem] text-xs')}
              >
                <option value="">{t('choosePlaceholder')}</option>
                {available.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.learnerName} ({e.learnerEmail})
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="secondary"
                disabled={!toAdd}
                loading={busy}
                onClick={() => void add()}
              >
                <Icon name="Plus" size={13} />
                {t('waitlistAdd')}
              </Button>
            </div>
          )}
        </Can>
      ) : null}
    </div>
  );
}

/**
 * A batch's weekly timetable (E8.5). Lists the slots (embedded in the batch DTO) and, behind
 * `learn.batch.update`, adds/removes them. `<input type="time">` gives an "HH:MM" value that
 * `clockToMinutes` turns into the integer the API stores; the API re-validates, so the client
 * check is a convenience. Writes go through the same allowlisted /api/batches proxy as the rest.
 */
function TimetableEditor({
  batch,
  busy,
  onSend,
}: {
  batch: Batch;
  busy: boolean;
  onSend: (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<boolean>;
}) {
  const t = useTranslations('timetable');
  const [title, setTitle] = useState('');
  const [day, setDay] = useState<DayOfWeek>('MON');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [location, setLocation] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function add() {
    const s = clockToMinutes(start);
    const e = clockToMinutes(end);
    if (!title.trim() || s === null || e === null || e <= s) {
      setError(t('badTime'));
      return;
    }
    setError(null);
    const ok = await onSend(`batches/${batch.id}/timetable`, 'POST', {
      title: title.trim(),
      day,
      startMinute: s,
      endMinute: e,
      location: location.trim() || null,
    });
    if (ok) {
      setTitle('');
      setLocation('');
    }
  }

  return (
    <div className="mt-2 border-t border-border pt-2">
      <p className="mb-1 text-xs font-medium text-fg-muted">{t('title')}</p>

      {batch.timetable.length === 0 ? (
        <p className="text-xs text-fg-muted">{t('empty')}</p>
      ) : (
        <ul className="space-y-1">
          {batch.timetable.map((e) => (
            <li key={e.id} className="flex items-center gap-2 text-xs">
              <span className="w-9 shrink-0 font-medium text-fg">{t(`day.${e.day}`)}</span>
              <span className="w-24 shrink-0 font-mono text-fg-muted">
                {minutesToClock(e.startMinute)}–{minutesToClock(e.endMinute)}
              </span>
              <span className="flex-1 text-fg">{e.title}</span>
              {e.location ? <span className="text-fg-muted">{e.location}</span> : null}
              <Can permission="learn.batch.update">
                <button
                  type="button"
                  aria-label={`${t('remove')}: ${e.title}`}
                  onClick={() => void onSend(`timetable/${e.id}`, 'DELETE')}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger"
                >
                  <Icon name="Trash2" size={12} />
                </button>
              </Can>
            </li>
          ))}
        </ul>
      )}

      <Can permission="learn.batch.update">
        {error ? (
          <p className="mt-1 text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-1.5 flex flex-wrap items-end gap-2">
          <div className="flex flex-col">
            <label htmlFor={`tt-title-${batch.id}`} className="mb-0.5 text-caption text-fg-muted">
              {t('titleLabel')}
            </label>
            <input
              id={`tt-title-${batch.id}`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('titlePlaceholder')}
              className={controlClass('sm', 'min-w-[10rem] text-xs')}
            />
          </div>
          <div className="flex flex-col">
            <label htmlFor={`tt-day-${batch.id}`} className="mb-0.5 text-caption text-fg-muted">
              {t('dayLabel')}
            </label>
            <select
              id={`tt-day-${batch.id}`}
              value={day}
              onChange={(e) => setDay(e.target.value as DayOfWeek)}
              className={controlClass('sm', 'text-xs')}
            >
              {dayOfWeekValues.map((d) => (
                <option key={d} value={d}>
                  {t(`day.${d}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col">
            <label htmlFor={`tt-start-${batch.id}`} className="mb-0.5 text-caption text-fg-muted">
              {t('startLabel')}
            </label>
            <input
              id={`tt-start-${batch.id}`}
              type="time"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className={controlClass('sm', 'text-xs')}
            />
          </div>
          <div className="flex flex-col">
            <label htmlFor={`tt-end-${batch.id}`} className="mb-0.5 text-caption text-fg-muted">
              {t('endLabel')}
            </label>
            <input
              id={`tt-end-${batch.id}`}
              type="time"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className={controlClass('sm', 'text-xs')}
            />
          </div>
          <div className="flex flex-col">
            <label htmlFor={`tt-loc-${batch.id}`} className="mb-0.5 text-caption text-fg-muted">
              {t('locationLabel')}
            </label>
            <input
              id={`tt-loc-${batch.id}`}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t('locationPlaceholder')}
              className={controlClass('sm', 'w-28 text-xs')}
            />
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={busy}
            disabled={!title.trim()}
            onClick={() => void add()}
          >
            <Icon name="Plus" size={13} />
            {t('add')}
          </Button>
        </div>
      </Can>
    </div>
  );
}
