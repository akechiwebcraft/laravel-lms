import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import type { AssignmentStatus } from '@akechi/contracts';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { AssignmentsClient } from './assignments-client';

/**
 * Assignments (E14) — the staff list: work set on a course, and how much of it has been marked.
 *
 * Server component, URL-driven filters, writes back through the BFF. The learner's own list lives
 * at /learn/assignments: the two audiences hold different keys and want different things, so they
 * are different pages rather than one page with branches.
 */
export default async function AssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('assignments');
  const { status, q, page } = await searchParams;

  try {
    const list = await apiClient.listCourseAssignments(session.accessToken, {
      status: status as AssignmentStatus | undefined,
      q,
      page: page ? Number(page) : 1,
    });
    const courses = await apiClient
      .listCourses(session.accessToken, { pageSize: 100 })
      .then((result) => result.items.map((course) => ({ id: course.id, title: course.title })))
      .catch(() => []);

    return (
      <AssignmentsClient initial={list} courses={courses} filters={{ status: status ?? '', q: q ?? '' }} />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
