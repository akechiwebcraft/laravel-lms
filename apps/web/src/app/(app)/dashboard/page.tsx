import { getTranslations } from 'next-intl/server';
import type { Invoice, MyEnrollment } from '@akechi/contracts';
import { readSession } from '../../../lib/server/session';
import { apiClient } from '../../../lib/server/api-client';
import { LearnerPanels } from './learner-panels';
import { StaffPanels } from './staff-panels';
import { InsightWidgets } from './insight-widgets';

/**
 * The signed-in landing page.
 *
 * It was a `<ModuleStub />` — nine lines, for every role, for the whole of P1–P5 — while login,
 * invitation acceptance and the OAuth callback all redirected here. That made an empty box
 * saying "this module is not built" the first and most-seen screen in the product, and six
 * empty states elsewhere pointed *back* to it with a "Back to dashboard" CTA.
 *
 * **Composed from endpoints that already existed**, not from new ones. Nothing here is a new
 * read: `/analytics/dashboard` already returned permission-trimmed widgets, and the learner
 * lists are the same ones `/learn`, `/learn/assignments` and `/live` render. The dashboard was
 * never blocked on data — only on someone assembling it.
 *
 * **Not the widget framework.** docs/07-UIUX.md §3.1 specifies a configurable per-role grid;
 * this is the honest fixed version of it, so the landing page stops being empty while that
 * framework is designed. When it lands, this file becomes its default layout rather than
 * being thrown away.
 *
 * Role is never branched on. What appears is decided entirely by what the API returns for this
 * caller: a panel whose read 403s is dropped, and a panel with nothing in it is not rendered.
 * That is the same rule the rest of the product follows (CLAUDE.md rule 2) and it is why a
 * teacher who is also a parent sees both halves without anyone enumerating that combination.
 */
export default async function DashboardPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('dashboard');
  const token = session.accessToken;

  /**
   * Every read is independently failure-tolerant.
   *
   * `Promise.all` over bare calls would let one missing permission blank the whole page — and
   * on a dashboard that is precisely wrong, because the point of the screen is that it shows
   * each reader whatever they happen to be entitled to. `quiet()` turns a rejection into a
   * null, so a panel is absent rather than broken.
   */
  const [enrollments, assignments, assessments, live, certificates, invoices, widgets, staffLive] =
    await Promise.all([
      quiet(apiClient.myEnrollments(token)),
      quiet(apiClient.listLearnerAssignments(token)),
      quiet(apiClient.listLearnerAssessments(token)),
      quiet(apiClient.listLearnerLiveSessions(token)),
      quiet(apiClient.myCertificates(token)),
      quiet(apiClient.myInvoices(token)),
      quiet(apiClient.analyticsDashboard(token)),
      quiet(apiClient.listLiveSessions(token)),
    ]);

  // Unwrapped once, so the render below reads the same whether a call succeeded, 403'd, or
  // returned nothing — and so nothing downstream has to re-state that any of them can be null.
  const inProgress = (enrollments ?? []).filter(isInProgress);
  const unpaid = (invoices ?? []).filter(isUnpaid);
  const dueAssignments = assignments?.items ?? [];
  const dueAssessments = assessments?.items ?? [];
  const myLive = live?.items ?? [];
  const myCertificates = certificates?.items ?? [];
  const teachingLive = staffLive?.items ?? [];
  const insightWidgets = widgets?.widgets ?? [];

  const hasLearner =
    inProgress.length > 0 ||
    dueAssignments.length > 0 ||
    dueAssessments.length > 0 ||
    myLive.length > 0 ||
    myCertificates.length > 0 ||
    unpaid.length > 0;
  const hasStaff = teachingLive.length > 0;
  const hasWidgets = insightWidgets.length > 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      <header>
        <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {hasWidgets ? <InsightWidgets widgets={insightWidgets} /> : null}

      {hasLearner ? (
        <LearnerPanels
          courses={inProgress}
          assignments={dueAssignments}
          assessments={dueAssessments}
          live={myLive}
          certificateCount={myCertificates.length}
          unpaidInvoices={unpaid}
        />
      ) : null}

      {hasStaff ? <StaffPanels live={teachingLive} /> : null}

      {/*
        Genuinely nothing to show — a brand-new account before any enrolment or grant. Says so
        plainly and points at the catalogue, rather than rendering a grid of zeroes that would
        read as "your courses are empty" to someone who simply has none yet.
      */}
      {!hasWidgets && !hasLearner && !hasStaff ? (
        <div className="rounded-lg border border-dashed border-border px-6 py-14 text-center">
          <h2 className="text-base font-medium text-fg">{t('empty.title')}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-fg-muted">{t('empty.body')}</p>
          <a
            href="/courses"
            className="mt-5 inline-flex h-11 items-center rounded bg-brand px-4 text-sm font-medium text-fg-inverse hover:bg-brand-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {t('empty.cta')}
          </a>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A read whose failure is an answer rather than an error.
 *
 * Swallows everything, not just 403: a dashboard is the one screen where a single module being
 * down must not take the other eight with it. The failure stays visible where it matters —
 * opening that module surfaces its own error state.
 */
async function quiet<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

/** Enrolled and not yet finished — the only courses "Continue learning" should offer. */
function isInProgress(e: MyEnrollment): boolean {
  return e.status === 'ACTIVE' && e.completedAt === null;
}

/**
 * Still owed.
 *
 * Keyed off `dueMinor` — the field the finance module computes as `total − paid + refunded`,
 * floored at zero — rather than off the status enum. A part-paid invoice is `PART_PAID` and
 * still owes money; a fully-credited one can read `ISSUED` and owe nothing. The number is the
 * truth here and the status is a label on it, so asking the number is the only way to get
 * "what do I actually have to pay" right.
 *
 * DRAFT and VOID are excluded regardless: neither is a bill anyone has been asked to settle.
 */
function isUnpaid(invoice: Invoice): boolean {
  return invoice.dueMinor > 0 && invoice.status !== 'DRAFT' && invoice.status !== 'VOID';
}
