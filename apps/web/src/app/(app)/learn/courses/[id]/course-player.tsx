'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type {
  Answer,
  Caption,
  Chapter,
  LearnerCourse,
  LearnerSchedule,
  LessonContent,
  MediaAsset,
  Note,
  QaThread,
  Question,
} from '@akechi/contracts';
import { MIN_RESUME_SECONDS, formatChapterTime, formatTimestamp, minutesToClock } from '@akechi/contracts';
import { Button, Markdown, useCan, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { formatDate } from '../../../../../lib/format';
import { problemMessage } from '../../../../../lib/problem';
import { enqueue, positionEvent, progressEvent } from '../../../../../lib/offline-queue';
import { loadScript } from '../../../../../lib/load-script';
import { useOfflineQueue } from '../../../../../lib/use-offline-queue';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * The learner course player (E9.1 + E9.2 + E9.3). Renders the outline read-only, lets the learner
 * mark each lesson complete (the bar reflects server-computed percent), plays each lesson's
 * content (uploaded video/audio with captions, external embeds, file links), and takes personal
 * timestamped notes anchored to the video.
 *
 * Marking a lesson posts to the allowlisted /api/learn BFF proxy and then refreshes, so the bar
 * and the tick always match what the server persisted, not optimistic client state. Content and
 * notes are lazy-loaded per lesson behind `content.media.play` / `learn.note.*` gates and a live
 * enrolment on the API.
 */
export function CoursePlayer({ course }: { course: LearnerCourse }) {
  const t = useTranslations('player');
  const ts = useTranslations('structure');
  const { refresh, refreshing } = useRefresh();
  const { can } = useCan();
  const canNote = can('learn.note.view');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Which lesson panel is expanded, lifted here (rather than local to each panel) so
  // Previous/Next and "Up next" can open a *different* lesson than the one currently open —
  // one lesson visible at a time, the way a player with real prev/next controls behaves.
  const [openLessonId, setOpenLessonId] = useState<string | null>(null);

  const onSynced = useCallback(() => refresh(), [refresh]);
  const { pending: queuedCount, overlay, online, sync, reread } = useOfflineQueue(onSynced);

  /**
   * Mark a lesson complete. Tries the network first, always — `navigator.onLine` says a link
   * exists, not that the API is reachable — and only queues the write when the attempt genuinely
   * fails to reach anywhere. A *rejection* from the server (403, 404) is a real error the learner
   * must see, so it is deliberately not queued: retrying it forever would never help.
   */
  async function toggle(lessonId: string, completed: boolean) {
    setPending(lessonId);
    setError(null);
    try {
      const res = await fetch(`/api/learn/learn/lessons/${lessonId}/progress`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ completed }),
      });
      if (!res.ok) {
        setError(await problemMessage(res));
        return;
      }
      refresh();
    } catch {
      await enqueue(progressEvent(lessonId, completed));
      await reread();
    } finally {
      setPending(null);
    }
  }

  // The server's count is the truth for everything already saved; queued ticks are layered on top
  // so a learner working offline sees their own progress rather than a bar frozen at their last
  // successful write. The overlay disappears the moment the queue drains and the page refreshes.
  const isDone = (lesson: { id: string; completed: boolean }) => overlay[lesson.id] ?? lesson.completed;
  const overlayDelta = course.modules
    .flatMap((m) => m.units.flatMap((u) => u.lessons))
    .reduce(
      (n, l) => n + (l.id in overlay && overlay[l.id] !== l.completed ? (overlay[l.id] ? 1 : -1) : 0),
      0,
    );

  const total = course.progress.total;
  const completed = Math.min(Math.max(course.progress.completed + overlayDelta, 0), total);
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

  /**
   * The first lesson not yet ticked, in outline order — what "Up next" points at.
   *
   * Reads through `isDone`, so a lesson completed offline and still sitting in the queue counts
   * as done here too. Otherwise a learner working on a train would be sent back to the lesson
   * they just finished every time the page re-rendered, which is the opposite of helpful.
   *
   * Null once everything is complete, and the banner disappears rather than pointing at the
   * last lesson again — a finished course should look finished.
   */
  const flatLessons = course.modules.flatMap((m) => m.units.flatMap((u) => u.lessons));
  const nextLesson = flatLessons.find((l) => !isDone(l)) ?? null;

  /**
   * Expand a lesson's panel and bring it into view — the one navigation primitive "Up next"
   * and each panel's own Previous/Next controls both drive. `requestAnimationFrame` lets the
   * panel's content mount before scrolling, so a panel that was closed scrolls to its full
   * height rather than the height it had a frame ago; `focus()` is what actually moves a
   * keyboard/screen-reader user here, not just the scroll position (see the `tabIndex={-1}`
   * comment below).
   */
  function goToLesson(lessonId: string) {
    setOpenLessonId(lessonId);
    requestAnimationFrame(() => {
      const el = document.getElementById(`lesson-${lessonId}`);
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el?.focus();
    });
  }

  return (
    <section aria-labelledby="player-heading" className="mx-auto w-full max-w-3xl">
      <Link href="/learn" className="mb-4 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
        <Icon name="ChevronDown" size={16} className="rotate-90" aria-hidden />
        {t('back')}
      </Link>

      <header className="mb-6">
        <h1 id="player-heading" className="text-xl font-semibold text-fg">
          {course.title}
        </h1>
        {course.summary ? <p className="mt-1 text-sm text-fg-muted">{course.summary}</p> : null}

        {course.access.expiresAt && course.access.daysRemaining !== null ? (
          // Access validity: how long this learner keeps the course. Absent for lifetime access.
          <p
            className={
              course.access.daysRemaining <= 7
                ? 'mt-2 inline-flex items-center gap-1 text-sm font-medium text-danger-text'
                : 'mt-2 inline-flex items-center gap-1 text-sm text-fg'
            }
          >
            {course.access.daysRemaining <= 7 ? <Icon name="TriangleAlert" size={14} aria-hidden /> : null}
            {t('daysLeft', { count: course.access.daysRemaining })}
            <span className="font-normal text-fg-muted">
              {' · '}
              {t('accessEnds', { date: formatDate(course.access.expiresAt) })}
            </span>
          </p>
        ) : null}

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between text-xs text-fg-muted">
            <span>{t('progress', { completed, total })}</span>
            <span>{t('percent', { percent })}</span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('progressLabel')}
            className="h-2 w-full overflow-hidden rounded-full bg-surface-muted"
          >
            <div
              className="h-full rounded-full bg-brand transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
          {percent === 100 ? (
            <div
              role="status"
              className="mt-3 flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
            >
              <Icon name="ClipboardCheck" size={16} className="text-brand" aria-hidden />
              {t('complete')}
            </div>
          ) : null}
        </div>

        {canNote ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 text-fg-muted">
              <Icon name="ScrollText" size={13} aria-hidden />
              {t('exportNotes')}
            </span>
            {/* Plain download links: the BFF attaches the bearer and streams the file back. */}
            <a
              href={`/api/learn/learn/courses/${course.id}/notes/export?format=csv`}
              download
              className="rounded-md border border-border bg-surface px-2 py-1 text-fg hover:bg-surface-muted focus:outline-none focus:ring-1 focus:ring-brand"
            >
              {t('exportCsv')}
            </a>
            <a
              href={`/api/learn/learn/courses/${course.id}/notes/export?format=md`}
              download
              className="rounded-md border border-border bg-surface px-2 py-1 text-fg hover:bg-surface-muted focus:outline-none focus:ring-1 focus:ring-brand"
            >
              {t('exportMarkdown')}
            </a>
          </div>
        ) : null}
      </header>

      {/*
        Forward motion. Points at the first lesson not yet ticked and opens it directly —
        a learner returning mid-course had to remember where they had got to and hunt for it
        before this existed. Each panel's own Previous/Next controls (below) are for moving
        one lesson at a time once already reading one; this is "take me back to where I was."
      */}
      {nextLesson ? (
        <button
          type="button"
          onClick={() => goToLesson(nextLesson.id)}
          className="mb-4 flex w-full items-center gap-2 rounded-lg border border-border bg-surface px-4 py-3 text-start text-sm transition-colors hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <Icon name="Target" size={16} className="shrink-0 text-brand" aria-hidden />
          <span className="text-fg-muted">{t('upNext')}</span>
          <span className="min-w-0 flex-1 font-medium text-fg">{nextLesson.title}</span>
          <Icon name="ChevronDown" size={16} className="shrink-0 text-fg-muted" aria-hidden />
        </button>
      ) : null}

      {error ? (
        <p className="mb-3 text-sm text-danger-text" role="alert">
          {error}
        </p>
      ) : null}

      <OfflineBanner online={online} queued={queuedCount} onSync={() => void sync()} />

      <CourseSchedule courseId={course.id} />

      <ol className="space-y-4">
        {course.modules.map((m) => (
          <li key={m.id} className="rounded-lg border border-border bg-surface">
            <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold text-fg">{m.title}</h2>
            <div className="px-4 py-3">
              {m.units.map((u) => (
                <div key={u.id} className="mb-3 last:mb-0">
                  <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-fg-muted">
                    {u.title}
                  </h3>
                  <ul className="space-y-1">
                    {u.lessons.map((l) => {
                      const done = isDone(l);
                      const unsynced = l.id in overlay;
                      const flatIndex = flatLessons.findIndex((x) => x.id === l.id);
                      const prevLesson = flatLessons[flatIndex - 1] ?? null;
                      const nextInOrder = flatLessons[flatIndex + 1] ?? null;
                      return (
                        /*
                          `id` + `tabIndex={-1}` make this a real anchor target for the "Up next"
                          jump above. The tabindex is what moves *focus* on arrival, not just the
                          scroll position — without it a keyboard or screen-reader user follows
                          the link and their focus stays where it was, so the jump silently does
                          nothing for exactly the people who need it most. `scroll-mt` keeps the
                          row clear of the top edge once it lands.
                        */
                        <li key={l.id} id={`lesson-${l.id}`} tabIndex={-1} className="scroll-mt-4 rounded">
                          <div className="flex flex-wrap items-center gap-2 rounded px-2 py-1.5 hover:bg-surface-muted">
                            <Icon
                              name={done ? 'ClipboardCheck' : 'BookOpen'}
                              size={15}
                              className={done ? 'shrink-0 text-brand' : 'shrink-0 text-fg-muted'}
                              aria-hidden
                            />
                            <span className="min-w-0 flex-1 text-sm text-fg">{l.title}</span>
                            {unsynced ? (
                              <span
                                // Text stays on the foreground token: amber-on-amber would read as a
                                // status colour but fail the 4.5:1 the axe scans enforce.
                                className="rounded border border-warning/50 bg-warning/10 px-1.5 py-0.5 text-xs text-fg"
                                data-testid={`unsynced-${l.id}`}
                              >
                                {t('notSynced')}
                              </span>
                            ) : null}
                            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">
                              {ts(`kind.${l.kind}`)}
                            </span>
                            <Button
                              size="sm"
                              variant={done ? 'ghost' : 'secondary'}
                              loading={pending === l.id || refreshing}
                              aria-pressed={done}
                              onClick={() => void toggle(l.id, !done)}
                            >
                              {done ? t('completed') : t('markComplete')}
                            </Button>
                          </div>
                          <LessonPanel
                            lessonId={l.id}
                            title={l.title}
                            done={done}
                            isOpen={openLessonId === l.id}
                            onToggle={() => setOpenLessonId((cur) => (cur === l.id ? null : l.id))}
                            onMarkComplete={() => void toggle(l.id, true)}
                            prevLesson={prevLesson}
                            nextLesson={nextInOrder}
                            onNavigate={goToLesson}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * The offline banner (E9.8). Two distinct honest states, never conflated:
 *
 * - **Offline** — the browser has no connection. Said plainly, with the reassurance that nothing
 *   is being lost, because the learner's real fear is that their work is.
 * - **Online with a queue** — the connection is back but writes are still waiting, either
 *   mid-flush or because the API is unreachable while the network is up. That one gets a manual
 *   retry, since automatic flushing has evidently not been enough.
 *
 * Nothing renders when there is nothing to say — a permanent "you are online" strip is noise.
 */
function OfflineBanner({ online, queued, onSync }: { online: boolean; queued: number; onSync: () => void }) {
  const t = useTranslations('player');
  if (online && queued === 0) return null;

  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-sm"
    >
      <Icon
        name={online ? 'ClipboardCheck' : 'ChevronDown'}
        size={16}
        className="shrink-0 text-warning"
        aria-hidden
      />
      <span className="min-w-0 flex-1 text-fg">{online ? t('offlineSyncing') : t('offlineTitle')}</span>
      {queued > 0 ? (
        <span className="text-xs text-fg-muted">{t('offlineQueued', { count: queued })}</span>
      ) : null}
      {online && queued > 0 ? (
        <Button size="sm" variant="secondary" onClick={onSync}>
          {t('offlineSyncNow')}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The learner's class schedule for this course (E8.5): the weekly timetable of the batch they
 * belong to, fetched through the allowlisted /api/learn proxy (the API gates it on
 * `learn.course.access` + a live enrolment + their membership). Rendered only when there is a
 * schedule to show — a learner not in a batch, or a batch with no classes yet, sees nothing here.
 */
function CourseSchedule({ courseId }: { courseId: string }) {
  const t = useTranslations('timetable');
  const [schedule, setSchedule] = useState<LearnerSchedule | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/learn/courses/${courseId}/timetable`);
      if (!res.ok) return;
      setSchedule(((await res.json()) as { data: LearnerSchedule }).data);
    } catch {
      // The schedule is supplementary; if it fails to load the player still works.
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!schedule || schedule.entries.length === 0) return null;

  return (
    <section aria-label={t('scheduleTitle')} className="mb-6 rounded-lg border border-border bg-surface p-3">
      <p className="text-sm font-semibold text-fg">{t('scheduleTitle')}</p>
      {schedule.batchName ? (
        <p className="mb-2 text-xs text-fg-muted">{t('inBatch', { name: schedule.batchName })}</p>
      ) : null}
      <ul className="mt-1 space-y-1">
        {schedule.entries.map((e) => (
          <li key={e.id} className="flex items-center gap-2 text-sm">
            <span className="w-9 shrink-0 font-medium text-fg">{t(`day.${e.day}`)}</span>
            <span className="w-24 shrink-0 font-mono text-fg-muted">
              {minutesToClock(e.startMinute)}–{minutesToClock(e.endMinute)}
            </span>
            <span className="flex-1 text-fg">{e.title}</span>
            {e.location ? <span className="text-xs text-fg-muted">{e.location}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface LessonNeighbour {
  id: string;
  title: string;
}

/**
 * One lesson panel (E9.3): opens the lesson's content (E9.2, gated `content.media.play`) and the
 * learner's own notes (gated `learn.note.view`) under a single toggle. Both share a `videoRef`
 * pointing at the lesson's first hosted video, so a note can capture the current time and
 * clicking a note can seek back to it — the timestamped-notes behaviour US-STU-2 asks for. The
 * same video also drives auto-completion (`onMarkComplete`, fired once on `ended`) and the
 * Previous/Next controls at the foot of the panel move to an adjacent lesson in outline order.
 * A learner with neither permission (they hold both) simply gets no panel.
 *
 * `isOpen`/`onToggle` are controlled by `CoursePlayer` rather than local state — Previous/Next
 * and "Up next" need to open a *different* lesson's panel than whichever is open now, which a
 * panel cannot do to itself.
 */
function LessonPanel({
  lessonId,
  title,
  done,
  isOpen,
  onToggle,
  onMarkComplete,
  prevLesson,
  nextLesson,
  onNavigate,
}: {
  lessonId: string;
  title: string;
  done: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onMarkComplete: () => void;
  prevLesson: LessonNeighbour | null;
  nextLesson: LessonNeighbour | null;
  onNavigate: (lessonId: string) => void;
}) {
  const t = useTranslations('player');
  const { can } = useCan();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const canRead = can('learn.lesson.access');
  const canPlay = can('content.media.play');
  const canNote = can('learn.note.view');
  const canQa = can('learn.qa.view');
  if (!canRead && !canPlay && !canNote && !canQa) return null;

  return (
    <div className="ms-7 mt-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-label={`${isOpen ? t('hideLesson') : t('showLesson')}: ${title}`}
        className="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg"
      >
        <Icon name="ChevronDown" size={12} className={isOpen ? '' : '-rotate-90'} aria-hidden />
        {isOpen ? t('hideLesson') : t('showLesson')}
      </button>
      {isOpen ? (
        <div className="mt-1.5 space-y-2">
          {canRead ? <LessonReading lessonId={lessonId} /> : null}
          {canPlay ? (
            <LessonContent
              lessonId={lessonId}
              videoRef={videoRef}
              // Already complete: nothing to do when the video ends again on a rewatch.
              onVideoEnded={done ? undefined : onMarkComplete}
            />
          ) : null}
          {canNote ? <LessonNotes lessonId={lessonId} videoRef={videoRef} /> : null}
          {canQa ? <LessonQa lessonId={lessonId} /> : null}
          <LessonNavControls prevLesson={prevLesson} nextLesson={nextLesson} onNavigate={onNavigate} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Previous/Next between lessons, in outline order — not "next incomplete" (that's "Up next"
 * above the outline); this is the sequential control a learner already reading one lesson
 * expects at its foot. Hidden entirely at either end of the course rather than disabled, since
 * a control that can never be pressed here is not a state worth announcing.
 */
function LessonNavControls({
  prevLesson,
  nextLesson,
  onNavigate,
}: {
  prevLesson: LessonNeighbour | null;
  nextLesson: LessonNeighbour | null;
  onNavigate: (lessonId: string) => void;
}) {
  const t = useTranslations('player');
  if (!prevLesson && !nextLesson) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
      {prevLesson ? (
        <button
          type="button"
          onClick={() => onNavigate(prevLesson.id)}
          aria-label={t('previousLesson', { title: prevLesson.title })}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-fg hover:bg-surface-muted"
        >
          <Icon name="ChevronDown" size={13} className="rotate-90" aria-hidden />
          <span aria-hidden className="max-w-[10rem] truncate">
            {prevLesson.title}
          </span>
        </button>
      ) : (
        <span />
      )}
      {nextLesson ? (
        <button
          type="button"
          onClick={() => onNavigate(nextLesson.id)}
          aria-label={t('nextLesson', { title: nextLesson.title })}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-fg hover:bg-surface-muted"
        >
          <span aria-hidden className="max-w-[10rem] truncate">
            {nextLesson.title}
          </span>
          <Icon name="ChevronDown" size={13} className="-rotate-90" aria-hidden />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

/**
 * The lesson's written content (E9.7) — the reading itself, which for a TEXT lesson is the whole
 * lesson. Loaded when the panel opens, gated by `learn.lesson.access` plus the API's enrolment
 * check. Rendered by the shared `<Markdown>` component from stored Markdown source, so nothing an
 * author (or a model) wrote can become markup.
 *
 * A lesson with no reading renders **nothing at all** rather than an empty box: most video lessons
 * have none, and a permanent "No content" placeholder under every one of them is noise.
 */
function LessonReading({ lessonId }: { lessonId: string }) {
  const t = useTranslations('player');
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch(`/api/learn/learn/lessons/${lessonId}/content`);
        if (!res.ok) throw new Error();
        const json = (await res.json()) as { data: LessonContent };
        if (live) setBody(json.data.body);
      } catch {
        if (live) setError(true);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [lessonId]);

  if (loading) return <p className="text-xs text-fg-muted">{t('loading')}</p>;
  if (error) return <p className="text-xs text-danger">{t('readingError')}</p>;
  if (!body) return null;

  return (
    <article className="rounded-md border border-border bg-surface p-3">
      <Markdown source={body} />
    </article>
  );
}

/**
 * A lesson's playable content (E9.2), loaded when the panel opens. The list, streams and caption
 * tracks all go through the allowlisted /api/learn BFF proxy; the API gates every read on
 * `content.media.play` AND a live enrolment. Read-only: a learner plays, never uploads or deletes.
 * The first hosted video receives `videoRef` (for notes) and `onVideoEnded` (auto-completion) —
 * the same "first video" a lesson's resume position and chapters already key off.
 */
function LessonContent({
  lessonId,
  videoRef,
  onVideoEnded,
}: {
  lessonId: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onVideoEnded?: () => void;
}) {
  const t = useTranslations('player');
  const [loaded, setLoaded] = useState(false);
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/learn/learn/lessons/${lessonId}/media`);
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { data: MediaAsset[] };
      setItems(json.data);
      setLoaded(true);
    } catch {
      setError(t('contentError'));
    } finally {
      setBusy(false);
    }
  }, [lessonId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // A direct file link plays through the same native element as an upload, so it is just as
  // eligible to be "the" first video that notes/resume key off — a `videoRef` only ever makes
  // sense for one of these two, never for an embed (there is no `HTMLVideoElement` behind one).
  const firstNativeVideoId =
    items.find((m) => m.kind === 'VIDEO' && (m.source === 'UPLOAD' || m.provider === 'FILE'))?.id ?? null;
  // Auto-completion, by contrast, is wired to the first video of *any* kind — a lesson whose
  // only video is a YouTube/Vimeo embed still completes itself when that one ends.
  const firstVideoId = items.find((m) => m.kind === 'VIDEO')?.id ?? null;

  return (
    <div className="rounded-md border border-border bg-surface p-2">
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {busy && !loaded ? <p className="text-xs text-fg-muted">{t('contentLoading')}</p> : null}
      {loaded && items.length === 0 ? <p className="text-xs text-fg-muted">{t('noContent')}</p> : null}
      {items.length > 0 ? (
        <ul className="space-y-3">
          {items.map((m) => (
            <LearnerMediaItem
              key={m.id}
              media={m}
              videoRef={m.id === firstNativeVideoId ? videoRef : undefined}
              onEnded={m.id === firstVideoId ? onVideoEnded : undefined}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** One playable item: iframe embed, hosted/direct-link video/audio (with captions), or a file link. */
function LearnerMediaItem({
  media,
  videoRef,
  onEnded,
}: {
  media: MediaAsset;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  onEnded?: () => void;
}) {
  const t = useTranslations('player');
  const tm = useTranslations('media');
  // A direct file link (`provider: 'FILE'`) plays through the same native `<video>` as an
  // upload — no iframe, no third-party SDK — which is what gives it resume/chapters/notes/
  // completion for free instead of needing its own integration. Only YouTube/Vimeo are
  // genuine iframe embeds.
  const isEmbed = media.source === 'EXTERNAL' && media.provider !== 'FILE' && Boolean(media.embedUrl);
  const isVideo = media.kind === 'VIDEO' && (media.source === 'UPLOAD' || media.provider === 'FILE');
  const isAudio = media.source === 'UPLOAD' && media.kind === 'AUDIO';

  return (
    <li className="text-xs">
      <div className="flex items-center gap-2">
        <Icon
          name={isEmbed || isVideo ? 'Video' : 'FileEdit'}
          size={12}
          className="shrink-0 text-fg-muted"
          aria-hidden
        />
        <span className="flex-1 truncate text-fg">{media.filename}</span>
        <span className="rounded bg-surface-muted px-1 py-0.5 text-fg">{tm(`kind.${media.kind}`)}</span>
      </div>

      {isEmbed && media.provider === 'YOUTUBE' && media.videoId ? (
        <YouTubeEmbedPlayer media={media} onEnded={onEnded} />
      ) : isEmbed && media.provider === 'VIMEO' && media.videoId ? (
        <VimeoEmbedPlayer media={media} onEnded={onEnded} />
      ) : isEmbed && media.embedUrl ? (
        // Fallback for a row whose id could not be re-derived (should not happen — `addExternalVideo`
        // validates it at creation — but this is the only path with no SDK to fall back to at all).
        <div className="mt-1.5 aspect-video w-full overflow-hidden rounded border border-border">
          {/*
            A third-party document loaded inside a signed-in page, so it is sandboxed.

            `allow` grants capabilities; it does nothing to contain the frame. Without
            `sandbox` an embed a teacher pasted could navigate the top-level window away to a
            page of its own choosing, submit forms, or run in the origin's storage context —
            all from a URL the institute's own staff supplied, which is the whole point: this
            is not defending against YouTube, it is defending against whatever someone with
            course-edit rights pastes into the field.

            `allow-scripts` and `allow-same-origin` together are what a real player needs, and
            deliberately no `allow-top-navigation` and no `allow-popups`. `allow-presentation`
            is what keeps the fullscreen button working under the sandbox.
          */}
          <iframe
            src={media.embedUrl}
            title={media.filename}
            className="h-full w-full"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
          />
        </div>
      ) : null}

      {isVideo ? <LearnerPlayer media={media} kind="video" videoRef={videoRef} onEnded={onEnded} /> : null}
      {isAudio ? <LearnerPlayer media={media} kind="audio" /> : null}

      {!isEmbed && !isVideo && !isAudio ? (
        // Documents and images: stream the content in a new tab rather than embedding.
        <a
          href={`/api/learn/learn/media/${media.id}/content`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex items-center gap-1 text-fg underline-offset-2 hover:underline"
        >
          <Icon name="FileEdit" size={12} aria-hidden />
          {t('openFile')}
        </a>
      ) : null}
    </li>
  );
}

/**
 * Minimal shapes for the two provider SDKs — hand-rolled rather than an `@types` package, since
 * each is three methods and two events. `unknown` window globals throughout: these load at
 * runtime from the provider's own script, never bundled, so nothing here can be typechecked
 * against the real definition — only trusted at the call sites below.
 */
interface YouTubePlayerInstance {
  getCurrentTime(): number;
  getIframe(): HTMLIFrameElement;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  destroy(): void;
}
interface VimeoPlayerInstance {
  element: HTMLIFrameElement;
  getCurrentTime(): Promise<number>;
  setCurrentTime(seconds: number): Promise<number>;
  play(): Promise<void>;
  on(event: 'ended' | 'pause', cb: () => void): void;
  on(event: 'timeupdate', cb: (data: { seconds: number }) => void): void;
  destroy(): Promise<void>;
}
declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement,
        opts: {
          videoId: string;
          host?: string;
          playerVars?: Record<string, number>;
          events?: {
            onReady?: (e: { target: YouTubePlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YouTubePlayerInstance }) => void;
          };
        },
      ) => YouTubePlayerInstance;
      PlayerState: { ENDED: number; PLAYING: number; PAUSED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
    Vimeo?: { Player: new (el: HTMLElement, opts: { id: number }) => VimeoPlayerInstance };
  }
}

/** The saved position offered back as a button, and the throttled save loop while playing. */
function useEmbedPositionSync(mediaId: string) {
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const lastSaved = useRef(-999);

  useEffect(() => {
    // Every other effect in this file guards against a stale async result with a `disposed` flag
    // (this one didn't, which is what let it go stale): React's dev-mode double-invoke runs this
    // effect, its cleanup, then this effect again in quick succession, so two fetches are in
    // flight. Without the guard, the *first* one can resolve after the second mount — or after the
    // learner has already dismissed the resume prompt — and silently bring the button back.
    let disposed = false;
    void (async () => {
      try {
        const res = await fetch(`/api/learn/learn/media/${mediaId}/position`);
        if (disposed || !res.ok) return;
        const { positionSeconds } = ((await res.json()) as { data: { positionSeconds: number } }).data;
        if (!disposed && positionSeconds >= MIN_RESUME_SECONDS) setResumeAt(positionSeconds);
      } catch {
        // Resume is a convenience; if it fails the learner just starts from the top.
      }
    })();
    return () => {
      disposed = true;
    };
  }, [mediaId]);

  function save(seconds: number) {
    if (Math.abs(seconds - lastSaved.current) < 10) return;
    lastSaved.current = seconds;
    void (async () => {
      try {
        const res = await fetch(`/api/learn/learn/media/${mediaId}/position`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ positionSeconds: seconds }),
        });
        if (!res.ok) return;
      } catch {
        await enqueue(positionEvent(mediaId, seconds));
      }
    })();
  }

  return { resumeAt, clearResume: () => setResumeAt(null), save };
}

/**
 * YouTube, driven by the official IFrame Player API rather than a plain `<iframe src>`. This is
 * what gives an embedded video resume-on-return and auto-completion parity with an upload — a
 * plain iframe has no way to ask "where is playback right now", and the API's `onStateChange`
 * is the only thing that can raise "the learner finished this."
 *
 * The API constructs its own iframe in place of the container div, which means this embed no
 * longer carries the hand-set `sandbox` attribute `LearnerMediaItem`'s fallback iframe has —
 * see ADR 0018 for why that trade is accepted: only a validated 11-character video id
 * ever reaches this component (`parseVideoUrl`), never a raw teacher-supplied URL, so the
 * sandbox was defence-in-depth on top of that validation, not the only thing standing between a
 * pasted link and the page — and youtube.com is one specific, known origin, not "whatever URL
 * someone with course-edit rights pasted."
 */
function YouTubeEmbedPlayer({ media, onEnded }: { media: MediaAsset; onEnded?: () => void }) {
  const t = useTranslations('player');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YouTubePlayerInstance | null>(null);
  const { resumeAt, clearResume, save } = useEmbedPositionSync(media.id);

  useEffect(() => {
    if (!media.videoId || !containerRef.current) return;
    let disposed = false;
    let poll: ReturnType<typeof setInterval> | undefined;

    void (async () => {
      if (!window.YT?.Player) {
        await new Promise<void>((resolve) => {
          const prev = window.onYouTubeIframeAPIReady;
          window.onYouTubeIframeAPIReady = () => {
            prev?.();
            resolve();
          };
          void loadScript('https://www.youtube.com/iframe_api');
        });
      }
      if (disposed || !containerRef.current || !window.YT) return;

      playerRef.current = new window.YT.Player(containerRef.current, {
        videoId: media.videoId as string,
        // Privacy-enhanced mode: youtube-nocookie.com sets no tracking cookie until the learner
        // presses play, same domain the pre-SDK iframe used — the SDK constructor still gives a
        // fully-functional player against it.
        host: 'https://www.youtube-nocookie.com',
        playerVars: { modestbranding: 1, rel: 0 },
        events: {
          // The SDK replaces `containerRef`'s div with its own iframe, orphaning the `title` that
          // had been set on the div — an iframe with no accessible name fails WCAG 4.1.2, so it is
          // set directly on the real iframe the SDK created, once `getIframe()` can return it.
          onReady: (e) => {
            e.target.getIframe().title = t('youtubeEmbedTitle', { id: media.videoId as string });
          },
          onStateChange: (e) => {
            const YT = window.YT;
            if (!YT) return;
            if (e.data === YT.PlayerState.PLAYING) {
              poll = setInterval(() => save(Math.floor(e.target.getCurrentTime())), 5000);
            } else {
              if (poll) clearInterval(poll);
              if (e.data === YT.PlayerState.PAUSED) save(Math.floor(e.target.getCurrentTime()));
              if (e.data === YT.PlayerState.ENDED) {
                save(Math.floor(e.target.getCurrentTime()));
                onEnded?.();
              }
            }
          },
        },
      });
    })();

    return () => {
      disposed = true;
      if (poll) clearInterval(poll);
      playerRef.current?.destroy();
    };
  }, [media.id, media.videoId]);

  function resume() {
    if (resumeAt !== null) {
      playerRef.current?.seekTo(resumeAt, true);
      playerRef.current?.playVideo();
    }
    clearResume();
  }

  return (
    <>
      <div className="mt-1.5 aspect-video w-full overflow-hidden rounded border border-border">
        {/* No `title` here: the SDK replaces this div with its own iframe (see `onReady` above),
            so any attribute set on the div itself never reaches the element a user's browser or
            screen reader actually sees. */}
        <div ref={containerRef} className="h-full w-full" />
      </div>
      {resumeAt !== null ? (
        <button
          type="button"
          onClick={resume}
          className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg hover:bg-surface-muted"
        >
          <Icon name="Video" size={12} aria-hidden />
          {t('resumeFrom', { time: formatChapterTime(resumeAt) })}
        </button>
      ) : null}
    </>
  );
}

/** Vimeo, driven by Player.js — the same resume/completion parity as `YouTubeEmbedPlayer`, via
 * Vimeo's own SDK and events instead of YouTube's. See that component's comment for the
 * `sandbox` trade-off, which applies here identically. */
function VimeoEmbedPlayer({ media, onEnded }: { media: MediaAsset; onEnded?: () => void }) {
  const t = useTranslations('player');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<VimeoPlayerInstance | null>(null);
  const { resumeAt, clearResume, save } = useEmbedPositionSync(media.id);

  useEffect(() => {
    if (!media.videoId || !containerRef.current) return;
    let disposed = false;

    void loadScript('https://player.vimeo.com/api/player.js').then(() => {
      if (disposed || !containerRef.current || !window.Vimeo) return;
      const player = new window.Vimeo.Player(containerRef.current, { id: Number(media.videoId) });
      playerRef.current = player;
      // Same orphaned-title problem as the YouTube player above: Player.js replaces the container
      // div with its own iframe, and `.element` is that real iframe. Unlike YouTube, Player.js
      // fetches the video's real oEmbed title and sets it on the iframe itself a moment later —
      // this fallback only covers the gap before that happens (or the rare case it never does),
      // so it deliberately does not fight the SDK for the last word on its own iframe.
      player.element.title = t('vimeoEmbedTitle', { id: media.videoId as string });
      player.on('timeupdate', ({ seconds }) => save(Math.floor(seconds)));
      player.on('pause', () => {
        void player.getCurrentTime().then((s) => save(Math.floor(s)));
      });
      player.on('ended', () => {
        void player.getCurrentTime().then((s) => save(Math.floor(s)));
        onEnded?.();
      });
    });

    return () => {
      disposed = true;
      void playerRef.current?.destroy();
    };
  }, [media.id, media.videoId]);

  function resume() {
    if (resumeAt !== null) {
      void playerRef.current?.setCurrentTime(resumeAt).then(() => playerRef.current?.play());
    }
    clearResume();
  }

  return (
    <>
      <div className="mt-1.5 aspect-video w-full overflow-hidden rounded border border-border">
        {/* No `title` here — same reason as `YouTubeEmbedPlayer`: Player.js replaces this div
            with its own iframe, set directly above via `player.element.title`. */}
        <div ref={containerRef} className="h-full w-full" />
      </div>
      {resumeAt !== null ? (
        <button
          type="button"
          onClick={resume}
          className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg hover:bg-surface-muted"
        >
          <Icon name="Video" size={12} aria-hidden />
          {t('resumeFrom', { time: formatChapterTime(resumeAt) })}
        </button>
      ) : null}
    </>
  );
}

/**
 * Hosted video/audio with its caption tracks. Captions are rendered as real `<track>` elements
 * so the browser's own subtitle UI and keyboard controls do the work — WCAG 2.2 §1.2.2 is
 * satisfied by the platform, not a bespoke overlay. A caption-load failure is silent: the media
 * still plays, just without subtitles, rather than blocking playback on an optional resource.
 */
function LearnerPlayer({
  media,
  kind,
  videoRef,
  onEnded,
}: {
  media: MediaAsset;
  kind: 'video' | 'audio';
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  onEnded?: () => void;
}) {
  const t = useTranslations('player');
  const [tracks, setTracks] = useState<Caption[]>([]);
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  // Local ref so chapters/resume can drive THIS video even when it isn't the one wired to notes.
  const localRef = useRef<HTMLVideoElement | null>(null);
  const lastSaved = useRef(-999);
  // A direct file link (`provider: 'FILE'`) hosts no bytes of ours — play it from where it lives.
  // Otherwise default to streaming through the API; if the storage driver can presign (S3 / Azure
  // Blob in production) `resolveSrc` below swaps in a signed direct URL so the bytes come straight
  // from the object store instead of the API. The local-disk dev driver returns none, so an upload
  // stays on the stream URL and behaviour there is unchanged.
  const isExternalSrc = media.source === 'EXTERNAL';
  const streamUrl = isExternalSrc ? (media.externalUrl ?? '') : `/api/learn/learn/media/${media.id}/content`;
  const [src, setSrc] = useState(streamUrl);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/learn/media/${media.id}/captions`);
      if (!res.ok) return;
      setTracks(((await res.json()) as { data: Caption[] }).data);
    } catch {
      // Captions are optional; absence just means no subtitle menu.
    }
  }, [media.id]);

  // Prefer a signed direct URL when the driver offers one. Only swaps before playback has started,
  // so it can never yank a video the learner is already watching; a null/failed response just keeps
  // the streaming URL.
  const resolveSrc = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/learn/media/${media.id}/playback-url`);
      if (!res.ok) return;
      const { url } = ((await res.json()) as { data: { url: string | null } }).data;
      if (url && (localRef.current?.currentTime ?? 0) === 0) setSrc(url);
    } catch {
      // Direct playback is an optimisation; on any failure we stream through the API.
    }
  }, [media.id]);

  // The saved resume point (video only). Offered as a button rather than an automatic jump —
  // seeking on load without asking is jarring, and a button is what the learner expects.
  const loadResume = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/learn/media/${media.id}/position`);
      if (!res.ok) return;
      const { positionSeconds } = ((await res.json()) as { data: { positionSeconds: number } }).data;
      if (positionSeconds >= MIN_RESUME_SECONDS) setResumeAt(positionSeconds);
    } catch {
      // Resume is a convenience; if it fails the learner just starts from the top.
    }
  }, [media.id]);

  useEffect(() => {
    void load();
    // Signed direct URLs only exist for bytes we host — nothing to resolve for an external link.
    if (!isExternalSrc) void resolveSrc();
    if (kind === 'video') void loadResume();
  }, [load, resolveSrc, loadResume, kind, isExternalSrc]);

  const trackEls = tracks.map((c) => (
    <track
      key={c.id}
      kind="captions"
      src={`/api/learn/learn/captions/${c.id}/content`}
      srcLang={c.language}
      label={c.label}
    />
  ));

  // Callback ref: point both the shared notes ref (first video only) and the local ref at the
  // same element.
  const setVideoEl = (el: HTMLVideoElement | null) => {
    localRef.current = el;
    if (videoRef) videoRef.current = el;
  };

  // Persist the position at most every ~10s of played time (and on pause), so a learner can
  // pick up where they left off next time. A save that cannot reach the API is queued for replay
  // (E9.8) rather than dropped: watching a downloaded-then-offline video and losing the resume
  // point is precisely the loss the offline queue exists to prevent. Only the last position per
  // video survives in the queue, so a long offline watch does not accumulate hundreds of events.
  function save(seconds: number) {
    lastSaved.current = seconds;
    void (async () => {
      try {
        const res = await fetch(`/api/learn/learn/media/${media.id}/position`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ positionSeconds: seconds }),
        });
        if (!res.ok) return; // A rejection is not a connectivity problem; queueing would not help.
      } catch {
        await enqueue(positionEvent(media.id, seconds));
      }
    })();
  }
  function onTimeUpdate() {
    const v = localRef.current;
    if (!v) return;
    const s = Math.floor(v.currentTime);
    if (Math.abs(s - lastSaved.current) >= 10) save(s);
  }
  function onPause() {
    const v = localRef.current;
    if (v) save(Math.floor(v.currentTime));
  }
  // Finishing the video is itself a save point (the resume button should not offer to send the
  // learner back to the last few seconds of a lesson they just completed), then the parent's
  // completion callback — omitted when the lesson is already done, so a rewatch never re-fires it.
  function handleEnded() {
    const v = localRef.current;
    if (v) save(Math.floor(v.currentTime));
    onEnded?.();
  }
  function resume() {
    const v = localRef.current;
    if (v && resumeAt !== null) {
      v.currentTime = resumeAt;
      void v.play().catch(() => undefined);
    }
    setResumeAt(null);
  }

  return kind === 'video' ? (
    <>
      <video
        ref={setVideoEl}
        src={src}
        controls
        preload="metadata"
        className="mt-1.5 aspect-video w-full rounded border border-border"
        title={media.filename}
        onTimeUpdate={onTimeUpdate}
        onPause={onPause}
        onEnded={handleEnded}
      >
        {trackEls}
      </video>
      {resumeAt !== null ? (
        <button
          type="button"
          onClick={resume}
          className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg hover:bg-surface-muted"
        >
          <Icon name="Video" size={12} aria-hidden />
          {t('resumeFrom', { time: formatChapterTime(resumeAt) })}
        </button>
      ) : null}
      <LessonChapters mediaId={media.id} videoRef={localRef} />
    </>
  ) : (
    <audio src={src} controls preload="metadata" className="mt-1.5 w-full max-w-md" title={media.filename}>
      {trackEls}
    </audio>
  );
}

/**
 * Chapter markers for a hosted video (E7.4). A clickable list that seeks the `<video>` to a
 * chapter's offset — the same mechanism the notes panel uses. Read-only for the learner; the list
 * is hidden entirely when the video has no chapters.
 */
function LessonChapters({
  mediaId,
  videoRef,
}: {
  mediaId: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}) {
  const t = useTranslations('chapters');
  const [chapters, setChapters] = useState<Chapter[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/learn/media/${mediaId}/chapters`);
      if (!res.ok) return;
      setChapters(((await res.json()) as { data: Chapter[] }).data);
    } catch {
      // Chapters are optional; absence just means no marker list.
    }
  }, [mediaId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (chapters.length === 0) return null;

  function seek(seconds: number) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = seconds;
    void v.play().catch(() => undefined);
  }

  return (
    <div className="mt-1.5">
      <p className="text-xs font-medium text-fg-muted">{t('title')}</p>
      <ul className="mt-1 space-y-0.5">
        {chapters.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => seek(c.startSeconds)}
              className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-start text-xs hover:bg-surface-muted"
            >
              <span className="w-12 shrink-0 font-mono text-fg">{formatChapterTime(c.startSeconds)}</span>
              <span className="flex-1 truncate text-fg">{c.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A lesson's personal notes (E9.3). Lists the learner's own notes, and adds/edits/deletes them
 * through the allowlisted /api/learn BFF proxy; the API gates every call on `learn.note.*` plus a
 * live enrolment and, for edits, per-note ownership. A note can capture the video's current
 * position (from the shared `videoRef`), and clicking a timestamped note seeks the video back to
 * it. Notes are private to the learner — nothing here reads or writes anyone else's.
 */
function LessonNotes({
  lessonId,
  videoRef,
}: {
  lessonId: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}) {
  const t = useTranslations('notes');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [body, setBody] = useState('');
  const [withTime, setWithTime] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/learn/lessons/${lessonId}/notes`);
      if (!res.ok) throw new Error();
      setNotes(((await res.json()) as { data: Note[] }).data);
      setLoaded(true);
    } catch {
      setError(t('loadError'));
    }
  }, [lessonId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function currentTime(): number | null {
    const v = videoRef.current;
    return v && Number.isFinite(v.currentTime) ? Math.floor(v.currentTime) : null;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    const timestampSeconds = withTime ? currentTime() : null;
    try {
      const res = await fetch(`/api/learn/learn/lessons/${lessonId}/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: body.trim(), timestampSeconds }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setBody('');
      await load();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(id: string) {
    if (!editBody.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/learn/learn/notes/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: editBody.trim() }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const ok = await confirm({
      title: t('removeTitle'),
      description: t('removeConfirm'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/learn/learn/notes/${id}`, { method: 'DELETE' });
    if (res.ok) setNotes((prev) => prev.filter((n) => n.id !== id));
  }

  function seek(seconds: number) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = seconds;
    void v.play().catch(() => undefined);
  }

  return (
    <section aria-label={t('title')} className="rounded-md border border-border bg-surface p-2">
      <p className="mb-1.5 text-xs font-medium text-fg">{t('title')}</p>

      {error ? (
        <p className="mb-1.5 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {loaded && notes.length === 0 ? <p className="text-xs text-fg-muted">{t('empty')}</p> : null}

      {notes.length > 0 ? (
        <ul className="mb-2 space-y-1.5">
          {notes.map((n) => (
            <li key={n.id} className="rounded border border-border/60 bg-surface p-1.5 text-xs">
              {editing === n.id ? (
                <div className="flex flex-col gap-1.5">
                  <textarea
                    aria-label={t('editLabel')}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    rows={2}
                    className="w-full rounded border border-border bg-surface px-2 py-1 text-xs text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                  />
                  <div className="flex gap-2">
                    <Button size="sm" loading={busy} onClick={() => void saveEdit(n.id)}>
                      {t('save')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      {t('cancel')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2">
                  {n.timestampSeconds !== null ? (
                    <button
                      type="button"
                      onClick={() => seek(n.timestampSeconds as number)}
                      className="mt-0.5 shrink-0 rounded bg-brand/10 px-1.5 py-0.5 font-mono text-brand hover:bg-brand/20"
                      aria-label={t('seekTo', { time: formatTimestamp(n.timestampSeconds) })}
                    >
                      {formatTimestamp(n.timestampSeconds)}
                    </button>
                  ) : null}
                  <p className="flex-1 whitespace-pre-wrap break-words text-fg">{n.body}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(n.id);
                      setEditBody(n.body);
                    }}
                    aria-label={t('edit')}
                    className="shrink-0 text-fg-muted hover:text-fg"
                  >
                    <Icon name="FileEdit" size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(n.id)}
                    aria-label={t('remove')}
                    className="shrink-0 text-fg-muted hover:text-danger"
                  >
                    <Icon name="Trash2" size={13} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <form className="flex flex-col gap-1.5" onSubmit={(e) => void add(e)}>
        <label htmlFor={`note-${lessonId}`} className="sr-only">
          {t('addLabel')}
        </label>
        <textarea
          id={`note-${lessonId}`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t('placeholder')}
          rows={2}
          className="w-full rounded border border-border bg-surface px-2 py-1 text-xs text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <input
              type="checkbox"
              checked={withTime}
              onChange={(e) => setWithTime(e.target.checked)}
              className="accent-brand"
            />
            {t('atCurrentTime')}
          </label>
          <span className="flex-1" />
          <Button size="sm" type="submit" loading={busy} disabled={!body.trim()}>
            <Icon name="Plus" size={13} />
            {t('add')}
          </Button>
        </div>
      </form>
    </section>
  );
}

/**
 * A lesson's Q&A discussion (E9.4). Unlike notes, this is shared within the course: an enrolled
 * learner asks a question, enrolled peers and teaching staff answer, and the asker or a moderator
 * resolves it. Everything goes through the allowlisted /api/learn BFF proxy; the API gates every
 * call on `learn.qa.*` PLUS a live enrolment (or `learn.qa.moderate` for staff), and decides
 * author-vs-moderator ownership on resolve/delete. The client only shows the controls the
 * server-computed flags (`isMine`, `canModerate`, `viewerIsStaff`) already permit — the server is
 * still the authority.
 */
function LessonQa({ lessonId }: { lessonId: string }) {
  const t = useTranslations('qa');
  const { can } = useCan();
  const canAsk = can('learn.qa.ask');
  const [thread, setThread] = useState<QaThread | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/learn/lessons/${lessonId}/questions`);
      if (!res.ok) throw new Error();
      setThread(((await res.json()) as { data: QaThread }).data);
      setLoaded(true);
    } catch {
      setError(t('loadError'));
    }
  }, [lessonId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/learn/learn/lessons/${lessonId}/questions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: body.trim() }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setBody('');
      await load();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={t('title')} className="rounded-md border border-border bg-surface p-2">
      <p className="mb-1.5 text-xs font-medium text-fg">{t('title')}</p>

      {error ? (
        <p className="mb-1.5 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {loaded && thread && thread.questions.length === 0 ? (
        <p className="text-xs text-fg-muted">{t('empty')}</p>
      ) : null}

      {thread && thread.questions.length > 0 ? (
        <ul className="mb-2 space-y-2">
          {thread.questions.map((q) => (
            <QaQuestionItem
              key={q.id}
              question={q}
              viewerIsStaff={thread.viewerIsStaff}
              onChange={load}
              setError={setError}
            />
          ))}
        </ul>
      ) : null}

      {canAsk ? (
        <form className="flex flex-col gap-1.5" onSubmit={(e) => void ask(e)}>
          <label htmlFor={`qa-${lessonId}`} className="sr-only">
            {t('askLabel')}
          </label>
          <textarea
            id={`qa-${lessonId}`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t('askPlaceholder')}
            rows={2}
            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          <div className="flex items-center gap-2">
            <span className="flex-1" />
            <Button size="sm" type="submit" loading={busy} disabled={!body.trim()}>
              <Icon name="Plus" size={13} />
              {t('ask')}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/**
 * One question and its answers. Shows the resolve/delete controls only when the server said the
 * viewer may moderate this question (`canModerate` = author or staff), and a per-answer delete only
 * when the answer is the viewer's own or they are staff. Answering is gated by `learn.qa.answer`;
 * the API re-checks enrolment/staff, so a stray control can never bypass the server.
 */
function QaQuestionItem({
  question,
  viewerIsStaff,
  onChange,
  setError,
}: {
  question: Question;
  viewerIsStaff: boolean;
  onChange: () => Promise<void>;
  setError: (m: string | null) => void;
}) {
  const t = useTranslations('qa');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { can } = useCan();
  const canAnswer = can('learn.qa.answer');
  const [answerBody, setAnswerBody] = useState('');
  const [busy, setBusy] = useState(false);

  async function call(url: string, method: string, payload?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: payload ? { 'content-type': 'application/json' } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      return true;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function postAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!answerBody.trim()) return;
    if (
      await call(`/api/learn/learn/questions/${question.id}/answers`, 'POST', { body: answerBody.trim() })
    ) {
      setAnswerBody('');
      await onChange();
    }
  }

  async function toggleResolved() {
    if (
      await call(`/api/learn/learn/questions/${question.id}/resolve`, 'POST', {
        resolved: !question.resolved,
      })
    ) {
      await onChange();
    }
  }

  async function removeQuestion() {
    const ok = await confirm({
      title: t('removeQuestion'),
      description: t('removeQuestionConfirm'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    if (await call(`/api/learn/learn/questions/${question.id}`, 'DELETE')) await onChange();
  }

  async function removeAnswer(id: string) {
    const ok = await confirm({
      title: t('removeAnswer'),
      description: t('removeAnswerConfirm'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    if (await call(`/api/learn/learn/answers/${id}`, 'DELETE')) await onChange();
  }

  function who(byStaff: boolean, isMine: boolean): string {
    if (isMine) return t('you');
    return byStaff ? t('instructor') : t('learner');
  }

  return (
    <li className="rounded border border-border/60 bg-surface p-1.5 text-xs">
      <div className="flex items-start gap-2">
        <Icon name="BookOpen" size={13} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
        <div className="flex-1">
          <p className="whitespace-pre-wrap break-words text-fg">{question.body}</p>
          <span className="text-caption text-fg-muted">{who(false, question.isMine)}</span>
        </div>
        {question.resolved ? (
          <span className="shrink-0 rounded bg-brand/10 px-1.5 py-0.5 text-caption font-medium text-brand">
            {t('resolvedBadge')}
          </span>
        ) : null}
        {question.canModerate ? (
          <>
            <button
              type="button"
              onClick={() => void toggleResolved()}
              disabled={busy}
              aria-pressed={question.resolved}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-fg disabled:opacity-50"
              aria-label={question.resolved ? t('reopen') : t('markResolved')}
              title={question.resolved ? t('reopen') : t('markResolved')}
            >
              <Icon name="ClipboardCheck" size={13} />
            </button>
            <button
              type="button"
              onClick={() => void removeQuestion()}
              disabled={busy}
              aria-label={t('removeQuestion')}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
            >
              <Icon name="Trash2" size={13} />
            </button>
          </>
        ) : null}
      </div>

      {question.answers.length > 0 ? (
        <ul className="ms-5 mt-1.5 space-y-1 border-s border-border/60 ps-2">
          {question.answers.map((a: Answer) => (
            <li key={a.id} className="flex items-start gap-2">
              <div className="flex-1">
                <p className="whitespace-pre-wrap break-words text-fg">{a.body}</p>
                <span
                  className={a.byStaff ? 'text-caption font-medium text-brand' : 'text-caption text-fg-muted'}
                >
                  {who(a.byStaff, a.isMine)}
                </span>
              </div>
              {a.isMine || viewerIsStaff ? (
                <button
                  type="button"
                  onClick={() => void removeAnswer(a.id)}
                  disabled={busy}
                  aria-label={t('removeAnswer')}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
                >
                  <Icon name="Trash2" size={12} />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canAnswer ? (
        <form className="ms-5 mt-1.5 flex flex-col gap-1.5" onSubmit={(e) => void postAnswer(e)}>
          <label htmlFor={`qa-answer-${question.id}`} className="sr-only">
            {t('answerLabel')}
          </label>
          <textarea
            id={`qa-answer-${question.id}`}
            value={answerBody}
            onChange={(e) => setAnswerBody(e.target.value)}
            placeholder={t('answerPlaceholder')}
            rows={2}
            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          <div className="flex items-center gap-2">
            <span className="flex-1" />
            <Button size="sm" type="submit" loading={busy} disabled={!answerBody.trim()}>
              {t('answerCta')}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
