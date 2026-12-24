import Link from 'next/link';
import type { Route } from 'next';
import { getTranslations } from 'next-intl/server';
import type {
  Invoice,
  LearnerAssessmentList,
  LearnerAssignmentList,
  LearnerLiveSessionList,
  MyEnrollment,
} from '@akechi/contracts';
import { money, format as formatMoney } from '@akechi/contracts';
import { Icon } from '../../../components/ui/icon';

type Assignment = LearnerAssignmentList['items'][number];
type Assessment = LearnerAssessmentList['items'][number];
type LiveSession = LearnerLiveSessionList['items'][number];

/**
 * What a learner has to do, in the order they have to do it.
 *
 * The ordering rule for the whole panel set: **deadlines first, then work in progress, then
 * things that are merely nice to know.** A learner opening this at 9am wants to know what is
 * due today before they want to know how many certificates they have earned, so "Due soon"
 * sits above "Continue learning" and the certificate count is a single line at the bottom.
 *
 * Every panel is omitted entirely when it has nothing in it. A dashboard of empty boxes is the
 * failure mode this screen replaced; an empty panel says "you have nothing here" in the space
 * where the next panel's real content should be.
 */
export async function LearnerPanels({
  courses,
  assignments,
  assessments,
  live,
  certificateCount,
  unpaidInvoices,
}: {
  courses: MyEnrollment[];
  assignments: Assignment[];
  assessments: Assessment[];
  live: LiveSession[];
  certificateCount: number;
  unpaidInvoices: Invoice[];
}) {
  const t = await getTranslations('dashboard');

  const due = upcomingWork(assignments, assessments);
  const nextLive = upcomingLive(live);

  return (
    <div className="space-y-6">
      {due.length > 0 ? (
        <Panel title={t('due.title')} href="/learn/assignments" linkLabel={t('due.all')}>
          <ul className="divide-y divide-border">
            {due.map((item) => (
              <li
                key={`${item.kind}-${item.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
              >
                <Icon
                  name={item.kind === 'assignment' ? 'FileEdit' : 'ClipboardCheck'}
                  size={16}
                  className="shrink-0 text-fg-muted"
                  aria-hidden
                />
                <Link
                  href={item.href as Route}
                  className="min-w-0 flex-1 text-sm font-medium text-fg hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {item.title}
                </Link>
                {item.courseTitle ? (
                  <span className="hidden text-xs text-fg-muted sm:inline">{item.courseTitle}</span>
                ) : null}
                <DueBadge iso={item.dueAt} overdueLabel={t('due.overdue')} />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {nextLive.length > 0 ? (
        <Panel title={t('live.title')} href="/live" linkLabel={t('live.all')}>
          <ul className="divide-y divide-border">
            {nextLive.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <Icon name="Video" size={16} className="shrink-0 text-fg-muted" aria-hidden />
                <span className="min-w-0 flex-1 text-sm font-medium text-fg">{s.title}</span>
                {s.courseTitle ? (
                  <span className="hidden text-xs text-fg-muted sm:inline">{s.courseTitle}</span>
                ) : null}
                <time dateTime={s.startsAt} className="text-xs tabular-nums text-fg-muted">
                  {new Date(s.startsAt).toLocaleString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {courses.length > 0 ? (
        <Panel title={t('continue.title')} href="/learn" linkLabel={t('continue.all')}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {courses.slice(0, 4).map((c) => (
              <li key={c.id}>
                <Link
                  href={`/learn/courses/${c.courseId}` as Route}
                  className="flex h-full flex-col gap-1 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <span className="text-sm font-medium text-fg">{c.title}</span>
                  {c.summary ? <span className="line-clamp-2 text-xs text-fg-muted">{c.summary}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {unpaidInvoices.length > 0 ? (
        <Panel title={t('fees.title')} href="/finance" linkLabel={t('fees.all')}>
          <ul className="divide-y divide-border">
            {unpaidInvoices.slice(0, 3).map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <Icon name="IndianRupee" size={16} className="shrink-0 text-fg-muted" aria-hidden />
                <span className="min-w-0 flex-1 text-sm text-fg">{i.courseTitle ?? i.number}</span>
                <DueBadge iso={i.dueAt} overdueLabel={t('due.overdue')} />
                <span className="text-sm font-medium tabular-nums text-fg">
                  {formatMoney(money(i.dueMinor, i.currency))}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {certificateCount > 0 ? (
        <p className="text-sm text-fg-muted">
          <Link
            href="/certificates"
            className="font-medium text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {t('certificates', { count: certificateCount })}
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function Panel({
  title,
  href,
  linkLabel,
  children,
}: {
  title: string;
  href: string;
  linkLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        <Link
          href={href as Route}
          className="shrink-0 rounded text-xs font-medium text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {linkLabel}
        </Link>
      </div>
      {children}
    </section>
  );
}

/**
 * A deadline, with lateness carried by a word rather than only by colour.
 *
 * `text-danger-text` alone would repeat the mistake this audit found across 50 other call
 * sites — colour as the sole channel fails WCAG 1.4.1 and disappears entirely in greyscale or
 * for the ~8% of men with a red-green deficiency, who are exactly as likely to have homework.
 */
function DueBadge({ iso, overdueLabel }: { iso: string | null; overdueLabel: string }) {
  if (!iso) return null;
  const overdue = new Date(iso).getTime() < Date.now();
  const label = new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  return (
    <time
      dateTime={iso}
      className={`shrink-0 text-xs tabular-nums ${overdue ? 'font-medium text-danger-text' : 'text-fg-muted'}`}
    >
      {overdue ? `${overdueLabel} · ${label}` : label}
    </time>
  );
}

interface DueItem {
  kind: 'assignment' | 'assessment';
  id: string;
  title: string;
  courseTitle: string | null;
  dueAt: string | null;
  href: string;
}

/**
 * The next five deadlines across assignments and assessments, soonest first.
 *
 * Merged into one list rather than shown as two panels because a learner's week does not
 * separate them: what matters is what is due next, not which module it came from. Work already
 * handed in or already sat is dropped — a completed item on a to-do list is noise that makes
 * the real items harder to see.
 */
function upcomingWork(assignments: Assignment[], assessments: Assessment[]): DueItem[] {
  const items: DueItem[] = [];

  for (const a of assignments) {
    // A submission existing at all means it is handed in: the status enum is
    // SUBMITTED | GRADED | RETURNED, with no draft state — an unsent attempt is simply no row.
    if (a.mySubmission) continue;
    items.push({
      kind: 'assignment',
      id: a.id,
      title: a.title,
      courseTitle: a.courseTitle,
      dueAt: a.dueAt,
      href: `/assignments/${a.id}`,
    });
  }

  for (const a of assessments) {
    // Nothing left to do: no attempts remain and none is open to resume.
    const exhausted =
      a.attemptsAllowed !== null && a.attemptsUsed >= a.attemptsAllowed && a.openAttemptId === null;
    if (exhausted) continue;
    items.push({
      kind: 'assessment',
      id: a.id,
      title: a.title,
      courseTitle: a.courseTitle,
      dueAt: a.closesAt,
      href: '/learn/assessments',
    });
  }

  return items
    .sort((x, y) => {
      // Undated work sinks below dated work rather than sorting as the epoch and floating to
      // the top, which is what a naive `new Date(null)` comparison does.
      if (x.dueAt === null) return y.dueAt === null ? 0 : 1;
      if (y.dueAt === null) return -1;
      return x.dueAt.localeCompare(y.dueAt);
    })
    .slice(0, 5);
}

/**
 * Sessions that have not finished yet, soonest first.
 *
 * Cancelled sessions are dropped rather than shown struck through: this panel answers "where
 * do I need to be", and a class that is not happening is not an answer to that. It remains on
 * `/live`, where the fact that it was cancelled is the point.
 */
function upcomingLive(live: LiveSession[]): LiveSession[] {
  const now = Date.now();
  return live
    .filter((s) => s.status !== 'CANCELLED' && new Date(s.endsAt).getTime() >= now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, 3);
}
