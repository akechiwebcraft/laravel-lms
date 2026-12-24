import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Can, ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { StructureEditor } from './structure-editor';
import { CourseLifecycle } from './course-lifecycle';
import { EnrollmentsPanel } from './enrollments-panel';
import { BatchesPanel } from './batches-panel';
import { InvitesPanel } from './invites-panel';
import { AnalyticsPanel } from './analytics-panel';
import { VersionHistoryPanel } from './version-history-panel';
import { OutlineSuggestionPanel } from './outline-suggestion-panel';

/**
 * Course detail — the outline (module → unit → lesson) authoring surface.
 *
 * Server component: reads the httpOnly session and fetches the course + its structure
 * with the bearer. Writes go back through the allowlisted /api/structure BFF proxy.
 * Permission enforcement is server-side; a viewer without `course.course.view` gets the
 * API's 403 turned into an honest "no access" state.
 *
 * ### On code-splitting these panels — measured, and not worth it
 *
 * This page mounts eight client islands, about 3,500 lines and the largest such concentration in
 * the product, so wrapping the five below-the-fold panels in `next/dynamic` looks like an obvious
 * win. It was tried and measured with `next build`:
 *
 * | imports          | route size | First Load JS |
 * |------------------|-----------|---------------|
 * | static (this)    | 13.8 kB   | 194 kB        |
 * | `next/dynamic`   | 14.4 kB   | 194 kB        |
 *
 * First Load JS did not move, and the route grew by 0.6 kB of lazy-loader machinery. The reason is
 * that the App Router **already** splits at the `'use client'` boundary: every one of these panels
 * is its own chunk before `dynamic()` is involved, and each is still referenced by the route, so
 * nothing left the initial payload. `dynamic()` earns its keep in the Pages Router, and here only
 * when a component is genuinely conditional at runtime rather than merely further down the page.
 *
 * Left as static imports on purpose. If this page needs to get lighter, the lever is the
 * `StructureEditor` itself (1,494 lines, always needed) — not how these five are imported.
 */
export default async function CourseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('courses');

  try {
    const [course, tree, enrollments, batches, invites, analytics, versions, ai] = await Promise.all([
      apiClient.getCourse(session.accessToken, id),
      apiClient.getCourseTree(session.accessToken, id),
      // The roster needs `learn.enrollment.view`; a course author without it still gets the
      // page, just without the panel — a 403 here is a missing permission, not an error.
      apiClient.listEnrollments(session.accessToken, id).catch(() => null),
      // Batches need `learn.batch.view`; same 403-tolerant treatment.
      apiClient.listBatches(session.accessToken, id).catch(() => null),
      // Invite codes need `learn.invite.view`; same 403-tolerant treatment.
      apiClient.listInvites(session.accessToken, id).catch(() => null),
      // Progress analytics need `learn.enrollment.view` (roster-level insight); 403-tolerant.
      apiClient.getCourseAnalytics(session.accessToken, id).catch(() => null),
      // Version history needs `course.course.view` (the page already required it above), so this
      // never 403s here — but stay tolerant so a transient error hides the panel, not the page.
      apiClient.listCourseVersions(session.accessToken, id).catch(() => null),
      // AI status decides whether the "Suggest an outline" panel exists at all. A deployment
      // with no provider, or a tenant that has spent its monthly tokens, reports
      // `available:false` and the affordance is simply absent — never a button that 503s
      // (docs/13 rule 6). A failed status call is treated the same way: no AI offered.
      apiClient.getAiStatus(session.accessToken).catch(() => null),
    ]);
    return (
      <div className="mx-auto w-full max-w-3xl">
        <CourseLifecycle course={course} />
        {/* `aiAvailable` also drives the per-lesson "Suggest content" button (E12.3): same
            rule as the panel below — no provider, or no budget left, means no affordance. */}
        <StructureEditor course={course} tree={tree} aiAvailable={Boolean(ai?.available)} />
        {ai?.available ? (
          <Can permission="ai.generate.course">
            <OutlineSuggestionPanel course={course} />
          </Can>
        ) : null}
        {enrollments ? <EnrollmentsPanel course={course} enrollments={enrollments} /> : null}
        {enrollments && batches ? (
          <BatchesPanel course={course} enrollments={enrollments} batches={batches} />
        ) : null}
        {analytics ? <AnalyticsPanel analytics={analytics} /> : null}
        {versions ? <VersionHistoryPanel course={course} versions={versions} /> : null}
        {invites ? <InvitesPanel course={course} invites={invites} /> : null}
      </div>
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return (
        <ErrorState
          title="You don't have access to this course"
          description="Ask an administrator for the “See courses” permission."
        />
      );
    }
    return <ErrorState title={t('loadError')} />;
  }
}
