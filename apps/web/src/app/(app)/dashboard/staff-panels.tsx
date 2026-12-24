import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { LiveSessionList } from '@akechi/contracts';
import { Icon } from '../../../components/ui/icon';

type LiveSession = LiveSessionList['items'][number];

/**
 * The teaching side: what is happening today and who is not yet marked present.
 *
 * Deliberately narrow. The obvious richer panel — a marking queue across every paper a teacher
 * owns — cannot be built from what the API offers today: `evaluationQueue` is per-assessment
 * and there is no "everything awaiting me" read, so assembling one here would mean N+1 calls
 * fanned out from the landing page. That is a real gap and it belongs in the API (a
 * `GET /assess/evaluation-queue` across assessments), not in a loop on this page.
 *
 * Rendering only what can be fetched honestly is the point: a panel that fakes a number to
 * look complete is worse than a panel that is not there (CLAUDE.md rule 16).
 */
export async function StaffPanels({ live }: { live: LiveSession[] }) {
  const t = await getTranslations('dashboard');
  const today = todaysSessions(live);
  if (today.length === 0) return null;

  return (
    <section aria-label={t('teaching.title')} className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg">{t('teaching.title')}</h2>
        <Link
          href="/live"
          className="shrink-0 rounded text-xs font-medium text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('teaching.all')}
        </Link>
      </div>

      <ul className="divide-y divide-border">
        {today.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
            <Icon name="Video" size={16} className="shrink-0 text-fg-muted" aria-hidden />
            <span className="min-w-0 flex-1 text-sm font-medium text-fg">{s.title}</span>
            {s.courseTitle ? (
              <span className="hidden text-xs text-fg-muted sm:inline">{s.courseTitle}</span>
            ) : null}
            {/*
              "12 of 30 marked" rather than a bare count: the number a teacher is checking is
              how much of the register is still outstanding, and a count on its own does not
              answer that without the roll size beside it.
            */}
            <span className="text-xs tabular-nums text-fg-muted">
              {t('teaching.marked', { marked: s.attendanceMarked, present: s.presentCount })}
            </span>
            <time dateTime={s.startsAt} className="text-xs tabular-nums text-fg-muted">
              {new Date(s.startsAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </time>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Sessions scheduled between now and the end of the local day.
 *
 * "Today" is computed against the reader's own midnight rather than a rolling 24 hours,
 * because a teacher asking "what have I got today" means the calendar day they are standing
 * in — a session at 11pm tomorrow is not today, and one at 8am this morning still is.
 */
function todaysSessions(live: LiveSession[]): LiveSession[] {
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);
  const now = Date.now();

  return live
    .filter((s) => {
      if (s.status === 'CANCELLED') return false;
      const starts = new Date(s.startsAt).getTime();
      // Still running counts as today's even if it began before now.
      return new Date(s.endsAt).getTime() >= now && starts <= endOfDay.getTime();
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, 5);
}
